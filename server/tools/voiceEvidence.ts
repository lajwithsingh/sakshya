import { clinicalInstant, uniqueDateQuote } from './clinicalTime.ts';

const word = /\d+(?:[.:/+-]\d+)*|[\p{L}\p{M}]+|[%+−-]/gu;

/** Return a slice of the original narration. Formatting changes never become audit evidence. */
export function originalQuote(narration: string, proposed: unknown): string | null {
  if (typeof proposed !== 'string' || proposed.trim().length < 2 || proposed.length > 2000) return null;
  const query = proposed.trim();
  const tokens = [...query.matchAll(word)].map(token => token[0].toLowerCase());
  if (!tokens.length) return null;
  const source = [...narration.matchAll(word)];
  for (let i = 0; i <= source.length - tokens.length; i++) {
    if (!tokens.every((token,j) => source[i+j]![0].toLowerCase() === token)) continue;
    const first = source[i]!, last = source[i+tokens.length-1]!;
    return narration.slice(first.index, last.index + last[0].length);
  }
  return null;
}

/** Retain the place and timing together when a short quote identifies a follow-up plan. */
export function followupEvidence(narration: string, quote: string): string | null {
  const plans = narration.split(/[\n;!?।]|\.(?=\s|$)/u).map(s=>s.trim()).filter(s=>
    s.includes(quote) && /^(?:the |our )?(?:next (?:contact|visit|appointment)|follow[ -]?up|return to|agli (?:mulaqat|mulakat)|अगली (?:मुलाकात|भेंट))/iu.test(s));
  if(plans.length>1)return null;
  return plans[0] ?? quote;
}

function spokenInstant(quote: string, now: string, dateQuote?: string | null): string | null {
  const temporal = quote.trim().replace(/^(?:I\s+|we\s+|(?:the patient\s+))?(?:(?:was |at )?(?:arrived|arrival|examined|examination|accident|incident|admitted|happened|occurred|injured)\s*)+(?:(?:the patient|her|him|them)\s+)?(?:was |at |on )*/i,'')
    .replace(/\s+(?:patient (?:aayi|aaya|arrived)|hospital (?:aayi|aaya))\s*$/i,'')
    .replace(/\s+(?:on )?the same day\s*$/i,'');
  return clinicalInstant(dateQuote ? dateQuote + ' ' + temporal : temporal,now);
}

interface TimeEvidence { instant: string; quote: string; dateQuote?: string }

function nearbyDate(narration:string,quote:string,now:string):string|null {
  const index=narration.indexOf(quote);
  if(index<0 || narration.indexOf(quote,index+1)>=0)return null;
  const start=narration.lastIndexOf('\n',index)+1;
  const end=narration.indexOf('\n',index);
  const turn=narration.slice(start,end<0?undefined:end);
  const sentences=[...new Intl.Segmenter('en',{granularity:'sentence'}).segment(turn)];
  const pos=sentences.findIndex(s=>s.index<=index-start && index-start<s.index+s.segment.length);
  const sentence=sentences[pos]?.segment;
  if(!sentence)return null;
  if(/the same day|usi din|उसी दिन/iu.test(sentence) && pos>0)
    return uniqueDateQuote(sentences[pos-1]!.segment+' '+sentence,now);
  return uniqueDateQuote(sentence,now);
}

export function resolveTimeEvidence(narration: string, proposed: unknown, datePart: unknown, value: unknown, now: string): TimeEvidence | null {
  if (typeof proposed !== 'string') return null;
  // The model can cite the date and the clock separately when they came from different turns.
  const quote = originalQuote(narration,proposed);
  let dateQuote = datePart === undefined ? undefined : originalQuote(narration,datePart);
  if (datePart !== undefined && !dateQuote) return null;
  // "aaj subah 4:30 a.m." sent as the date with "4:30 a.m." as the clock: use the full phrase once.
  let clockQuote = quote;
  if (quote && dateQuote && dateQuote !== quote && dateQuote.includes(quote)) { clockQuote = dateQuote; dateQuote = undefined; }
  const requested = clinicalInstant(value,now) ?? (dateQuote && typeof value === 'string' ? clinicalInstant(dateQuote + ' ' + value,now) : null);
  if (!requested) return null;
  if (clockQuote) {
    if(!spokenInstant(clockQuote,now,dateQuote) && (!dateQuote || /^(?:the same day|same day|usi din|उसी दिन)$/iu.test(dateQuote)))
      dateQuote=nearbyDate(narration,clockQuote,now)??dateQuote;
    const supported = spokenInstant(clockQuote,now,dateQuote);
    if (supported === requested) return { instant: requested, quote: clockQuote, ...(dateQuote ? {dateQuote} : {}) };
    // A longer opening brief may include one explicit ISO timestamp among other words.
    const iso = clockQuote.match(/\b\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)?\b/gi);
    if (!dateQuote && iso?.length === 1 && clinicalInstant(iso[0],now) === requested) return { instant: requested, quote: iso[0]! };
    return null;
  }
  if (spokenInstant(proposed,now,dateQuote) !== requested) return null;
  // Recover the officer's date expression when the model quoted its formatted equivalent.
  // A second matching utterance makes attribution ambiguous. Ask for a narrower quote.
  let found: string | undefined;
  for (const clause of narration.split(/[\n;!?।]|(?<!\b[ap]\.m)\.(?=\s+(?:the |i |we |patient |he |she |they |examined |arrived ))|,(?=\s*(?:then|patient|examined|arrived|accident)\b)/i)) {
    const text = clause.trim();
    if (text && spokenInstant(text,now,dateQuote) === requested) {
      if (found) return null;
      found = text;
    }
  }
  return found ? { instant: requested, quote: found, ...(dateQuote ? {dateQuote} : {}) } : null;
}
