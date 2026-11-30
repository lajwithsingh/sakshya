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

/** Hindi in Devanagari, or romanised Hindi/Hinglish (two or more common Hindi words). Saved values must be English. */
export function looksHindi(text:string):boolean {
  if(/[ऀ-ॿ]/u.test(text))return true;
  const words=text.toLowerCase().match(/\b(?:ne|se|ko|ka|ki|ke|hai|hain|tha|thi|aur|pe|par|mein|kiya|gaya|gayi|lagi|laga|maara|mara|nahi|wala|wali|uska|uski|unka|unki|bhai|padosi|lekar|aaya|aayi|hua|hui)\b/g);
  return (words?.length??0)>=2;
}

/** English clinical terms; a sentence with none was said in Hindi or Hinglish, so its sites arrive translated. */
const englishClinicalTerms=/\b(?:abras|lacer|contus|incis|stab|burn|fractur|bruis|swell|wound|injur|forearm|arm|hand|leg|thigh|head|scalp|chest|abdom|back|neck|face|knee|shoulder|wrist|ankle|foot|finger|eye|ear|nose|lip|chin|cheek|forehead)/i;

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
    // Saved values are English. Words said in English are kept as said; Hindi or Hinglish is saved as a faithful English
    // rendering, with the practitioner's original words kept as the evidence quote. The rendering may not add numbers
    // and may not be much longer than what was said.
    if(looksHindi(value))return null;
    if(stated)value=stated;
    else{
      const words=value.trim().split(/\s+/u).length,quoteWords=quote.trim().split(/\s+/u).length;
      const said=numbersIn(quote);
      if(words>Math.max(quoteWords*3,quoteWords+15) || numbersIn(value).some(n=>!said.includes(n)))return null;
      value=value.trim();
    }
  }
  if(!validFormValue(field,value))return null;
  if(field.type==='number' && !numbersIn(quote).includes(Number(value)))return null;
  // Each wound row must be supported by one sentence of the quote (or the whole quote), so a multi-wound
  // summary such as "Pehli, left forearm …. Doosri, right thigh …" supports each row on its own.
  const supportsCell=(key:string,v:unknown,text:string)=>{
    if(v==null)return true;
    // Injury type and site must echo the practitioner's words (a shared word stem such as "lacer" or "thigh");
    // skipped when the sentence is Hindi or Hinglish ("baayen haath"), because the site then arrives translated.
    if((key==='type'||key==='region') && typeof v==='string' && !/[ऀ-ॿ]/u.test(text) && englishClinicalTerms.test(text)){
      const stems=v.toLowerCase().split(/[^a-z]+/).filter(word=>word.length>=4).map(word=>word.slice(0,5));
      return stems.length===0 || stems.some(stem=>text.toLowerCase().includes(stem));
    }
    if(['weapon','depth_desc','age_desc'].includes(key))return typeof v==='string' && (!!originalQuote(text,v) || (!englishClinicalTerms.test(text) && !looksHindi(v)));
    if(key.endsWith('_cm') && !/(?:\b(?:cm|mm)\b|centimet|millimet|सेंटीमीटर|मिलीमीटर)/iu.test(text))return false;
    return quoteSupportsValue(key,v,text);
  };
  const split=(text:string)=>text.split(/(?<=[.;!?।])\s+|\n+/u).map(part=>part.trim()).filter(Boolean);
  // The quoted words first; for wound rows, any sentence the practitioner said in this record may support a row.
  const sentences=[quote,...split(quote),...(field.path==='wounds'?split(transcript):[])];
  const support:string[]=[];
  if(field.path==='wounds' && Array.isArray(value)){
    // Keep each row's details that one sentence supports and drop details that were never said (for example an
    // invented "nature"); a row still needs its injury type and site.
    const kept:Record<string,unknown>[]=[];
    for(const row of value){
      if(!row || typeof row!=='object' || Array.isArray(row))return null;
      let best:Record<string,unknown>|null=null;
      let bestText='';
      for(const text of sentences){
        // Side and measurements must match what was said; only narrative extras may be dropped.
        const entries=Object.entries(row as Record<string,unknown>);
        if(entries.some(([key,v])=>['side','length_cm','width_cm','depth_cm'].includes(key) && !supportsCell(key,v,text)))continue;
        const cells=Object.fromEntries(entries.filter(([key,v])=>supportsCell(key,v,text)));
        if(typeof cells['type']==='string' && cells['type'].trim() && typeof cells['region']==='string' && cells['region'].trim()
          && (!best || Object.keys(cells).length>Object.keys(best).length)){best=cells;bestText=text;}
      }
      if(!best)return null;
      kept.push(best);
      if(!support.includes(bestText))support.push(bestText);
    }
    value=kept;
    // The saved evidence is exactly the sentences that support the rows.
    return {path:field.path,value,quote:support.length===1?support[0]!:support.join(' … ')};
  }
  return {path:field.path,value,quote};
}
