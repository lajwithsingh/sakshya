import { formRoutes } from './forms.ts';
import { patientRoutes } from './patients.ts';
import { adminRoutes } from './admin.ts';
import { Hono } from 'hono';

import {
  AuthenticationError,
  AuthorizationError,
  type RequestAuthenticator,
} from '../../auth/access.ts';
import { AccessDeniedError, DuplicateRecordError, IdempotencyConflictError } from '../../records/errors.ts';
import { decodePatientCursor } from '../../records/cursor.ts';
import type { PatientSummary, RecordPrincipal, RecordRepository } from '../../records/types.ts';
import type { OfficerDirectory } from '../../admin/officers.ts';
import type { AuditEventType } from '../../../src/engine/audit.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,128}$/;
const SEARCH_QUERY = /^[\p{L}\p{N} .'-]+$/u;
const writableTypes = new Set<AuditEventType>([
  'narration_received', 'structured', 'value_dropped', 'field_changed',
  'gap_answered', 'history_received', 'history_attached',
]);
const caseTypes = new Set(['assault', 'road_traffic', 'poisoning', 'burns', 'sexual_violence']);

interface V1ApiOptions {
  readonly repository: RecordRepository | null;
  readonly authenticate: RequestAuthenticator;
  readonly now: () => string;
  readonly rateLimit: number;
  readonly officerDirectory: OfficerDirectory;
  readonly ashaDirectory?: OfficerDirectory;
  readonly adminDirectory?: OfficerDirectory;
}

interface RateBucket {
  count: number;
  minute: number;
}

function statusForError(error: unknown): 401 | 403 | 404 | 409 | 500 {
  if (error instanceof AuthenticationError) return 401;
  if (error instanceof AuthorizationError) return 403;
  if (error instanceof AccessDeniedError) return 404;
  if (error instanceof IdempotencyConflictError || error instanceof DuplicateRecordError) return 409;
  return 500;
}

function errorMessage(status: number): string {
  if (status === 401) return 'Authentication required';
  if (status === 403) return 'Access denied';
  if (status === 404) return 'Record not found';
  if (status === 409) return 'Idempotency conflict';
  return 'Record service unavailable';
}

function minimalPatient(patient: { readonly id: string; readonly patientNumber: string; readonly displayName: string; readonly profileImageUrl?:string|null }) {
  return { id: patient.id, patientNumber: patient.patientNumber, displayName: patient.displayName, profileImageUrl:patient.profileImageUrl??null };
}

/** Shared-register search result: name, age, sex and hospital number only (F37). */
function searchResult(patient: PatientSummary) {
  return { ...minimalPatient(patient), sex: patient.sex, dateOfBirth: patient.dateOfBirth, ageYears: patient.ageYears ?? null, ageIsEstimate: patient.ageIsEstimate ?? false };
}

function validPayload(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  try {
    return JSON.stringify(value).length <= 20_000;
  } catch {
    return false;
  }
}

export function createV1Api(options: V1ApiOptions): Hono {
  const api = new Hono();
  const rateBuckets = new Map<string, RateBucket>();
  api.route('/', patientRoutes(options.repository, options.authenticate));
  api.route('/', adminRoutes(options.officerDirectory, options.authenticate));
  if (options.ashaDirectory) api.route('/', adminRoutes(options.ashaDirectory, options.authenticate, '/admin/asha-workers'));
  if (options.adminDirectory) api.route('/', adminRoutes(options.adminDirectory, options.authenticate, '/admin/admins'));

  async function principalFor(authorization: string | undefined): Promise<RecordPrincipal> {
    return options.authenticate(authorization);
  }

  function rateLimited(principal: RecordPrincipal): boolean {
    const minute = Math.floor(Date.parse(options.now()) / 60_000);
    const current = rateBuckets.get(principal.userId);
    if (!current || current.minute !== minute) {
      rateBuckets.set(principal.userId, { minute, count: 1 });
      return false;
    }
    current.count += 1;
    return current.count > options.rateLimit;
  }

  api.get('/caseload', async context => {
    context.header('Cache-Control','no-store');
    try {
      const principal=await principalFor(context.req.header('authorization'));
      if(!principal.active || !['doctor','asha'].includes(principal.role))return context.json({error:'Access denied'},403);
      if(rateLimited(principal))return context.json({error:'Rate limit exceeded'},429);
      if(!options.repository)return context.json({error:'Record service unavailable'},503);
      const patients=await options.repository.listCaseload(principal);
      return context.json({data:patients.map(p=>({...minimalPatient(p),dateOfBirth:p.dateOfBirth,sex:p.sex}))});
    } catch(error) {
      const status=statusForError(error);
      return context.json({error:errorMessage(status)},status);
    }
  });

  api.get('/patient-directory', async (context) => {
    try {
      const principal = await principalFor(context.req.header('authorization'));
      if (rateLimited(principal)) return context.json({ error: 'Rate limit exceeded' }, 429);
      if (!options.repository) return context.json({ error: 'Record service unavailable' }, 503);
      const rawCursor = context.req.query('cursor');
      const cursor = rawCursor ? decodePatientCursor(rawCursor) : null;
      if (rawCursor && cursor === null) return context.json({ error: 'Invalid cursor' }, 422);
      const page = await options.repository.listPatientPage(principal, cursor);
      return context.json({ data: page.items.map(minimalPatient), nextCursor: page.nextCursor }, 200);
    } catch (error) {
      const status = statusForError(error);
      return context.json({ error: errorMessage(status) }, status);
    }
  });

  api.get('/patients', async (context) => {
    try {
      const principal = await principalFor(context.req.header('authorization'));
      if (rateLimited(principal)) return context.json({ error: 'Rate limit exceeded' }, 429);
      if (!options.repository) return context.json({ error: 'Record service unavailable' }, 503);
      const query = context.req.query('q')?.trim() ?? '';
      if (query.length < 3 || query.length > 80 || !SEARCH_QUERY.test(query)) {
        return context.json({ error: 'Search requires a specific name or identifier fragment' }, 422);
      }
      const rawCursor = context.req.query('cursor');
      const cursor = rawCursor ? decodePatientCursor(rawCursor) : null;
      if (rawCursor && cursor === null) return context.json({ error: 'Invalid cursor' }, 422);
      const page = await options.repository.searchPatientPage(principal, query, cursor);
      return context.json({ data: page.items.map(searchResult), nextCursor: page.nextCursor }, 200);
    } catch (error) {
      const status = statusForError(error);
      return context.json({ error: errorMessage(status) }, status);
    }
  });

  api.get('/reports', async context => {
    try {
      const principal = await principalFor(context.req.header('authorization'));
      if (!options.repository) return context.json({ error: 'Record service unavailable' }, 503);
      context.header('Cache-Control','no-store');
      const patient = context.req.query('patient');
      const reports = await options.repository.listReports(principal);
      return context.json({ data: patient ? reports.filter(r => r.patientNumber === patient) : reports });
    } catch (error) { const status = statusForError(error); return context.json({ error: errorMessage(status) }, status); }
  });
  api.get('/reports/:caseId', async context => {
    try {
      const principal = await principalFor(context.req.header('authorization'));
      if (!options.repository) return context.json({ error: 'Record service unavailable' }, 503);
      const id = context.req.param('caseId');
      const report = UUID.test(id) ? await options.repository.getReport(principal,id) : null;
      context.header('Cache-Control','no-store');
      return report ? context.json({ data: report }) : context.json({ error: 'Report not found' },404);
    } catch (error) { const status = statusForError(error); return context.json({ error: errorMessage(status) }, status); }
  });

  api.get('/patients/:patientId', async (context) => {
    try {
      const principal = await principalFor(context.req.header('authorization'));
      if (rateLimited(principal)) return context.json({ error: 'Rate limit exceeded' }, 429);
      if (!options.repository) return context.json({ error: 'Record service unavailable' }, 503);
      const patientId = context.req.param('patientId');
      if (!UUID.test(patientId)) return context.json({ error: 'Record not found' }, 404);
      const record = await options.repository.getPatient(principal, patientId);
      if (!record) return context.json({ error: 'Record not found' }, 404);
      return context.json({ data: record }, 200);
    } catch (error) {
      const status = statusForError(error);
      return context.json({ error: errorMessage(status) }, status);
    }
  });

  api.post('/patients/:patientId/cases', async (context) => {
    try {
      const principal = await principalFor(context.req.header('authorization'));
      if (rateLimited(principal)) return context.json({ error: 'Rate limit exceeded' }, 429);
      if (!options.repository) return context.json({ error: 'Record service unavailable' }, 503);
      if (principal.role !== 'doctor' && principal.role !== 'administrator') {
        return context.json({ error: 'Access denied' }, 403);
      }
      const patientId = context.req.param('patientId');
      if (!UUID.test(patientId)) return context.json({ error: 'Record not found' }, 404);
      const idempotencyKey = context.req.header('idempotency-key') ?? '';
      if (!IDEMPOTENCY_KEY.test(idempotencyKey)) {
        return context.json({ error: 'A valid Idempotency-Key is required' }, 422);
      }
      let body: unknown;
      try {
        body = await context.req.json();
      } catch {
        return context.json({ error: 'Invalid JSON body' }, 422);
      }
      const record = body !== null && typeof body === 'object' && !Array.isArray(body)
        ? body as Record<string, unknown>
        : {};
      const caseType = record['caseType'];
      const mlcNumber = record['mlcNumber'];
      const arrivedAt = record['arrivedAt'];
      const facility = record['facility'];
      if (
        record['confirmed'] !== true
        || typeof caseType !== 'string'
        || !caseTypes.has(caseType)
        || typeof mlcNumber !== 'string'
        || mlcNumber.trim().length < 3
        || mlcNumber.trim().length > 80
        || typeof arrivedAt !== 'string'
        || !Number.isFinite(Date.parse(arrivedAt))
        || typeof facility !== 'string'
        || facility.trim().length < 2
        || facility.trim().length > 200
      ) {
        return context.json({ error: 'Confirmed case type, MLC number, arrival time and facility are required' }, 422);
      }
      const result = await options.repository.createCaseIdempotent(principal, patientId, {
        caseType: caseType as 'assault' | 'road_traffic' | 'poisoning' | 'burns' | 'sexual_violence',
        mlcNumber: mlcNumber.trim(),
        arrivedAt: new Date(arrivedAt).toISOString(),
        facility: facility.trim(),
        workflowVersion: '1.0.0',
      }, idempotencyKey);
      const location = `/api/v1/cases/${result.case.id}`;
      context.header('location', location);
      if (result.replayed) {
        context.header('idempotency-replayed', 'true');
        return context.json({ data: result.case }, 200);
      }
      return context.json({ data: result.case }, 201);
    } catch (error) {
      const status = statusForError(error);
      return context.json({ error: errorMessage(status) }, status);
    }
  });

  api.get('/cases/:caseId', async (context) => {
    try {
      const principal = await principalFor(context.req.header('authorization'));
      if (rateLimited(principal)) return context.json({ error: 'Rate limit exceeded' }, 429);
      if (!options.repository) return context.json({ error: 'Record service unavailable' }, 503);
      const caseId = context.req.param('caseId');
      if (!UUID.test(caseId)) return context.json({ error: 'Record not found' }, 404);
      const record = await options.repository.getCase(principal, caseId);
      if (!record) return context.json({ error: 'Record not found' }, 404);
      return context.json({ data: record }, 200);
    } catch (error) {
      const status = statusForError(error);
      return context.json({ error: errorMessage(status) }, status);
    }
  });

  api.post('/cases/:caseId/activity', async (context) => {
    try {
      const principal = await principalFor(context.req.header('authorization'));
      if (rateLimited(principal)) return context.json({ error: 'Rate limit exceeded' }, 429);
      if (!options.repository) return context.json({ error: 'Record service unavailable' }, 503);
      if (principal.role !== 'doctor' && principal.role !== 'administrator') {
        return context.json({ error: 'Access denied' }, 403);
      }
      const caseId = context.req.param('caseId');
      if (!UUID.test(caseId)) return context.json({ error: 'Record not found' }, 404);
      const idempotencyKey = context.req.header('idempotency-key') ?? '';
      if (!IDEMPOTENCY_KEY.test(idempotencyKey)) {
        return context.json({ error: 'A valid Idempotency-Key is required' }, 422);
      }
      let body: unknown;
      try {
        body = await context.req.json();
      } catch {
        return context.json({ error: 'Invalid JSON body' }, 422);
      }
      const record = body !== null && typeof body === 'object' && !Array.isArray(body)
        ? body as Record<string, unknown>
        : {};
      const type = record['type'];
      const payload = record['payload'];
      if (record['confirmed'] !== true || typeof type !== 'string' || !writableTypes.has(type as AuditEventType) || !validPayload(payload)) {
        return context.json({ error: 'Only confirmed, supported case activity is accepted' }, 422);
      }
      const suppliedTime = record['occurredAt'];
      const occurredAt = typeof suppliedTime === 'string' && Number.isFinite(Date.parse(suppliedTime))
        ? new Date(suppliedTime).toISOString()
        : options.now();
      const result = await options.repository.appendActivityIdempotent(
        principal,
        caseId,
        { occurredAt, type: type as AuditEventType, payload },
        idempotencyKey,
      );
      const location = `/api/v1/cases/${caseId}/activity/${result.activity.audit.seq}`;
      if (result.replayed) {
        context.header('idempotency-replayed', 'true');
        context.header('location', location);
        return context.json({ data: result.activity }, 200);
      }
      context.header('location', location);
      return context.json({ data: result.activity }, 201);
    } catch (error) {
      const status = statusForError(error);
      return context.json({ error: errorMessage(status) }, status);
    }
  });

  api.route('/forms',formRoutes(options.repository, options.authenticate, options.now, rateLimited));
  return api;
}
