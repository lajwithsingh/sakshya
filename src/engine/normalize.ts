// Converts the LLM's portable output (schemas/llm_structuring.schema.json) into engine CaseData.
// Guardrail: any value whose evidence quote is not found in the narration is DROPPED (set to null),
// so the rules engine asks the doctor instead of trusting the model.
import { readFileSync } from 'node:fs';
import { quoteFound, quoteSupportsValue, STATED_COUNT_OK, NO_OTHER_OK } from './evidence.ts';
import type { CaseData, Wound } from './rules.ts';

export interface Dropped { wound_n: number | null; field: string; value: unknown; reason: 'no_evidence' | 'quote_mismatch' | 'not_in_vocabulary' }
export interface Normalised { caseData: CaseData; dropped: Dropped[] }

type Vocab = Record<string, string[]>;
let cachedVocab: Vocab | null = null;
/** Allowed enum values per field, read from the internal schema (single source of truth). */
export function vocabFromSchema(schema?: any): Vocab {
  if (!schema && cachedVocab) return cachedVocab;
  const s = schema ?? JSON.parse(readFileSync(new URL('../../schemas/wound_table.schema.json', import.meta.url), 'utf8'));
  const props = s.$defs.wound.properties;
  const v: Vocab = {};
  for (const [k, def] of Object.entries<any>(props)) if (Array.isArray(def.enum)) v[k] = def.enum.filter((x: unknown) => x !== null);
  if (!schema) cachedVocab = v;
  return v;
}

const ENUM_FIELDS = ['region', 'side', 'type', 'depth_desc', 'nature', 'weapon', 'bns116_clause'] as const;
const EVIDENCE_KEY: Record<string, string> = {
  region: 'region', side: 'side', type: 'type', length_cm: 'size', width_cm: 'size', depth_cm: 'depth', depth_desc: 'depth',
  nature: 'nature', weapon: 'weapon', bns116_clause: 'bns116_clause', age_desc: 'age_desc',
};
const isEmpty = (v: unknown) => v === null || v === undefined || v === '' || v === 'not_stated';

export function fromLlm(raw: any, narration: string, vocab: Vocab = vocabFromSchema()): Normalised {
  const dropped: Dropped[] = [];
  const wounds: Wound[] = (Array.isArray(raw?.wounds) ? raw.wounds : []).map((rw: any, i: number) => {
    const n = Number.isInteger(rw?.n) ? rw.n : i + 1;
    const ev = (rw?.evidence ?? {}) as Record<string, string>;
    const w: Record<string, unknown> = { n, site_detail: null, evidence: {} };
    const siteQuote = ev['site_detail'] ?? '';
    if (!isEmpty(rw?.site_detail)) {
      if (quoteFound(siteQuote, narration)) { w['site_detail'] = String(rw.site_detail).trim(); (w['evidence'] as Record<string, string>)['site_detail'] = siteQuote; }
      else dropped.push({ wound_n: n, field: 'site_detail', value: rw.site_detail, reason: 'no_evidence' });
    }
    const fields = [...ENUM_FIELDS, 'length_cm', 'width_cm', 'depth_cm', 'age_desc'];
    for (const f of fields) {
      let v: unknown = rw?.[f];
      if (isEmpty(v)) { w[f] = null; continue; }
      if ((ENUM_FIELDS as readonly string[]).includes(f)) {
        v = String(v).trim().toLowerCase().replace(/\s+/g, '_');   // providers may vary enum case
        if (!vocab[f]?.includes(v as string)) { dropped.push({ wound_n: n, field: f, value: rw[f], reason: 'not_in_vocabulary' }); w[f] = null; continue; }
      }
      if (f.endsWith('_cm') && (typeof v !== 'number' || !(v > 0))) { w[f] = null; continue; }
      const evKey = EVIDENCE_KEY[f] ?? f;
      const quote = ev[evKey] ?? '';
      if (!quoteFound(quote, narration)) { dropped.push({ wound_n: n, field: f, value: v, reason: 'no_evidence' }); w[f] = null; continue; }
      if (!quoteSupportsValue(f, v, quote)) { dropped.push({ wound_n: n, field: f, value: v, reason: 'quote_mismatch' }); w[f] = null; continue; }
      w[f] = v;
      (w['evidence'] as Record<string, string>)[f] = quote;
    }
    return w as unknown as Wound;
  });
  // The two missing-wound-guard fields need quotes too: an unquoted "no other injuries" would let a case finalise.
  const cev = (raw?.evidence ?? {}) as Record<string, string>;
  const countQuote = cev['stated_injury_count'] ?? '';
  let count: number | null = Number.isInteger(raw?.stated_injury_count) ? raw.stated_injury_count : null;
  if (count !== null && !(quoteFound(countQuote, narration) && STATED_COUNT_OK(count, countQuote))) {
    dropped.push({ wound_n: null, field: 'stated_injury_count', value: count, reason: 'no_evidence' }); count = null;
  }
  const noOtherQuote = cev['no_other_injuries_statement'] ?? '';
  let noOther: true | null = raw?.no_other_injuries_statement === true ? true : null;
  if (noOther && !(quoteFound(noOtherQuote, narration) && NO_OTHER_OK(noOtherQuote))) {
    dropped.push({ wound_n: null, field: 'no_other_injuries_statement', value: true, reason: 'no_evidence' }); noOther = null;
  }
  return {
    caseData: {
      stated_injury_count: count,
      no_other_injuries_statement: noOther,
      wounds,
      alleged_history: null,
    },
    dropped,
  };
}
