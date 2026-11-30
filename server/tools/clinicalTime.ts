const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
const hindiMonths = ['जनवरी','फरवरी','मार्च','अप्रैल','मई','जून','जुलाई','अगस्त','सितंबर','अक्टूबर','नवंबर','दिसंबर'];
const hours = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
const hindiHours = ['शून्य','एक','दो','तीन','चार','पाँच','छह','सात','आठ','नौ','दस','ग्यारह','बारह'];
const latinHours = ['shunya','ek','do','teen','chaar','paanch','chhe','saat','aath','nau','das','gyarah','barah'];
const ordinalDays = ['first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth','eleventh','twelfth','thirteenth','fourteenth','fifteenth','sixteenth','seventeenth','eighteenth','nineteenth','twentieth'];

function speech(value: string): string {
  const text = value.normalize('NFKC').toLowerCase().replace(/[०-९]/g, c => String(c.charCodeAt(0)-0x966))
    .replace(/\b(\d{1,2})[./-]([a-z]{3,9})[./-](\d{4})\b/g,'$1 $2 $3')
    .replace(/\b(\d{1,2})\s+(\d{1,2})\s+(\d{4})\b/g,'$1/$2/$3')
    .replace(/\b([ap])\.?\s*m\.(?=\s|$)|\b([ap])\.m\b/g, (_, a, b) => (a ?? b) + 'm')
    .replace(/साढ़े|साढ़े|\b(?:saadhe|sadhe|saade)\b/gu,' halfpast ')
    .replace(/शाम|\b(?:shaam|sham)\b/gu,' evening ').replace(/रात|\braat\b/gu,' night ')
    .replace(/सुबह|\bsubah\b/gu,' morning ').replace(/दोपहर|\bdopahar\b/gu,' afternoon ')
    .replace(/आज|\baaj\b/gu,' today ').replace(/बजे|\bbaje\b/gu,' ')
    .replace(/\bnoon\b/g,'12 pm').replace(/\bmidnight\b/g,'12 am')
    .replace(/\b(\d{2})(\d{2})\s*(?:hours|hrs)\b/g,'$1:$2')
    .replace(/पांच/gu,'पाँच').replace(/नवम्बर/gu,'नवंबर');
  return text.replace(/\b(twenty|thirty)[ -](first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\b/g,
    (_, tens, unit) => String((tens === 'twenty' ? 20 : 30) + ordinalDays.indexOf(unit) + 1))
    .replace(/[\p{L}\p{M}]+/gu, word => {
    if (ordinalDays.includes(word)) return String(ordinalDays.indexOf(word) + 1);
    if (word === 'thirtieth') return '30';
    const m = hindiMonths.indexOf(word);
    if (m >= 0) return ' ' + months[m] + ' ';
    for (const list of [hours, hindiHours, latinHours]) {
      const n = list.indexOf(word);
      if (n >= 0) return String(n);
    }
    return word;
  }).replace(/\b(?:half past|halfpast)\s+(\d{1,2})\b/g,'$1:30')
    .replace(/(?:\b(?:quarter past|sa[wv]aa?)|सवा)\s+(\d{1,2})\b/gu,'$1:15')
    .replace(/\b(\d{1,2})\s+(thirty|fifteen|forty[ -]five)\b/g, (_, h, m) => h + ':' + (m === 'thirty' ? '30' : m === 'fifteen' ? '15' : '45'));
}

const monthPattern = months.map(m => m.slice(0,3) + '(?:' + m.slice(3) + ')?').join('|');
const ordinal = '(?:st|nd|rd|th)?';
const datePattern = new RegExp('\\b(?:today|yesterday|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[./-]\\d{1,2}[./-]\\d{4}|\\d{1,2}' + ordinal + '\\s+(?:of\\s+)?(?:' + monthPattern + ')(?:,?\\s+\\d{4})?|(?:' + monthPattern + ')\\s+\\d{1,2}' + ordinal + '(?:,?\\s+\\d{4})?)\\b','gi');

/** Return only an actual quoted date, and only if every date in this sentence agrees. */
export function uniqueDateQuote(sentence:string, reference:string):string|null {
  if(/\b(?:or|ya|kal|tomorrow)\b|कल|या\s/u.test(sentence))return null;
  const pattern=new RegExp(datePattern.source+'|\\baaj\\b|आज|[०-९0-9]{1,2}\\s+(?:'+hindiMonths.join('|')+')(?:\\s+[०-९0-9]{4})?','giu');
  const dates=[...sentence.matchAll(pattern)].map(m=>m[0]);
  const days=new Set(dates.map(d=>clinicalInstant(d+' 00:00',reference)));
  return days.size===1 && !days.has(null) ? dates.at(-1)! : null;
}

function localDay(raw: string, reference: string): string | null {
  const now = new Date(Date.parse(reference) + 330 * 60_000);
  if (!Number.isFinite(+now)) return null;
  if (raw === 'today' || raw === 'yesterday') return new Date(+now - (raw === 'yesterday' ? 86400000 : 0)).toISOString().slice(0,10);
  if (/^\d{4}-/.test(raw)) return raw;
  const parts = raw.replace(/(\d)(?:st|nd|rd|th)\b/g,'$1').replace(/\bof\b/g,' ').split(/[\s,./-]+/);
  const firstIsMonth = /^[a-z]/.test(parts[0]!);
  const monthText = parts[firstIsMonth ? 0 : 1]!;
  const month = /^\d/.test(monthText) ? Number(monthText) : months.findIndex(m => m === monthText || m.slice(0,3) === monthText) + 1;
  return [parts[2] ?? now.getUTCFullYear(),String(month).padStart(2,'0'),parts[firstIsMonth ? 1 : 0]!.padStart(2,'0')].join('-');
}

function instant(day: string, hour: number, minute: number, second = 0, fraction = '', zone = '+05:30'): string | null {
  const calendar = new Date(day + 'T00:00:00Z');
  if (!Number.isFinite(+calendar) || calendar.toISOString().slice(0,10) !== day || hour > 23 || minute > 59 || second > 59) return null;
  const clock = [hour,minute,second].map(n => String(n).padStart(2,'0')).join(':');
  const result = new Date(day + 'T' + clock + fraction + zone);
  return Number.isFinite(+result) ? result.toISOString() : null;
}

/** Interpret the officer's clock in India unless a timestamp carries an explicit offset. */
export function clinicalInstant(value: unknown, referenceTime: string): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null;
  const iso = /^(\d{4}-\d\d-\d\d)t(\d\d):(\d\d)(?::(\d\d)(\.\d{1,3})?)?(z|[+-]\d\d:\d\d)?$/i.exec(value.trim());
  if (iso) return instant(iso[1]!, +iso[2]!, +iso[3]!, Number(iso[4] ?? 0), iso[5], iso[6]?.toUpperCase());
  const text = speech(value);
  if (/\b(?:or|around|approximately|about|kal)\b|लगभग|कल/u.test(text)) return null;
  const dates = [...text.matchAll(datePattern)];
  if (!dates.length) return null;
  const days = new Set(dates.map(date=>localDay(date[0],referenceTime)));
  if(days.size!==1 || (dates.length>1 && /\b(?:or|ya)\b|या/u.test(text)))return null;
  const day = localDay(dates[0]![0], referenceTime);
  if (!day) return null;
  const clockText = text.replace(datePattern,' ').replace(/\b(?:at|on|the|that|in|ist|ko)\b|को|[,.;]/gu,' ').trim();
  let parts: RegExpExecArray | RegExpMatchArray | null = /^(?:(morning|afternoon|evening|night)\s+)?(\d{1,2})(?::(\d\d)(?::(\d\d))?)?\s*(am|pm|morning|afternoon|evening|night)?$/.exec(clockText.replace(/\s+/g,' '));
  // Spoken quotes carry extra words ("4:30 am ko aaya"). Accept exactly one explicit clock (with minutes or am/pm/period).
  if (!parts) {
    const found = [...clockText.matchAll(/(?:\b(morning|afternoon|evening|night)\s+)?\b(\d{1,2})(?::(\d\d)(?::(\d\d))?)?\s*(am|pm|morning|afternoon|evening|night)?\b/g)]
      .filter(m => m[3] !== undefined || m[1] !== undefined || m[5] !== undefined);
    if (found.length === 1) parts = found[0]!;
  }
  if (!parts) return null;
  // "subah 4:30 am" agrees; "shaam 4 am" contradicts.
  const late = (p: string) => ['pm','afternoon','evening','night'].includes(p);
  if (parts[1] && parts[5] && late(parts[1]) !== late(parts[5])) return null;
  const period = parts[5] === 'am' || parts[5] === 'pm' ? parts[5] : parts[1] ?? parts[5];
  let hour = Number(parts[2]);
  if (period) {
    if (hour < 1 || hour > 12) return null;
    if (period === 'night' && hour < 6) return null;
    hour = hour % 12 + (['pm','afternoon','evening'].includes(period) || (period === 'night' && hour !== 12) ? 12 : 0);
  } else if (!parts[3] || parts[2]!.length < 2) return null;
  return instant(day,hour,Number(parts[3] ?? 0),Number(parts[4] ?? 0));
}
