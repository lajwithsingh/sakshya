export interface DraftPhrase { label: string; text: string }

// These are excerpts for the officer to review while speaking. Only the record service can save a field.
const cues = [
  ['draftArrival', /\b(?:arrived|arrival|brought in|pahuncha|pahunchi|hospital aaya)\b|अस्पताल पहुँ|लाया गया/giu],
  ['draftExam', /\b(?:examined|examination|on exam|examination kiya|jaanch ki)\b|जाँच की|परीक्षण किया/giu],
  ['draftIncident', /\b(?:accident|collision|incident|tak[k]?ar|haadsa)\b|दुर्घटना|हादसा/giu],
  ['draftFindings', /\b(?:findings?|abrasion|laceration|bruise|burns?|wound|chot)\b|चोट|घाव/giu],
  ['draftCare', /\b(?:treated|treatment|dressed|dressing|sutured|ilaaj)\b|उपचार|इलाज/giu],
] as const;

export function draftPhrases(text: string): DraftPhrase[] {
  const result: DraftPhrase[] = [];
  for (const clause of text.split(/[,;!?।\n]|\.(?=\s|$)(?!\s*m\.)/iu)) {
    const matches = cues.flatMap(([label,pattern]) => [...clause.matchAll(pattern)].map(m => ({ label, at: m.index }))).sort((a,b) => a.at-b.at);
    // Keep modifiers such as "no" or "possible" with the entire observation.
    if (matches[0]) result.push({ label: matches[0].label, text: clause.trim() });
  }
  return result;
}
