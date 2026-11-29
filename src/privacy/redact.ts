export type RedactionKind = 'PATIENT_NAME' | 'INFORMANT_NAME' | 'PHONE' | 'MLC_NUMBER' | 'ADDRESS';

export interface PiiFields {
  readonly patientName?: string;
  readonly informantName?: string;
  readonly phoneNumbers?: readonly string[];
  readonly mlcNumber?: string;
  readonly address?: string;
}

export interface RedactionReplacement {
  readonly token: string;
  readonly original: string;
  readonly kind: RedactionKind;
}

export interface RedactionResult {
  readonly redactedText: string;
  readonly replacements: readonly RedactionReplacement[];
}

interface Candidate {
  readonly kind: RedactionKind;
  readonly value: string;
}

export function redactForModel(text: string, pii: PiiFields): RedactionResult {
  const candidates = collectCandidates(pii).sort((left, right) => right.value.length - left.value.length);
  const replacements: RedactionReplacement[] = [];
  const countByKind = new Map<RedactionKind, number>();
  let redactedText = text;

  for (const candidate of candidates) {
    redactedText = redactedText.replace(patternFor(candidate), (original) => {
      const count = (countByKind.get(candidate.kind) ?? 0) + 1;
      countByKind.set(candidate.kind, count);
      const token = `[${candidate.kind}_${count}]`;
      replacements.push({ token, original, kind: candidate.kind });
      return token;
    });
  }

  return { redactedText, replacements };
}

export function restoreRedactions(text: string, replacements: readonly RedactionReplacement[]): string {
  if (replacements.length === 0) return text;
  const originalByToken = new Map(replacements.map((replacement) => [replacement.token, replacement.original]));
  const tokenPattern = new RegExp(replacements.map((replacement) => escapeRegExp(replacement.token)).join('|'), 'g');
  return text.replace(tokenPattern, (token) => originalByToken.get(token) ?? token);
}

function collectCandidates(pii: PiiFields): Candidate[] {
  const values: Candidate[] = [
    { kind: 'PATIENT_NAME', value: pii.patientName ?? '' },
    { kind: 'INFORMANT_NAME', value: pii.informantName ?? '' },
    { kind: 'MLC_NUMBER', value: pii.mlcNumber ?? '' },
    { kind: 'ADDRESS', value: pii.address ?? '' },
    ...(pii.phoneNumbers ?? []).map((value): Candidate => ({ kind: 'PHONE', value })),
  ];
  return values
    .map((candidate) => ({ ...candidate, value: candidate.value.trim() }))
    .filter((candidate) => candidate.value.length > 0);
}

function patternFor(candidate: Candidate): RegExp {
  if (candidate.kind !== 'PHONE') return new RegExp(escapeRegExp(candidate.value), 'giu');
  const digits = [...candidate.value].filter((character) => /\d/.test(character));
  if (digits.length < 7) return new RegExp(escapeRegExp(candidate.value), 'gu');
  return new RegExp(`(?<!\\d)${digits.map(escapeRegExp).join('[\\s()-]*')}(?!\\d)`, 'gu');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
