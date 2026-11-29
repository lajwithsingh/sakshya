import type { AuditEvent, AuditEventType } from '../../src/engine/audit.ts';

export type HospitalRole = 'doctor' | 'asha' | 'forensic_reviewer' | 'administrator';
export type MlcCaseType = import('./workflows.ts').ClinicalWorkflow;

export interface RecordPrincipal {
  readonly userId: string;
  readonly role: HospitalRole;
  readonly active: boolean;
  readonly displayName: string;
  readonly profileImageUrl: string | null;
}

export interface PatientSummary {
  readonly registeredBy?: string;
  readonly registration?: Readonly<Record<string,string>>;
  readonly id: string;
  readonly patientNumber: string;
  readonly displayName: string;
  readonly profileImageUrl: string | null;
  readonly dateOfBirth: string | null;
  readonly sex: string;
  readonly alerts: readonly string[];
  /** Estimated or stated age and the date it was recorded (F37); null when only a date of birth is known. */
  readonly ageYears?: number | null;
  readonly ageRecordedOn?: string | null;
  readonly ageIsEstimate?: boolean;
}

export interface PatientDetails extends PatientSummary {
  readonly phone: string | null;
  readonly address: string | null;
  readonly identificationMarks: readonly string[];
  readonly background: {
    readonly pastIllness: string | null;
    readonly medications: string | null;
    readonly allergies: string | null;
  };
}

export interface CaseSummary {
  readonly officerId?: string;
  readonly officerName?: string;
  readonly id: string;
  readonly patientId: string;
  readonly mlcNumber: string;
  readonly caseType: MlcCaseType;
  readonly status: 'draft' | 'in_review' | 'finalised' | 'closed';
  readonly workflowVersion: string;
  readonly createdAt: string;
  readonly details: Readonly<Record<string, unknown>>;
  /** Visits of the case, oldest first; the last one is the current visit (F38). */
  readonly visits?: readonly CaseVisit[];
}

export type VisitPlace = 'hospital' | 'home' | 'village' | 'other';
export interface CaseVisit { readonly id: string; readonly arrivedAt: string; readonly place: VisitPlace }
export interface CaseVisitRecord { readonly visit: CaseVisit; readonly details: Readonly<Record<string, unknown>> }
export interface AddVisitInput {
  readonly voiceResolutions?:Readonly<Record<string,unknown>>;
  readonly dictatedQuotes?:Readonly<Record<string,string>>;
  readonly dictatedFields?:Readonly<Record<string,unknown>>;
  readonly arrivedAt: string;
  readonly place?: VisitPlace;
  readonly fields?: Readonly<Record<string, unknown>>;
}
export interface UpdateVisitInput {
  readonly arrivedAt: string;
  readonly place: VisitPlace;
  readonly occurredAt: string;
}

export interface PatientActivity {
  readonly caseId: string;
  readonly occurredAt: string;
  readonly type: AuditEventType;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly audit: AuditEvent;
}

export interface PatientRecord {
  readonly patient: PatientDetails;
  readonly cases: readonly CaseSummary[];
  readonly timeline: readonly PatientActivity[];
}

export interface CaseRecord {
  readonly case: CaseSummary;
  readonly timeline: readonly PatientActivity[];
}

export interface PatientCursor {
  readonly patientNumber: string;
  readonly id: string;
}

export interface PatientSearchPage {
  readonly items: readonly PatientSummary[];
  readonly nextCursor: string | null;
}

export interface CreatePatientInput {
  readonly displayName: string;
  readonly profileImageUrl: string | null;
  readonly dateOfBirth: string | null;
  readonly sex: 'female' | 'male' | 'intersex' | 'not_recorded';
  readonly ageYears?: number | null;
  readonly ageIsEstimate?: boolean;
  readonly phone: string | null;
  readonly address: string | null;
  readonly identificationMarks: readonly string[];
  readonly alerts: readonly string[];
  readonly registration: Readonly<Record<string,string>>;
  readonly background: {
    readonly pastIllness: string | null;
    readonly medications: string | null;
    readonly allergies: string | null;
  };
}

export interface AppendActivityInput {
  readonly occurredAt: string;
  readonly type: AuditEventType;
  readonly payload: Record<string, unknown>;
}

export interface CreateCaseInput {
  readonly voiceResolutions?:Readonly<Record<string,unknown>>;
  readonly dictatedQuotes?:Readonly<Record<string,string>>;
  readonly dictatedFields?:Readonly<Record<string,unknown>>;
  readonly pregnancyRef?: string;
  readonly arrivalEvidence?: string;
  readonly dateEvidence?: string;
  readonly newPatientName?: string;
  readonly caseType: MlcCaseType;
  readonly mlcNumber: string;
  readonly arrivedAt?: string;
  readonly visitPlace?: VisitPlace;
  readonly facility?: string;
  readonly workflowVersion: string;
  readonly initialFields?: Readonly<Record<string, unknown>>;
  /** Fields captured during Visit 1. When supplied, arrivedAt must also be present. */
  readonly initialVisitFields?: Readonly<Record<string, unknown>>;
}

