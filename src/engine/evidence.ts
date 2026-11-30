// Evidence checks shared by the app (drop unsupported values) and the eval scorer.
// A value is kept only if (1) its quote appears in the narration as whole words and (2) the quote actually says that value.
export const normText = (s: string): string =>
  s.normalize('NFC').toLowerCase().replace(/[\s.,;:!?।'"()\-–]+/g, ' ').trim();

const MIN_QUOTE_CHARS = 3;

/** Quote found verbatim (case/punctuation-insensitive) on word boundaries, and at least 3 characters long. */
export function quoteFound(quote: string | undefined | null, narration: string): boolean {
  if (!quote) return false;
  const q = normText(quote);
  if (q.length < MIN_QUOTE_CHARS) return false;
  return ` ${normText(narration)} `.includes(` ${q} `);
}

// ---- Numbers spoken in Hinglish (ADR-011) ----
const UNITS: Record<string, number> = {
  zero: 0, shunya: 0, ek: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, chaar: 4, char: 4, four: 4,
  paanch: 5, panch: 5, five: 5, chhe: 6, chah: 6, cheh: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8,
  nau: 9, nine: 9, das: 10, dus: 10, ten: 10,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
};
const SPECIAL: Record<string, number> = { aadha: 0.5, adha: 0.5, half: 0.5, dedh: 1.5, dhai: 2.5, dhaai: 2.5 };

/** Every number a quote expresses: digits ("2.5"), words ("chaar"), "saadhe teen" (3.5), "ek point paanch" (1.5), dhai, dedh, aadha. */
export function numbersIn(quote: string): number[] {
  const toks = quote.toLowerCase().normalize('NFC')
    .replace(/(\d)\s*[x×]\s*(\d)/g, '$1 by $2').replace(/(\d)\s*(cm|mm)\b/g, '$1 $2')
    .split(/[^\p{L}\p{M}\p{N}.]+/u).map((x) => x.replace(/\.+$/, '')).filter(Boolean);
  const out: number[] = [];
  const word = (t: string | undefined) => (t !== undefined && t in UNITS ? UNITS[t] : undefined);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    if (/^\d+(\.\d+)?$/.test(t)) { out.push(Number(t)); continue; }
    if (t in SPECIAL) { out.push(SPECIAL[t]!); continue; }
    if (t === 'saadhe' || t === 'sadhe') { const n = word(toks[i + 1]); if (n !== undefined) { out.push(n + 0.5); i++; } continue; }
    const n = word(t);
    if (n === undefined) continue;
    if (toks[i + 1] === 'point') {
      const d = word(toks[i + 2]);
      if (d !== undefined) { out.push(Number(`${n}.${d}`)); i += 2; continue; }
    }
    out.push(n);
  }
  return out;
}

const SIDE_WORDS: Record<string, RegExp> = {
  left: /\bleft\b|\blt\b|\bbaay[a-z]*|\bbay[ae]n\b|बाय|बाएं|बाईं/u,
  right: /\bright\b|\brt\b|\bdaay[a-z]*|\bday[ae]n\b|दाय|दाएं|दाईं/u,
  midline: /\bmidline\b|\bmid line\b|\bcentre\b|\bcenter\b|\bbeech\b/u,
  bilateral: /\bbilateral\b|\bboth\b|\bdono\b|दोनों/u,
};
const NATURE_WORDS: Record<string, RegExp> = {
  simple: /\bsimple\b|sadharan|साधारण/u,
  grievous: /\bgrievous\b|gambhir|गंभीर/u,
  dangerous_to_life: /\bdangerous\b/u,
  kept_under_observation: /\bobservation\b/u,
  opinion_reserved: /\breserved?\b/u,
};

/** Does the quote actually state this value? (Guards against a real quote attached to a different value.) */
export function quoteSupportsValue(field: string, value: unknown, quote: string): boolean {
  const q = quote.toLowerCase().normalize('NFC');
  if (field === 'side') {
    const side = String(value).toLowerCase();
    const want = SIDE_WORDS[side];
    if (!want || !want.test(q)) return false;
    // A quote that names two different sides is ambiguous ("left... nahi nahi, right"): re-ask, never guess.
    return Object.entries(SIDE_WORDS).every(([k, re]) => k === side || k === 'bilateral' || side === 'bilateral' || !re.test(q));
  }
  if (field === 'length_cm' || field === 'width_cm' || field === 'depth_cm') {
    if (/\b(inch|inches|inchi|ft|feet|foot)\b|इंच/.test(q)) return false;          // never convert these units
    const nums = numbersIn(q);
    const v = Number(value);
    const hasMm = /\d\s*mm\b|\bmm\b|millimet/.test(q);
    const hasCm = /\d\s*cm\b|\bcm\b|centimet/.test(q);
    const eq = (a: number) => Math.abs(a - v) < 1e-9;
    if (hasMm && !hasCm) return nums.some((n) => eq(n / 10));          // "5 mm" must arrive as 0.5
    return nums.some((n) => eq(n)) || (hasMm && nums.some((n) => eq(n / 10)));
  }
  if (field === 'nature') return NATURE_WORDS[String(value).toLowerCase()]?.test(q) ?? false;
  if (field === 'bns116_clause') return new RegExp(`(clause|khand|116)\\s*\\(?${value}\\)?\\b`).test(q);
  return true;
}

export const STATED_COUNT_OK = (count: number, quote: string): boolean =>
  /injur|chot|wound|घाव|चोट/.test(quote.toLowerCase()) && numbersIn(quote).includes(count);

export const NO_OTHER_OK = (quote: string): boolean =>
  /\b(aur|koi) (koi |aur )?(injury|injuries|chot)\b|\bno other (injur|wound)|और कोई/.test(quote.toLowerCase().normalize('NFC'));
