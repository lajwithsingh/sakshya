import { loadClinicalRules } from './workflows.ts';
import { evaluate, type CaseData } from '../../src/engine/rules.ts';
import { renderWorkflowReportHtml } from '../../src/engine/report.ts';
import type { CaseSummary, SavedReport, PatientSummary, ReportEntry } from './types.ts';

/** Report dates read like the rest of the record: "30 November 2026 at 7:30 am" in India time. */
function reportDate(value: unknown): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return String(value ?? '');
  const instant = /Z$|[+-]\d\d:\d\d$/.test(value) ? value : value + '+05:30';
  const date = new Date(instant);
  const day = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(date).toLowerCase();
  return day + ' at ' + time;
}

export function snapshotReport(item: CaseSummary, patient: Pick<PatientSummary,'id'|'patientNumber'|'displayName'>,
  at: string, auditHeadHash: string): SavedReport {
  const rules = loadClinicalRules(item.caseType);
  const data = item.details as CaseData;
  if (!evaluate(data, rules).canFinalise) throw new Error('INCOMPLETE_CASE');
  const exam = data['encounter'] as Record<string,unknown> | undefined;
  const clinician = (data['case'] as { examining_doctor?: { registration_number?: string; name?: string } } | undefined)?.examining_doctor;
  const maternal = data['maternal'] as { facility?: string; worker?: string } | undefined;
  const html = renderWorkflowReportHtml(data, rules, { mlcNumber: item.mlcNumber, patientName: patient.displayName,
    examinationDate: reportDate(exam?.['examined_at'] ?? exam?.['arrived_at']),
    doctorName: clinician?.name ?? item.officerName ?? maternal?.worker ?? clinician?.registration_number ?? 'Examining Medical Officer',
    ...(clinician?.registration_number ? { doctorRegistration: clinician.registration_number } : {}),
    recordHeading: String(exam?.['facility_name'] ?? maternal?.facility ?? 'Clinical Record'), auditHeadHash });
  return { caseId: item.id, patientId: patient.id, patientNumber: patient.patientNumber, patientName: patient.displayName,
    mlcNumber: item.mlcNumber, caseType: item.caseType, finalisedAt: at, html };
}

export function reportEntry({ html: _html, ...entry }: SavedReport): ReportEntry { return entry; }
