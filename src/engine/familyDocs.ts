// Pure templates and deterministic flags for family alleged history (F18, F19, F20).
// Never alters or "improves" the informant's narrative, and never auto-resolves mismatches.

import type { AllegedHistory } from './rules.ts';

export interface FamilyDocItem {
  readonly id: 'mlc_history' | 'pmjay_self_declaration' | 'form_vi_item_52_draft';
  readonly title: string;
  readonly informantLabel: string;
  readonly body: string;
}

export interface MlcRecordContext {
  readonly mlcNumber: string;
  readonly incidentDate?: string;
  readonly incidentPlace?: string;
}

export interface MismatchResult {
  readonly mismatch: boolean;
  readonly reasons: readonly string[];
}

export interface HitAndRunResult {
  readonly flagged: boolean;
  readonly citation: string;
  readonly message: string;
}

export function renderThreeFamilyDocs(
  history: AllegedHistory,
  context: MlcRecordContext,
): readonly FamilyDocItem[] {
  const informant = `${history.informant_name ?? 'Unknown informant'} (${history.informant_relation ?? 'relation not stated'})`;
  const accountText = history.text_original?.trim() || 'No statement recorded.';
  const translationNote = history.text_en ? `\nMachine English translation (unverified): "${history.text_en.trim()}"` : '';
  const label = `Informant's account — ${informant} (verbatim, not altered by app)`;

  return [
    {
      id: 'mlc_history',
      title: 'MLC Alleged History',
      informantLabel: label,
      body: `MLC No: ${context.mlcNumber}\nAlleged history (as given by ${informant}): "${accountText}"${translationNote}`,
    },
    {
      id: 'pmjay_self_declaration',
      title: 'PM-JAY Self-Declaration Draft',
      informantLabel: label,
      body: `Declaration by ${informant} regarding incident for MLC ${context.mlcNumber}:\n"${accountText}"${translationNote}`,
    },
    {
      id: 'form_vi_item_52_draft',
      title: 'Form VI Item 52 Draft (for clinician review)',
      informantLabel: label,
      body: `Item 52 — Brief account of incident (as stated by ${informant}):\n"${accountText}"${translationNote}`,
    },
  ];
}

export function detectHistoryMismatch(
  record: MlcRecordContext,
  history: AllegedHistory | null | undefined,
): MismatchResult {
  if (!history?.text_original) return { mismatch: false, reasons: [] };
  const combined = `${history.text_original} ${history.text_en ?? ''}`.toLowerCase();
  const reasons: string[] = [];

  if (record.incidentDate) {
    const recordDate = record.incidentDate.slice(0, 10).toLowerCase();
    const dateMatches: string[] = combined.match(/\b20\d{2}-\d{2}-\d{2}\b/g) ?? [];
    if (dateMatches.length > 0 && !dateMatches.includes(recordDate)) {
      reasons.push(`Date in family account (${dateMatches[0]}) differs from MLC record (${recordDate}).`);
    }
  }

  if (record.incidentPlace && record.incidentPlace.trim().length >= 3) {
    const place = record.incidentPlace.trim().toLowerCase();
    const otherPlaceMatch = /\bat\s+([a-z]{3,20})\b/i.exec(combined);
    if (otherPlaceMatch?.[1] && !place.includes(otherPlaceMatch[1].toLowerCase())) {
      reasons.push(
        `Place mentioned in family account ("${otherPlaceMatch[1]}") differs from MLC record ("${record.incidentPlace}").`,
      );
    }
  }

  return { mismatch: reasons.length > 0, reasons };
}

const UNIDENTIFIED_VEHICLE_RE =
  /\b(unidentified|unknown vehicle|hit[\s-]*and[\s-]*run|no number plate|bhaag gay[aei]|pata nahi|anjani gaadi)\b|अज्ञात\s*वाहन|फरार/iu;

export function detectHitAndRun(history: AllegedHistory | null | undefined): HitAndRunResult {
  if (!history?.text_original) {
    return { flagged: false, citation: 'G.S.R. 163(E)', message: '' };
  }
  const combined = `${history.text_original} ${history.text_en ?? ''}`;
  if (!UNIDENTIFIED_VEHICLE_RE.test(combined)) {
    return { flagged: false, citation: 'G.S.R. 163(E)', message: '' };
  }
  return {
    flagged: true,
    citation: 'G.S.R. 163(E)',
    message:
      'Unidentified vehicle mentioned: the Compensation to Victims of Hit and Run Motor Accidents Scheme, 2022 (G.S.R. 163(E)) may apply.',
  };
}
