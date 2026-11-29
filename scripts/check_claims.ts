// Fails if user-facing copy makes a claim the research report says we must not make.
// Scans app/, server/, README.md and deck/ (if present). Docs that QUOTE banned phrases as "don't say" are not scanned.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const BANNED: [RegExp, string][] = [
  [/integrat\w* (with )?(medleapr|wispr)/i, 'say "MedLEaPR-ready output" / "Wispr Flow as the keyboard"'],
  [/court[- ]proof|tamper[- ]proof/i, 'say "hash-chained edits support a BSA s.63 Part A certificate; the doctor still signs"'],
  [/dpdp[- ]compliant|abdm[- ]compliant/i, 'say "built for DPDP"'],
  [/first digital mlc|we digiti[sz]e mlcs?/i, 'say "the first voice-first, completeness-gated front end we found"'],
  [/reduces? (doctors'? )?(legal )?liability/i, 'say "avoid being the doctor named in the order"'],
  [/doctors will pay/i, 'doctors are users; buyers are hospitals and states'],
  [/83,?960|17,?406|52 lakh/i, 'use NIC Jan 2026: 34 lakh+ reports, 60,000+ doctors, 16,000+ hospitals'],
  [/80(\.17)?% of 400/i, 'use the n=186 wording'],
  [/G\.S\.R\.? ?161\(E\)/i, 'CMVR Fifth Amendment is G.S.R. 164(E)'],
  [/\d+(\.\d+)?% (hinglish )?accura/i, 'no accuracy percentages'],
  [/form vi[^.]{0,40}co-?signed/i, 'Form VI is filed by victims/claimants and medical officers; only one signature line'],
  [/pm-?rahat[^.]{0,40}only (on )?national highways/i, 'PM-RAHAT covers any road'],
];
const roots = ['app', 'server', 'deck', 'README.md'].filter((p) => existsSync(p));
const files: string[] = [];
const walk = (p: string) => {
  if (statSync(p).isDirectory()) { for (const c of readdirSync(p)) if (c !== 'node_modules' && c !== 'dist') walk(join(p, c)); }
  else if (/\.(tsx?|jsx?|json|md|html|txt)$/.test(p)) files.push(p);
};
roots.forEach(walk);
const hits: string[] = [];
for (const f of files) {
  readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    for (const [re, fix] of BANNED) if (re.test(line)) hits.push(`${f}:${i + 1}: "${line.trim().slice(0, 80)}" → ${fix}`);
  });
}
if (hits.length) { console.error('check:claims FAILED\n - ' + hits.join('\n - ')); process.exit(1); }
console.log(`check:claims OK (${files.length} files scanned)`);
