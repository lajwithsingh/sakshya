import { parseGapAnswer } from './gapParser.ts';
import type { CaseData, Finding, Wound } from './rules.ts';

export interface GapApplyResult {
  readonly ok: true;
  readonly caseData: CaseData;
  readonly field: string;
  readonly woundN: number | null;
  readonly oldValue: unknown;
  readonly newValue: string | number | boolean;
  readonly quote: string;
}

export interface GapApplyError {
  readonly ok: false;
  readonly reason: 'no_missing_field' | 'unparsed_or_ambiguous';
}

function targetFieldForFinding(finding: Finding): string | null {
  const first = finding.missing[0];
  if (first !== undefined) {
    // require_any encodes alternatives as "depth_cm|depth_desc"; default to depth_desc for voice.
    if (first.includes('|')) {
      const parts = first.split('|');
      return parts.includes('depth_desc') ? 'depth_desc' : (parts[0] ?? null);
    }
    return first;
  }
  if (finding.rule_id === 'R-C01') return 'no_other_injuries_statement';
  if (finding.rule_id === 'R-C02') return 'stated_injury_count';
  return null;
}

export function applyGapAnswer(
  caseData: CaseData,
  finding: Finding,
  rawAnswer: string,
  vocab: Record<string, readonly string[]> = {},
): GapApplyResult | GapApplyError {
  const field = targetFieldForFinding(finding);
  if (field === null) return { ok: false, reason: 'no_missing_field' };

  const parsed = parseGapAnswer(field, rawAnswer, vocab);
  if (parsed === null) return { ok: false, reason: 'unparsed_or_ambiguous' };

  if (finding.scope === 'case') {
    const oldValue =
      field === 'stated_injury_count'
        ? caseData.stated_injury_count
        : caseData.no_other_injuries_statement;
    const nextCase: CaseData = {
      ...caseData,
      [field]: parsed.value,
    };
    return {
      ok: true,
      caseData: nextCase,
      field,
      woundN: null,
      oldValue,
      newValue: parsed.value,
      quote: parsed.quote,
    };
  }

  if (finding.scope === 'wound' && finding.wound_n !== undefined) {
    let oldValue: unknown = null;
    const nextWounds: Wound[] = caseData.wounds.map((w, idx) => {
      const n = w.n ?? idx + 1;
      if (n !== finding.wound_n) return w;
      oldValue = (w as unknown as Record<string, unknown>)[field] ?? null;
      return {
        ...w,
        [field]: parsed.value,
        evidence: { ...(w.evidence ?? {}), [field]: parsed.quote },
      };
    });
    return {
      ok: true,
      caseData: { ...caseData, wounds: nextWounds },
      field,
      woundN: finding.wound_n,
      oldValue,
      newValue: parsed.value,
      quote: parsed.quote,
    };
  }

  return { ok: false, reason: 'no_missing_field' };
}
