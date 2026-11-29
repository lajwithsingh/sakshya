// Deterministic formal English injury report template (F08, ADR-006, ADR-007).
// Pure: same confirmed CaseData + metadata always produces byte-identical HTML.
// Never uses free LLM prose; every clinical value comes directly from the confirmed table.

import jsonLogic from 'json-logic-js';
import { hospitalFields } from './hospitalFields.ts';
import { getPath, isFilled, type CaseData, type RuleFile, type Wound } from './rules.ts';
import { canonicalize } from './canonicalize.ts';

export interface ReportMetadata {
  readonly mlcNumber: string;
  readonly patientName: string;
  readonly examinationDate: string;
  readonly doctorName: string;
  readonly auditHeadHash: string;
  readonly auditAlgorithm?: string;
  readonly recordHeading?: string;
  readonly doctorRegistration?: string;
}

export interface ReportSection {
  readonly id: string;
  readonly label: string;
  readonly text: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatPatientSide(side: string | null): string {
  if (side === 'left') return "PATIENT'S LEFT";
  if (side === 'right') return "PATIENT'S RIGHT";
  if (side === 'midline') return 'MIDLINE';
  if (side === 'bilateral') return 'BILATERAL';
  return 'Not stated';
}

function formatEnum(value: string | null | undefined): string {
  return value ? value.replace(/_/g, ' ') : 'Not stated';
}

function formatDimensions(w: Wound): string {
  const parts: string[] = [];
  if (w.length_cm !== null && w.width_cm !== null) {
    parts.push(`${w.length_cm} cm x ${w.width_cm} cm`);
  } else if (w.length_cm !== null) {
    parts.push(`${w.length_cm} cm length`);
  }
  if (w.depth_cm !== null) {
    parts.push(`${w.depth_cm} cm deep`);
  } else if (w.depth_desc !== null) {
    parts.push(formatEnum(w.depth_desc));
  }
  return parts.length > 0 ? parts.join(', ') : 'Dimensions not stated';
}

function formatInjuryLine(w: Wound, index: number): string {
  const n = w.n ?? index + 1;
  const sideText = formatPatientSide(w.side);
  const regionText = formatEnum(w.region);
  const site = w.site_detail ? `${sideText} ${regionText} (${w.site_detail})` : `${sideText} ${regionText}`;
  const typeText = formatEnum(w.type);
  const dims = formatDimensions(w);
  const age = w.age_desc ? `; duration/colour: ${w.age_desc}` : '';
  return `Injury ${n}: ${typeText} over ${site}, measuring ${dims}${age}.`;
}

function formatOpinionLine(w: Wound, index: number): string {
  const n = w.n ?? index + 1;
  const nature = formatEnum(w.nature);
  const weapon = formatEnum(w.weapon);
  const clause =
    w.nature === 'grievous' && w.bns116_clause
      ? ` (BNS s.116 clause (${w.bns116_clause}))`
      : '';
  return `Injury ${n}: ${nature}${clause}; caused by ${weapon} object/agent.`;
}

function formatAllegedHistory(caseData: CaseData): string {
  const h = caseData.alleged_history;
  if (!h || !h.text_original) {
    return 'No alleged history recorded from an informant.';
  }
  const informant = [h.informant_name ?? 'Unknown informant', h.informant_relation ?? 'relation not stated']
    .join(', ');
  const translation = h.text_en ? ` Machine English translation (unverified): "${h.text_en}".` : '';
  return `Alleged history (as given by ${informant}, language ${h.language ?? 'unknown'}): "${h.text_original}".${translation}`;
}

export function buildReportSections(caseData: CaseData, meta: ReportMetadata): readonly ReportSection[] {
  const injuriesText =
    caseData.wounds.length > 0
      ? caseData.wounds.map((w, i) => formatInjuryLine(w, i)).join('\n')
      : 'No external injuries recorded.';

  const opinionText =
    caseData.wounds.length > 0
      ? caseData.wounds.map((w, i) => formatOpinionLine(w, i)).join('\n')
      : 'No injury opinion recorded.';

  const auditAlgo = meta.auditAlgorithm ?? 'SHA-256 over RFC 8785 canonical JSON';
  const headHash = meta.auditHeadHash || 'not-yet-hashed';

  return [
    {
      id: 'patient-details',
      label: 'Patient and case details',
      text: `MLC Number: ${meta.mlcNumber}\nPatient Name: ${meta.patientName}`,
    },
    {
      id: 'examination',
      label: 'Examination',
      text: `Date and time of examination: ${meta.examinationDate}\nStated injury count: ${caseData.stated_injury_count ?? 'Not stated'}`,
    },
    {
      id: 'injuries',
      label: 'Injuries',
      text: injuriesText,
    },
    {
      id: 'alleged-history',
      label: 'Alleged history',
      text: formatAllegedHistory(caseData),
    },
    {
      id: 'opinion',
      label: 'Opinion',
      text: opinionText,
    },
    {
      id: 'doctor',
      label: 'Examining doctor',
      text: `Examined by: ${meta.doctorName} (doctor still signs physical/official record)`,
    },
    {
      id: 'audit',
      label: 'Audit log hash',
      text: `Algorithm: ${auditAlgo}\nHead hash: ${headHash}`,
    },
  ];
}

export function renderReportHtml(caseData: CaseData, meta: ReportMetadata): string {
  const sections = buildReportSections(caseData, meta);
  const sectionHtml = sections
    .map(
      (section) =>
        `<section data-section="${escapeHtml(section.id)}"><h2>${escapeHtml(section.label)}</h2><pre>${escapeHtml(section.text)}</pre></section>`,
    )
    .join('');

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>MLC Injury Report ${escapeHtml(meta.mlcNumber)}</title><style>@page{size:A4;margin:16mm;}body{font-family:"Noto Sans","Noto Sans Devanagari",sans-serif;color:#111;line-height:1.5;}h1{font-size:18pt;margin:0 0 8mm;}h2{font-size:11pt;text-transform:uppercase;margin:5mm 0 2mm;border-bottom:1px solid #ccc;}pre{font-family:inherit;white-space:pre-wrap;margin:0;}</style></head><body><h1>Medico-Legal Injury Report (Training copy)</h1>${sectionHtml}</body></html>`;
}

function removeProhibitedKeys(value: unknown, prohibited: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) return value.map((item) => removeProhibitedKeys(item, prohibited));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !prohibited.has(key))
    .map(([key, item]) => [key, removeProhibitedKeys(item, prohibited)]));
}

