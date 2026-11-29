// Deterministic gap-answer parsers (ADR-011).
// Pure: runs in browser and Node before any LLM fallback.
// Ambiguity (both sides heard, non-cm/mm units like inches) returns null so the UI re-asks.

import { NO_OTHER_OK, numbersIn, quoteSupportsValue } from './evidence.ts';

export interface ParsedGapAnswer {
  readonly field: string;
  readonly value: string | number | boolean;
  readonly quote: string;
}

const SIDE_MATCHERS: ReadonlyArray<readonly [string, RegExp]> = [
  ['left', /\bleft\b|\blt\b|\bbaay[a-z]*|\bbay[ae]n\b|बाय|बाएं|बाईं/iu],
  ['right', /\bright\b|\brt\b|\bdaay[a-z]*|\bday[ae]n\b|दाय|दाएं|दाईं/iu],
  ['midline', /\bmidline\b|\bmid line\b|\bcentre\b|\bcenter\b|\bbeech\b/iu],
  ['bilateral', /\bbilateral\b|\bboth\b|\bdono\b|दोनों/iu],
];

const NATURE_MATCHERS: ReadonlyArray<readonly [string, RegExp]> = [
  ['simple', /\bsimple\b|sadharan|साधारण/iu],
  ['grievous', /\bgrievous\b|gambhir|गंभीर/iu],
  ['dangerous_to_life', /\bdangerous\b/iu],
  ['kept_under_observation', /\bobservation\b/iu],
  ['opinion_reserved', /\breserved?\b/iu],
];

const WEAPON_MATCHERS: ReadonlyArray<readonly [string, RegExp]> = [
  ['blunt', /\bblunt\b|lathi|danda|rod|stick|fist|stone/iu],
  ['sharp', /\bsharp\b|knife|chaku|chaaku|blade|talwar|axe/iu],
  ['pointed', /\bpointed\b|screw|needle|suia/iu],
  ['firearm', /\bfirearm\b|gun|bullet|goli|pistol/iu],
  ['thermal', /\bthermal\b|burn|fire|aag|hot/iu],
  ['chemical', /\bchemical\b|acid|tezaab/iu],
  ['electrical', /\belectrical\b|current|shock|bijli/iu],
  ['animal_bite', /\banimal[\s_]*bite\b|dog|kutta|bite/iu],
];

const DEPTH_DESC_MATCHERS: ReadonlyArray<readonly [string, RegExp]> = [
  ['superficial', /\bsuperficial\b/iu],
  ['skin_deep', /\bskin[\s_]*deep\b/iu],
  ['subcutaneous', /\bsubcutaneous\b/iu],
  ['muscle_deep', /\bmuscle[\s_]*deep\b/iu],
  ['bone_deep', /\bbone[\s_]*deep\b/iu],
  ['cavity_deep', /\bcavity[\s_]*deep\b/iu],
];

function parseSizeField(field: string, answer: string): ParsedGapAnswer | null {
  const q = answer.toLowerCase().normalize('NFC');
  if (/\b(inch|inches|inchi|ft|feet|foot)\b|इंच/u.test(q)) return null;

  const nums = numbersIn(answer);
  if (nums.length === 0) return null;

  const hasMm = /\d\s*mm\b|\bmm\b|millimet/u.test(q);
  const hasCm = /\d\s*cm\b|\bcm\b|centimet/u.test(q);
  const scale = hasMm && !hasCm ? 0.1 : 1;

  // If the doctor spoke "4 by 1" while answering width_cm, take the second number; otherwise first.
  const hasPair = /\bby\b|[x×]/u.test(q) && nums.length >= 2;
  const rawVal = field === 'width_cm' && hasPair ? nums[1]! : nums[0]!;
  const value = Math.round(rawVal * scale * 1000) / 1000;
  if (!(value > 0)) return null;
  if (!quoteSupportsValue(field, value, answer)) return null;

  return { field, value, quote: answer };
}

function parseSideField(answer: string): ParsedGapAnswer | null {
  const matches = SIDE_MATCHERS.filter(([, re]) => re.test(answer)).map(([val]) => val);
  if (matches.length !== 1) return null;
  const value = matches[0]!;
  if (!quoteSupportsValue('side', value, answer)) return null;
  return { field: 'side', value, quote: answer };
}

function parseFromMatchers(
  field: string,
  answer: string,
  matchers: ReadonlyArray<readonly [string, RegExp]>,
): ParsedGapAnswer | null {
  const matches = matchers.filter(([, re]) => re.test(answer)).map(([val]) => val);
  if (matches.length !== 1) return null;
  return { field, value: matches[0]!, quote: answer };
}

function parseClauseField(answer: string): ParsedGapAnswer | null {
  const match = /(?:clause|khand|116)?\s*\(?([a-h])\)?\b/iu.exec(answer.trim());
  if (!match?.[1]) return null;
  return { field: 'bns116_clause', value: match[1].toLowerCase(), quote: answer };
}

function parseEnumVocab(field: string, answer: string, vocab: readonly string[]): ParsedGapAnswer | null {
  const normalized = answer.trim().toLowerCase().replace(/\s+/g, '_');
  if (vocab.includes(normalized)) return { field, value: normalized, quote: answer };
  const hits = vocab.filter((item) => new RegExp(`\\b${item.replace(/_/g, '[\\s_]+')}\\b`, 'iu').test(answer));
  if (hits.length === 1) return { field, value: hits[0]!, quote: answer };
  return null;
}

export function parseGapAnswer(
  field: string,
  rawAnswer: string,
  vocab: Record<string, readonly string[]> = {},
): ParsedGapAnswer | null {
  const answer = rawAnswer.trim();
  if (answer.length < 2) return null;

  if (field === 'length_cm' || field === 'width_cm' || field === 'depth_cm') {
    return parseSizeField(field, answer);
  }
  if (field === 'side') {
    return parseSideField(answer);
  }
  if (field === 'nature') {
    return parseFromMatchers('nature', answer, NATURE_MATCHERS);
  }
  if (field === 'weapon') {
    return parseFromMatchers('weapon', answer, WEAPON_MATCHERS);
  }
  if (field === 'depth_desc') {
    return parseFromMatchers('depth_desc', answer, DEPTH_DESC_MATCHERS);
  }
  if (field === 'bns116_clause') {
    return parseClauseField(answer);
  }
  if (field === 'stated_injury_count') {
    const nums = numbersIn(answer).filter((n) => Number.isInteger(n) && n > 0);
    if (nums.length !== 1) return null;
    return { field, value: nums[0]!, quote: answer };
  }
  if (field === 'no_other_injuries_statement') {
    if (NO_OTHER_OK(answer) || /^(yes|haan|no|nahi|none|confirmed)$/iu.test(answer)) {
      return { field, value: true, quote: answer };
    }
    return null;
  }

  const allowed = vocab[field];
  if (allowed) return parseEnumVocab(field, answer, allowed);
  return null;
}
