import { quoteSupportsValue, numbersIn } from '../../src/engine/evidence.ts';
import { validFormValue, type FormField } from '../records/formFields.ts';
import { originalQuote, resolveTimeEvidence } from './voiceEvidence.ts';

export interface ReviewedField {
  path: string;
  value: unknown;
  quote: string;
  dateQuote?: string;
}

export function statedAssaultSubtype(transcript:string):ReviewedField|null {
  const matches=[...transcript.matchAll(/(?:^|[.!?।\n])\s*((?:(?:this|it) (?:was|is) (?:a |an )?|yeh |ye |यह )(blunt|firearm|general) injury(?: (?:ka case hai|hai|है))?)\s*(?=[.!?।\n]|$)/giu)];
  if(!matches.length || new Set(matches.map(match=>match[2]!.toLowerCase())).size!==1)return null;
  return {path:'assault.subtype',value:matches[0]![2]!.toLowerCase(),quote:matches[0]![1]!};
}

// Whole utterances only. Keep native-script approvals separate from free-form corrections.
const regionalApprovals = new Set([
  'हो', 'होय', 'बरोबर आहे', 'हो बरोबर आहे', 'ஆம்', 'ஆமாம்', 'అవును',
  'হ্যাঁ', 'হ্যাঁ ঠিক আছে', 'હા', 'હા બરાબર છે', 'ಹೌದು', 'അതെ', 'ਹਾਂ', 'ਹਾਂ ਜੀ',
  'ہاں', 'جی ہاں', 'ହଁ',
].map(phrase => phrase.normalize('NFKC')));

// Use the whole reply since the readback. A qualification such as "yes, except..."
// must return to review. Never interpret an affirmative inside someone else's history.
export function approvesBrief(reply: string): boolean {
  const words = reply.normalize('NFKC').toLowerCase().replace(/[.,!?।،۔'’\s]+/gu,' ').trim();
  if (!words || words.length>240) return false;
  if (regionalApprovals.has(words)) return true;
  const affirmation = /^(?:yes|yeah|yep|okay|ok|haan|han|ha+|ji|jee|correct|confirmed|i confirm(?: that)?|that(?: s| is) (?:all )?(?:right|correct)|everything (?:is|looks) (?:right|correct|good)|looks good|bilkul|sahi hai|sab sahi hai|theek hai|thik hai|हाँ|हां|जी|बिल्कुल|सही है|सब सही है|ठीक है)(?: |$)/u;
  let remaining = words;
  while (remaining.match(affirmation)) remaining = remaining.replace(affirmation,'');
  return remaining!==words && /^(?:(?:please )?(?:go ahead(?: and )?)?(?:save(?: it| them| this| the brief| the record| the details| all of it)?)?|save kar do|save karo|darj karo|सेव कर दो|दर्ज करो)?$/u.test(remaining);
}

export function reviewField(field:FormField, proposal:Record<string,unknown>, transcript:string, now:string):ReviewedField|null {
  if (!field.editable || proposal['value']==null) return null;
  if (field.type==='time') {
    const time=resolveTimeEvidence(transcript,proposal['evidence_quote'],proposal['date_quote'],proposal['value'],now);
    return time ? {path:field.path,value:time.instant,quote:time.quote,...(time.dateQuote?{dateQuote:time.dateQuote}:{})} : null;
  }
  const quote=originalQuote(transcript,proposal['evidence_quote']);
  if(!quote)return null;
  if(field.path==='sexual_violence.report_purpose' && !originalQuote(quote,proposal['value']))return null;
  if(field.path==='assault.injury_opinion' && !/\b(?:opinion|simple|grievous|nature|age|old|recent|reserved|rai|raay|umar|sadharan|gambhir)\b|राय|साधारण|गंभीर|उम्र|पुरान/iu.test(quote))return null;
  let value=proposal['value'];
  if(field.type==='text' && typeof value==='string'){
    const spokenForms=[value,value.replace(/\s*\/\s*/g,' by '),value.replace(/\s*\/\s*/g,' over ')];
    const stated=spokenForms.map(form=>originalQuote(quote,form)).find(Boolean)??null;
    if(field.supplemental && !stated && quote!==value.trim())return null;
    value=stated??quote;
  }
  if(!validFormValue(field,value))return null;
  if(field.type==='number' && !numbersIn(quote).includes(Number(value)))return null;
  if(field.path==='wounds' && Array.isArray(value) && !value.every(row=>
    Object.entries(row).every(([key,v])=>{
      if(v==null)return true;
      if(['weapon','depth_desc','age_desc'].includes(key))return typeof v==='string' && !!originalQuote(quote,v);
      if(key.endsWith('_cm') && !/(?:\b(?:cm|mm)\b|centimet|millimet|सेंटीमीटर|मिलीमीटर)/iu.test(quote))return false;
      return quoteSupportsValue(key,v,quote);
    })))return null;
  return {path:field.path,value,quote};
}
