// Deterministic completeness engine. No network, no AI, no clock: same input, same findings.
// Runs in the browser (PWA, offline) and in Node (tests, eval, CI).
// Rule files: rules/*.rules.json. Conditions use JSONLogic (https://jsonlogic.com).
// Erasable TypeScript only (no enums/namespaces) so Node can run it with type stripping.
import jsonLogic from 'json-logic-js';

export type Severity = 'block' | 'warn';
export type Scope = 'case' | 'wound' | 'history';

export interface Wound {
  n?: number;
  region: string | null;
  side: string | null;
  site_detail?: string | null;
  type: string | null;
  length_cm: number | null;
  width_cm: number | null;
  depth_cm: number | null;
  depth_desc: string | null;
  nature: string | null;
  weapon: string | null;
  bns116_clause?: string | null;
  age_desc?: string | null;
  evidence?: Record<string, string>;
}

export interface AllegedHistory {
  text_original: string | null;
  language: string | null;
  text_en: string | null;
  informant_name: string | null;
  informant_relation: string | null;
  readback_confirmed: boolean | null;
}

export interface CaseData {
  [key: string]: unknown;
  case_id?: string;
  stated_injury_count: number | null;
  no_other_injuries_statement: boolean | null;
  wounds: Wound[];
  alleged_history?: AllegedHistory | null;
}

export interface CitationRef { source: string; pinpoint?: string | undefined; verified: boolean }
export interface SourceDef { title: string; date?: string | undefined; url: string; source_type: string }
export interface Citation extends SourceDef { id: string; pinpoint?: string | undefined; verified: boolean }

export interface Rule {
  id: string;
  scope: Scope;
  severity: Severity;
  title: string;
  when?: unknown;          // JSONLogic: rule applies only if truthy
  require?: string[];      // every path must be filled
  require_any?: string[];  // at least one path must be filled
  assert?: unknown;        // JSONLogic: must be truthy
  message: string;
  gap_question?: Record<string, string>;
  citations: CitationRef[];
}

export interface RuleFile {
  form_id: string;
  version: string;
  title: string;
  status?: string;
  vocab?: Record<string, string[]>;
  sources: Record<string, SourceDef>;
  rules: Rule[];
  prohibited_fields?: string[];
}

export interface Finding {
  rule_id: string;
  severity: Severity;
  scope: Scope;
  wound_n?: number | undefined;
  missing: string[];
  message: string;
  gap_question?: string | undefined;
  citations: Citation[];
}

export interface Result {
  form_id: string;
  rules_version: string;
  findings: Finding[];
  blocking: number;
  warnings: number;
  canFinalise: boolean;
}

export function isFilled(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (Array.isArray(v)) return v.some(isFilled);
  if (typeof v === 'object') return Object.values(v).some(isFilled);
  return true;
}

export function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const key of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

const pretty = (v: unknown): string => (isFilled(v) ? String(v).replace(/_/g, ' ') : '');

function siteLabel(w: Partial<Wound>): string {
  const s = [pretty(w.side === 'midline' ? '' : w.side), pretty(w.region)].filter(Boolean).join(' ');
  return s || 'site not stated';
}

function fill(template: string, ctx: Record<string, unknown>): string {
  return template.replace(/\{(\w+)\}/g, (_m, k: string) => (isFilled(ctx[k]) ? pretty(ctx[k]) : '?'));
}

export function resolveCitations(refs: CitationRef[], sources: Record<string, SourceDef>): Citation[] {
  return refs.map((r) => {
    const src = sources[r.source];
    if (!src) throw new Error(`Unknown citation source "${r.source}"`);
    return { id: r.source, ...src, pinpoint: r.pinpoint, verified: r.verified };
  });
}

/** Evaluate one case against one rule file. Pure function. */
export function evaluate(caseData: CaseData, ruleFile: RuleFile, lang = 'en'): Result {
  const vocab = ruleFile.vocab ?? {};
  const wounds = Array.isArray(caseData.wounds) ? caseData.wounds : [];
  const findings: Finding[] = [];

  for (const rule of ruleFile.rules) {
    let targets: { data: Record<string, unknown>; n?: number }[];
    if (rule.scope === 'wound') {
      targets = wounds.map((w, i) => {
        const n = w.n ?? i + 1;
        return { data: { ...w, n, site: siteLabel(w), vocab }, n };
      });
    } else if (rule.scope === 'history') {
      targets = caseData.alleged_history ? [{ data: { ...caseData.alleged_history, vocab } }] : [];
    } else {
      targets = [{ data: { ...caseData, wound_count: wounds.length, vocab } }];
    }

    for (const t of targets) {
      if (rule.when !== undefined && !jsonLogic.apply(rule.when as never, t.data)) continue;
      const missing = (rule.require ?? []).filter((p) => !isFilled(getPath(t.data, p)));
      if (rule.require_any && !rule.require_any.some((p) => isFilled(getPath(t.data, p)))) {
        missing.push(rule.require_any.join('|'));
      }
      const assertFailed = rule.assert !== undefined && !jsonLogic.apply(rule.assert as never, t.data);
      if (missing.length === 0 && !assertFailed) continue;

      const q = rule.gap_question?.[lang] ?? rule.gap_question?.['en'];
      findings.push({
        rule_id: rule.id,
        severity: rule.severity,
        scope: rule.scope,
        wound_n: t.n,
        missing,
        message: fill(rule.message, t.data),
        gap_question: q ? fill(q, t.data) : undefined,
        citations: resolveCitations(rule.citations, ruleFile.sources),
      });
    }
  }

  // Stable order: blocking first, then case-level, then by wound number, then rule id.
  findings.sort((a, b) =>
    (a.severity === b.severity ? 0 : a.severity === 'block' ? -1 : 1) ||
    (a.wound_n ?? 0) - (b.wound_n ?? 0) ||
    a.rule_id.localeCompare(b.rule_id));

  const blocking = findings.filter((f) => f.severity === 'block').length;
  return {
    form_id: ruleFile.form_id,
    rules_version: ruleFile.version,
    findings,
    blocking,
    warnings: findings.length - blocking,
    canFinalise: blocking === 0,
  };
}

/** Compact key for tests and eval: "R-W04@2" or "R-C02". */
export const findingKey = (f: Finding): string => (f.wound_n ? `${f.rule_id}@${f.wound_n}` : f.rule_id);
