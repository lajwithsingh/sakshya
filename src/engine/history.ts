// Pure helper to attach family-narrated alleged history without touching clinical findings (F10).
import type { AllegedHistory, CaseData } from './rules.ts';

export function attachAllegedHistory(caseData: CaseData, history: AllegedHistory): CaseData {
  return {
    ...caseData,
    alleged_history: {
      text_original: history.text_original,
      language: history.language,
      text_en: history.text_en,
      informant_name: history.informant_name,
      informant_relation: history.informant_relation,
      readback_confirmed: history.readback_confirmed,
    },
  };
}