export interface ConfirmCaseFieldInput {
  readonly source?: 'manual'|'voice_form';
  readonly voiceResolution?:{spoken:unknown;confirmed:unknown};
  readonly previous?: unknown;
  readonly fieldPath: string;
  readonly value: unknown;
  readonly evidenceQuote: string;
  readonly dateEvidence?: string;
  readonly occurredAt: string;
  /** When supplied, the field is read from and written to this exact visit. */
  readonly visitId?: string;
  readonly signal?: AbortSignal;
}

export type RegisterRow = Pick<CaseSummary,'id'|'patientId'|'caseType'|'mlcNumber'|'status'|'createdAt'> & {patientName:string; patientNumber:string; officerId:string; officer:string; designation:string};
export interface RecordRepository {
  listCaseload(principal:RecordPrincipal):Promise<PatientSummary[]>;
  listPatientPage(principal: RecordPrincipal, cursor: PatientCursor | null): Promise<PatientSearchPage>;
  listRegister(principal: RecordPrincipal, query: string, family?:'all'|'mlc'|'antenatal', after?:Pick<CaseSummary,'id'|'createdAt'>, officerId?:string): Promise<RegisterRow[]>;
  listReports(principal: RecordPrincipal, ownCasesOnly?:boolean): Promise<ReportEntry[]>;
  getReport(principal: RecordPrincipal, caseId: string): Promise<SavedReport | null>;
  finaliseReport(principal: RecordPrincipal, caseId: string, at: string, signal?: AbortSignal, expectedHead?:string): Promise<SavedReport>;
  searchPatients(principal: RecordPrincipal, query: string): Promise<readonly PatientSummary[]>;
  searchPatientPage(
    principal: RecordPrincipal,
    query: string,
    cursor: PatientCursor | null,
  ): Promise<PatientSearchPage>;
  createPatientIdempotent(
    principal: RecordPrincipal,
    input: CreatePatientInput,
    idempotencyKey: string,
  ): Promise<{ readonly patient: PatientSummary; readonly replayed: boolean }>;
  updatePatient(principal: RecordPrincipal, patientId: string, input: CreatePatientInput): Promise<PatientDetails | null>;
  getPatient(principal: RecordPrincipal, patientId: string): Promise<PatientRecord | null>;
  /** Loads the clinical information recorded during one visit without merging later visits into it. */
  getCaseVisit(principal: RecordPrincipal, caseId: string, visitId: string): Promise<CaseVisitRecord | null>;
  /** Starts a new visit of an open case; later field writes go to it (F38). */
  addVisitIdempotent(principal: RecordPrincipal, caseId: string, input: AddVisitInput, idempotencyKey: string): Promise<{ case: CaseSummary; replayed: boolean }>;
  /** Updates the visit header without changing another visit of the case. */
  updateVisit(principal: RecordPrincipal, caseId: string, visitId: string, input: UpdateVisitInput): Promise<CaseVisitRecord | null>;
  /** Hash-chained patient registration and edit events; null unless the caller is on the care team (F37). */
  listPatientAudit(principal: RecordPrincipal, patientId: string): Promise<readonly AuditEvent[] | null>;
  getCase(principal: RecordPrincipal, caseId: string): Promise<CaseRecord | null>;
  createCaseIdempotent(
    principal: RecordPrincipal,
    patientId: string,
    input: CreateCaseInput,
    idempotencyKey: string,
    signal?: AbortSignal,
  ): Promise<{ readonly case: CaseSummary; readonly replayed: boolean }>;
  confirmCaseFieldIdempotent(
    principal: RecordPrincipal,
    caseId: string,
    input: ConfirmCaseFieldInput,
    idempotencyKey: string,
  ): Promise<{ readonly case: CaseSummary; readonly activity: PatientActivity; readonly replayed: boolean }>;
  appendActivity(principal: RecordPrincipal, caseId: string, input: AppendActivityInput): Promise<PatientActivity>;
  appendActivityIdempotent(
    principal: RecordPrincipal,
    caseId: string,
    input: AppendActivityInput,
    idempotencyKey: string,
  ): Promise<{ readonly activity: PatientActivity; readonly replayed: boolean }>;
}

export interface ReportEntry {
  caseId: string;
  patientId: string;
  patientNumber: string;
  patientName: string;
  mlcNumber: string;
  caseType: MlcCaseType;
  finalisedAt: string;
}
export interface SavedReport extends ReportEntry { html: string }