function formatWorkflowValue(value: unknown, prohibited: ReadonlySet<string>): string {
  const safe = removeProhibitedKeys(value, prohibited);
  if (Array.isArray(safe)) return safe.map((item,i) => {
    if(!item || typeof item!=='object')return String(item);
    return (i+1)+'. '+Object.entries(item).filter(([key,v])=>v!=null && key!=='evidence' && key!=='n').map(([k,v])=>k.replaceAll('_',' ')+' '+String(v)).join(', ');
  }).join('\n');
  if (typeof safe === 'string') return safe;
  if (typeof safe === 'number' || typeof safe === 'boolean') return String(safe);
  return canonicalize(safe);
}

/** Fixed workflow report: only paths declared by the deterministic rule file can appear. */
export function renderWorkflowReportHtml(caseData: CaseData, ruleFile: RuleFile, meta: ReportMetadata): string {
  const prohibited = new Set(ruleFile.prohibited_fields ?? []);
  const seen = new Set<string>();
  const rows: { readonly label: string; readonly value: string }[] = [];
  for (const rule of ruleFile.rules) {
    if (rule.when && !jsonLogic.apply(rule.when as never,caseData)) continue;
    for (const path of rule.require ?? []) {
      if (seen.has(path) || prohibited.has(path) || [...prohibited].some((field) => path.endsWith(`.${field}`))) continue;
      seen.add(path);
      const value = getPath(caseData, path);
      if (!isFilled(value)) continue;
      rows.push({ label: rule.title, value: formatWorkflowValue(value, prohibited) });
    }
  }
  const auditAlgo = meta.auditAlgorithm ?? 'SHA-256 over RFC 8785 canonical JSON';
  const maternal = ruleFile.form_id === 'antenatal';
  for (const field of hospitalFields(ruleFile.form_id)) {
    const value = getPath(caseData, field.path);
    if (!seen.has(field.path) && !prohibited.has(field.path) && typeof value === 'string' && value.trim()) {
      rows.push({ label: field.label, value });
    }
  }
  const title = maternal ? 'Antenatal Visit Record' : 'Medico-Legal Clinical Record';
  const facility = getPath(caseData, 'encounter.facility_name') ?? getPath(caseData, 'maternal.facility');
  const recordHeading = meta.recordHeading ?? (typeof facility === 'string' ? facility : 'Clinical Record');
  const registration = meta.doctorRegistration ?? getPath(caseData, 'case.examining_doctor.registration_number');
  const recordRows = rows.length > 0 ? rows : [{ label: 'Workflow fields', value: 'No confirmed workflow fields recorded.' }];
  const tableRows = recordRows.map((row) => `<tr data-plain="${escapeHtml(`${row.label}: ${row.value}`)}"><th scope="row">${escapeHtml(row.label)}</th><td>${escapeHtml(row.value)}</td></tr>`).join('');
  const styles = '@page{size:A4;margin:12mm 14mm 15mm}*{box-sizing:border-box}body{margin:0;color:#17201c;font:9.5pt/1.35 Arial,"Noto Sans",sans-serif}body[data-report="a4"]{max-width:182mm;margin:0 auto}.report-masthead{display:flex;justify-content:space-between;gap:8mm;padding-bottom:4mm;border-bottom:2px solid #173f34}.hospital-name{margin:0;font-size:17pt;line-height:1.1}.hospital-address,.copy-label,.record-title{margin:1mm 0 0}.record-title{font-size:11pt;font-weight:700;text-transform:uppercase;text-align:right}.copy-label{text-align:right;color:#47564f}.report-identifiers,.report-table,.audit-table{width:100%;border-collapse:collapse;margin-top:4mm;table-layout:fixed}.report-identifiers th,.report-identifiers td,.report-table th,.report-table td,.audit-table th,.audit-table td{border:1px solid #9ca9a3;padding:2.2mm 2.5mm;vertical-align:top;text-align:left;overflow-wrap:anywhere}.report-identifiers th,.report-table th,.audit-table th{width:31%;background:#f0f3f1;font-weight:700}.report-section{margin-top:4mm;break-inside:avoid-page}.report-section h2{margin:0 0 2mm;font-size:10pt;text-transform:uppercase;letter-spacing:.03em}.report-table td{white-space:pre-line}.report-table tr,.audit-table tr{break-inside:avoid}.scope-note{margin:0;padding:2.5mm;border:1px solid #c3cbc7;background:#f8f9f8}.signature-block{display:grid;grid-template-columns:1fr 1fr;gap:10mm;margin-top:10mm;break-inside:avoid}.signature-cell{min-height:18mm;padding-top:10mm;border-top:1px solid #17201c}.signature-cell strong,.signature-cell span{display:block}.audit-hash{font:7.5pt/1.25 ui-monospace,monospace}@media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}.report-section,.report-table tr,.audit-table tr,.signature-block{break-inside:avoid-page}}';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} ${escapeHtml(meta.mlcNumber)}</title><style>${styles}</style></head><body data-report="a4"><header class="report-masthead"><div><h1 class="hospital-name">${escapeHtml(recordHeading)}</h1></div><div><p class="record-title">${title}</p><p class="copy-label">Record copy</p></div></header><table class="report-identifiers" aria-label="Record identifiers"><tbody><tr><th scope="row">${maternal ? 'Visit reference' : 'MLC number'}</th><td>${escapeHtml(meta.mlcNumber)}</td><th scope="row">Patient</th><td>${escapeHtml(meta.patientName)}</td></tr><tr><th scope="row">Record date</th><td>${escapeHtml(meta.examinationDate || 'Not stated')}</td><th scope="row">Medical officer</th><td>${escapeHtml(meta.doctorName)}</td></tr></tbody></table><section class="report-section" data-section="workflow"><h2>${escapeHtml(ruleFile.title)}</h2><table class="report-table"><tbody>${tableRows}</tbody></table></section>${maternal ? '' : '<section class="report-section" data-section="scope"><h2>Record scope</h2><p class="scope-note">Attributed account, clinical observations, documented decisions and care. No legal finding is made.</p></section>'}<section class="report-section" data-section="audit"><h2>Audit reference</h2><table class="audit-table"><tbody><tr><th scope="row">Algorithm</th><td>${escapeHtml(auditAlgo)}</td></tr><tr><th scope="row">Head hash</th><td class="audit-hash">${escapeHtml(meta.auditHeadHash || 'not-yet-hashed')}</td></tr></tbody></table></section><footer class="signature-block"><div class="signature-cell"><strong>${escapeHtml(meta.doctorName)}</strong><span>${registration && typeof registration === 'string' ? escapeHtml(registration) : 'Registration number: __________________'}</span><span>Medical officer signature</span></div><div class="signature-cell"><strong>Date and time</strong><span>${escapeHtml(meta.examinationDate || '__________________')}</span><span>Authorised seal or signature</span></div></footer></body></html>`;
}
