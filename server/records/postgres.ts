import type { Pool, PoolClient } from 'pg';

import { createEvent, type AuditEvent } from '../../src/engine/audit.ts';
import { canonicalize } from '../../src/engine/canonicalize.ts';
import { getPath } from '../../src/engine/rules.ts';
import { encodePatientCursor } from './cursor.ts';
import { snapshotReport } from './reportArchive.ts';
import {
  activityFromRow,
  appendCaseAudit,
  appendPatientAudit,
  caseSummary,
  currentVisitId,
  listVisits,
  loadCaseRow,
  readDetails,
  staffIdFor,
  writeField,
} from './caseStore.ts';
import { caseKindToDb } from './sections.ts';
import { AccessDeniedError, DuplicateRecordError, IdempotencyConflictError } from './errors.ts';
import type {
  AppendActivityInput,
  CaseSummary,
  ConfirmCaseFieldInput,
  CreatePatientInput,
  CreateCaseInput,
  PatientActivity,
  PatientDetails,
  PatientRecord,
  PatientSummary,
  RecordPrincipal,
  RecordRepository,
  ReportEntry,
  SavedReport,
} from './types.ts';

export async function withPrincipal<T>(
  pool: Pool,
  principal: RecordPrincipal,
  run: (client: PoolClient) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.user_id',$1,true)", [principal.userId]);
    const result = await run(client);
    if (signal?.aborted) throw signal.reason ?? new Error('Cancelled');
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const patientColumns = `p.id,p.patient_number,i.display_name,i.profile_image_url,i.date_of_birth,i.sex,p.alerts,
  i.registration,i.age_years,i.age_recorded_on::text AS age_recorded_on,i.age_is_estimate,
  i.phone,i.address,i.identification_marks`;

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

async function requestHash(value: Readonly<Record<string, unknown>>): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalize(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Buffer.from(digest).toString('hex');
}

function patientFromRow(row: Record<string, unknown>): PatientSummary {
  return {
    id: row['id'] as string,
    patientNumber: row['patient_number'] as string,
    displayName: row['display_name'] as string,
    profileImageUrl: row['profile_image_url'] as string | null,
    dateOfBirth: row['date_of_birth'] ? iso(row['date_of_birth'] as Date).slice(0, 10) : null,
    sex: row['sex'] as string,
    alerts: row['alerts'] as string[],
    registration: (row['registration'] as Record<string, string> | undefined) ?? {},
    ageYears: (row['age_years'] as number | null | undefined) ?? null,
    ageRecordedOn: (row['age_recorded_on'] as string | null | undefined) ?? null,
    ageIsEstimate: row['age_is_estimate'] === true,
  };
}

function patientDetailsFromRow(row: Record<string, unknown>, background?: Record<string, unknown>): PatientDetails {
  return {
    ...patientFromRow(row),
    phone: (row['phone'] as string | null | undefined) ?? null,
    address: (row['address'] as string | null | undefined) ?? null,
    identificationMarks: (row['identification_marks'] as string[] | null | undefined) ?? [],
    background: {
      pastIllness: (background?.['past_illness'] as string | null | undefined) ?? null,
      medications: (background?.['medications'] as string | null | undefined) ?? null,
      allergies: (background?.['allergies'] as string | null | undefined) ?? null,
    },
  };
}

export function createPostgresRecordRepository(pool: Pool): RecordRepository {
  async function loadCase(client: PoolClient, caseId: string, lock = false) {
    const row = await loadCaseRow(client, caseId, lock);
    return row ? { row, summary: caseSummary(row, await readDetails(client, row), await listVisits(client, caseId)) } : null;
  }
  async function timeline(client: PoolClient, caseIds: readonly string[]) {
    if (!caseIds.length) return [];
    const result = await client.query(`SELECT case_id,sequence_no,actor_type,event_type,payload,previous_hash,event_hash,occurred_at
      FROM case_audit_events WHERE case_id=ANY($1::uuid[]) ORDER BY occurred_at,sequence_no`, [caseIds]);
    return result.rows.map(activityFromRow);
  }
  async function idempotent(client: PoolClient, principal: RecordPrincipal, key: string, hash: string) {
    const prior = await client.query(`SELECT request_hash,response_body FROM api_idempotency
      WHERE user_id=$1 AND idempotency_key=$2 FOR UPDATE`, [principal.userId, key]);
    if (prior.rowCount === 0) return null;
    if (prior.rows[0]!.request_hash !== hash) throw new IdempotencyConflictError();
    return prior.rows[0]!.response_body as unknown;
  }
  async function remember(client: PoolClient, principal: RecordPrincipal, key: string, hash: string, body: unknown) {
    await client.query(`INSERT INTO api_idempotency(user_id,idempotency_key,request_hash,response_body)
      VALUES($1,$2,$3,$4::jsonb)`, [principal.userId, key, hash, JSON.stringify(body)]);
  }
  return {
    async listCaseload(principal) {
      if (!principal.active || !['doctor','asha'].includes(principal.role)) return [];
      return withPrincipal(pool, principal, async client => {
        const result = await client.query(`SELECT ${patientColumns} FROM patients p JOIN patient_identity i ON i.patient_id=p.id
          WHERE EXISTS (SELECT 1 FROM care_team ct JOIN staff s ON s.id=ct.staff_id
            WHERE ct.patient_id=p.id AND s.user_id=$1 AND s.removed_at IS NULL)
            AND ($2::text <> 'asha' OR i.sex IS DISTINCT FROM 'male')
          ORDER BY p.patient_number,p.id`, [principal.userId, principal.role]);
        return result.rows.map(patientFromRow);
      });
    },
    async listPatientPage(principal, cursor) {
      return withPrincipal(pool, principal, async client => {
        const result = await client.query(`SELECT ${patientColumns} FROM patients p JOIN patient_identity i ON i.patient_id=p.id
          WHERE ($1::text IS NULL OR (p.patient_number,p.id)>($1::text,$2::uuid))
            AND ($3::text <> 'asha' OR i.sex IS DISTINCT FROM 'male')
          ORDER BY p.patient_number,p.id LIMIT 11`, [cursor?.patientNumber ?? null, cursor?.id ?? null, principal.role]);
        const rows = result.rows.map(patientFromRow);
        const items = rows.slice(0, 10);
        const last = items.at(-1);
        return { items, nextCursor: rows.length > 10 && last
          ? encodePatientCursor({ patientNumber: last.patientNumber, id: last.id }) : null };
      });
    },
    async listRegister(principal, query, family = 'all', after, officerId) {
      return withPrincipal(pool, principal, async client => {
        const result = await client.query(`SELECT c.id,c.patient_id AS "patientId",
          CASE c.kind WHEN 'pregnancy' THEN 'antenatal' ELSE c.kind END AS "caseType",
          c.reference AS "mlcNumber",CASE c.status WHEN 'open' THEN 'draft' WHEN 'final' THEN 'finalised'
            WHEN 'closed' THEN 'closed' ELSE 'in_review' END AS status,
          c.created_at AS "createdAt",i.display_name AS "patientName",p.patient_number AS "patientNumber",
          s.user_id AS "officerId",u.display_name AS officer,s.designation
          FROM cases c JOIN patients p ON p.id=c.patient_id JOIN patient_identity i ON i.patient_id=c.patient_id
          JOIN staff s ON s.id=c.responsible_staff_id JOIN users u ON u.id=s.user_id
          WHERE (strpos(lower(i.display_name),lower($1))>0 OR strpos(lower(c.reference),lower($1))>0)
            AND ($2='all' OR (c.kind='pregnancy')=($2='antenatal'))
            AND ($3::timestamptz IS NULL OR c.created_at<$3 OR (c.created_at=$3 AND c.id>$4::uuid))
            AND ($5::uuid IS NULL OR s.user_id=$5)
          ORDER BY c.created_at DESC,c.id LIMIT 100`, [query, family, after?.createdAt ?? null, after?.id ?? null, officerId ?? null]);
        return result.rows.map(row => ({ ...row, createdAt: iso(row.createdAt) }));
      });
    },
    async listReports(principal, ownCasesOnly = false) {
      return withPrincipal(pool, principal, async client => {
        const result = await client.query(`SELECT DISTINCT ON(r.case_id) r.snapshot AS entry,r.signed_at
          FROM report_versions r JOIN cases c ON c.id=r.case_id JOIN staff s ON s.id=c.responsible_staff_id
          WHERE r.kind='final' AND (NOT $1::boolean OR (s.user_id=$2 AND (c.kind='pregnancy')=$3))
          ORDER BY r.case_id,r.version DESC`, [ownCasesOnly, principal.userId, principal.role === 'asha']);
        return result.rows.sort((left, right) => +right.signed_at - +left.signed_at).map(row => row.entry as ReportEntry);
      });
    },
    async getReport(principal, caseId) {
      return withPrincipal(pool, principal, async client => {
        const row = (await client.query("SELECT snapshot,rendered_html FROM report_versions WHERE case_id=$1 AND kind='final' ORDER BY version DESC LIMIT 1", [caseId])).rows[0];
        return row ? { ...(row.snapshot as ReportEntry), html: row.rendered_html as string } as SavedReport : null;
      });
    },
    async finaliseReport(principal, caseId, at, signal, expectedHead) {
      return withPrincipal(pool, principal, async client => {
        const loaded = await loadCase(client, caseId, true);
        if (!loaded) throw new AccessDeniedError();
        const existing = (await client.query("SELECT snapshot,rendered_html FROM report_versions WHERE case_id=$1 AND kind='final' ORDER BY version DESC LIMIT 1", [caseId])).rows[0];
        if (existing) return { ...(existing.snapshot as ReportEntry), html: existing.rendered_html as string } as SavedReport;
        const identity = (await client.query(`SELECT p.patient_number,i.display_name FROM patients p
          JOIN patient_identity i ON i.patient_id=p.id WHERE p.id=$1`, [loaded.summary.patientId])).rows[0];
        if (!identity) throw new AccessDeniedError();
        const head = (await client.query('SELECT event_hash FROM case_audit_events WHERE case_id=$1 ORDER BY sequence_no DESC LIMIT 1', [caseId])).rows[0]?.event_hash;
        if (expectedHead !== undefined && expectedHead !== head) throw new IdempotencyConflictError();
        const final = await appendCaseAudit(client, principal, caseId, 'finalised', { template: loaded.summary.workflowVersion }, at);
        const report = snapshotReport(loaded.summary, {
          id: loaded.summary.patientId,
          patientNumber: identity.patient_number,
          displayName: identity.display_name,
        }, at, final.audit.hash);
        const { html, ...entry } = report;
        const version = Number((await client.query('SELECT coalesce(max(version),0) AS version FROM report_versions WHERE case_id=$1', [caseId])).rows[0].version) + 1;
        await client.query(`INSERT INTO report_versions(id,case_id,version,kind,snapshot,rendered_html,audit_head,signed_by,signed_at)
          VALUES($1,$2,$3,'final',$4::jsonb,$5,$6,$7,$8)`,
          [crypto.randomUUID(), caseId, version, JSON.stringify(entry), html, final.audit.hash, await staffIdFor(client, principal), at]);
        await client.query("UPDATE cases SET status='final',updated_at=$2 WHERE id=$1", [caseId, at]);
        return report;
      }, signal);
    },
    async searchPatients(principal, query) {
      const normalized = query.trim();
      if (normalized.length < 3) return [];
      return withPrincipal(pool, principal, async client => {
        const result = await client.query(`SELECT ${patientColumns} FROM patients p JOIN patient_identity i ON i.patient_id=p.id
          WHERE (p.patient_number ILIKE $1 OR i.display_name ILIKE $1)
            AND ($2::text <> 'asha' OR i.sex IS DISTINCT FROM 'male')
          ORDER BY p.patient_number,p.id LIMIT 10`, [`%${normalized}%`,principal.role]);
        return result.rows.map(patientFromRow);
      });
    },
    async searchPatientPage(principal, query, cursor) {
      const normalized = query.trim();
      if (normalized.length < 3) return { items: [], nextCursor: null };
      return withPrincipal(pool, principal, async client => {
        const result = await client.query(`SELECT ${patientColumns} FROM patients p JOIN patient_identity i ON i.patient_id=p.id
          WHERE (p.patient_number ILIKE $1 OR i.display_name ILIKE $1)
            AND ($2::text IS NULL OR (p.patient_number,p.id)>($2::text,$3::uuid))
            AND ($4::text <> 'asha' OR i.sex IS DISTINCT FROM 'male')
          ORDER BY p.patient_number,p.id LIMIT 11`, [`%${normalized}%`, cursor?.patientNumber ?? null, cursor?.id ?? null, principal.role]);
        const rows = result.rows.map(patientFromRow);
        const items = rows.slice(0, 10);
        const last = items.at(-1);
        return { items, nextCursor: rows.length > 10 && last
          ? encodePatientCursor({ patientNumber: last.patientNumber, id: last.id }) : null };
      });
    },
    async listPatientAudit(principal, patientId) {
      return withPrincipal(pool, principal, async client => {
        const member = await client.query('SELECT app_is_care_team($1) AS ok', [patientId]);
        if (!member.rows[0]?.ok) return null;
        const result = await client.query(`SELECT sequence_no,actor_id,event_type,payload,previous_hash,event_hash,occurred_at
          FROM patient_audit_events WHERE patient_id=$1 ORDER BY sequence_no`, [patientId]);
        return result.rows.map(row => ({
          seq: row.sequence_no as number,
          ts: iso(row.occurred_at as Date),
          actor: row.actor_id as string,
          type: row.event_type as AuditEvent['type'],
          payload: row.payload as Record<string, unknown>,
          prev_hash: row.previous_hash as string,
          hash: row.event_hash as string,
        }));
      });
    },
    async getPatient(principal, patientId) {
      return withPrincipal(pool, principal, async client => {
        const row = (await client.query(`SELECT ${patientColumns} FROM patients p JOIN patient_identity i ON i.patient_id=p.id
          WHERE p.id=$1`, [patientId])).rows[0];
        if (!row) return null;
        const background = (await client.query(`SELECT past_illness,medications,allergies
          FROM patient_background WHERE patient_id=$1`, [patientId])).rows[0] as Record<string, unknown> | undefined;
        const caseIds = (await client.query('SELECT id FROM cases WHERE patient_id=$1 ORDER BY created_at DESC,id', [patientId])).rows.map(item => item.id as string);
        const cases: CaseSummary[] = [];
        for (const id of caseIds) {
          const loaded = await loadCase(client, id);
          if (loaded) cases.push(loaded.summary);
        }
        return { patient: patientDetailsFromRow(row, background), cases, timeline: await timeline(client, cases.map(item => item.id)) } satisfies PatientRecord;
      });
    },
    async getCase(principal, caseId) {
      return withPrincipal(pool, principal, async client => {
        const loaded = await loadCase(client, caseId);
        return loaded ? { case: loaded.summary, timeline: await timeline(client, [caseId]) } : null;
      });
    },
    async getCaseVisit(principal, caseId, visitId) {
      return withPrincipal(pool, principal, async client => {
        const row = await loadCaseRow(client, caseId);
        if (!row) return null;
        const result = await client.query('SELECT id,arrived_at,place FROM visits WHERE id=$1 AND case_id=$2', [visitId, caseId]);
        const visit = result.rows[0];
        if (!visit) return null;
        return {
          visit: { id: visit.id as string, arrivedAt: new Date(visit.arrived_at as Date | string).toISOString(), place: visit.place as import('./types.ts').VisitPlace },
          details: await readDetails(client, row, visitId),
        };
      });
    },
    async createCaseIdempotent(principal, patientId, input: CreateCaseInput, idempotencyKey, signal) {
      try {
        return await withPrincipal(pool, principal, async client => {
          const hash = await requestHash({ operation: 'create_case', patientId, ...input });
          await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [principal.userId + ':' + idempotencyKey]);
          const prior = await idempotent(client, principal, idempotencyKey, hash);
          if (prior) return { case: prior as CaseSummary, replayed: true };
          const staff = await staffIdFor(client, principal);
          const createdAt = input.arrivedAt ?? new Date().toISOString();
          if (input.newPatientName) {
            await client.query('INSERT INTO patients(id,patient_number,registered_by) VALUES($1,$2,$3)',
              [patientId, 'PAT-' + patientId, principal.userId]);
            await client.query("INSERT INTO patient_identity(patient_id,display_name,sex) VALUES($1,$2,'not_recorded')", [patientId, input.newPatientName]);
            await client.query("INSERT INTO care_team(patient_id,staff_id,reason) VALUES($1,$2,'registered') ON CONFLICT DO NOTHING", [patientId, staff]);
            await appendPatientAudit(client, principal, patientId, { action: 'patient_registered', fields: ['displayName'] }, createdAt);
          }
          if ((await client.query('SELECT 1 FROM patients WHERE id=$1 FOR SHARE', [patientId])).rowCount === 0) throw new AccessDeniedError();
          const caseId = crypto.randomUUID();
          const visitId = input.arrivedAt ? crypto.randomUUID() : null;
          await client.query(`INSERT INTO cases(id,patient_id,kind,reference,responsible_staff_id,workflow_version,created_at)
            VALUES($1,$2,$3,$4,$5,$6,$7)`,
            [caseId, patientId, caseKindToDb(input.caseType), input.mlcNumber, staff, input.workflowVersion, createdAt]);
          if (visitId && input.arrivedAt) await client.query('INSERT INTO visits(id,case_id,seen_by_staff_id,arrived_at,place) VALUES($1,$2,$3,$4,$5)',
            [visitId, caseId, staff, input.arrivedAt, input.visitPlace ?? (principal.role === 'asha' ? 'village' : 'hospital')]);
          await client.query("INSERT INTO care_team(patient_id,staff_id,reason) VALUES($1,$2,'assigned') ON CONFLICT DO NOTHING", [patientId, staff]);
          const row = (await loadCaseRow(client, caseId))!;
          if (input.facility && visitId) await writeField(client, principal, row, visitId, 'encounter.facility_name', input.facility, createdAt);
          if (input.pregnancyRef) await writeField(client, principal, row, visitId, 'maternal.pregnancy_ref', input.pregnancyRef, createdAt);
          for (const [path, value] of Object.entries(input.initialFields ?? {})) await writeField(client, principal, row, null, path, value, createdAt);
          if (visitId) for (const [path, value] of Object.entries(input.initialVisitFields ?? {})) await writeField(client, principal, row, visitId, path, value, createdAt);
          if (principal.role === 'asha' && visitId) {
            const worker = (await client.query('SELECT display_name FROM users WHERE id=$1', [principal.userId])).rows[0]?.display_name;
            if (worker) await writeField(client, principal, row, visitId, 'maternal.worker', worker, createdAt);
          }
          await appendCaseAudit(client, principal, caseId, 'structured', {
            action: 'case_created',
            case_type: input.caseType,
            visit_id:visitId,
            dictated_fields:input.dictatedFields??{}, dictated_quotes:input.dictatedQuotes??{},
            voice_resolutions:input.voiceResolutions??{},
            case_fields: Object.keys(input.initialFields ?? {}),
            visit_fields: Object.keys(input.initialVisitFields ?? {}),
            ...(input.pregnancyRef ? { pregnancy_ref: input.pregnancyRef } : {}),
            ...(input.arrivalEvidence ? { arrival_quote: input.arrivalEvidence } : {}),
            ...(input.dateEvidence ? { date_quote: input.dateEvidence } : {}),
          }, createdAt);
          const created = caseSummary(row, await readDetails(client, row), await listVisits(client, caseId));
          await remember(client, principal, idempotencyKey, hash, created);
          return { case: created, replayed: false };
        }, signal);
      } catch (error) {
        if ((error as { code?: unknown })?.code === '23505') throw new DuplicateRecordError();
        throw error;
      }
    },
    async createPatientIdempotent(principal, input: CreatePatientInput, idempotencyKey) {
      if (!principal.active || !['doctor','asha','administrator'].includes(principal.role)) throw new AccessDeniedError();
      try {
        return await withPrincipal(pool, principal, async client => {
          const hash = await requestHash({ operation: 'create_patient', ...input });
          await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [principal.userId + ':' + idempotencyKey]);
          const prior = await idempotent(client, principal, idempotencyKey, hash);
          if (prior) return { patient: prior as PatientSummary, replayed: true };
          const id = crypto.randomUUID();
          const patientNumber = `PAT-${id.slice(0, 8).toUpperCase()}`;
          await client.query('INSERT INTO patients(id,patient_number,alerts,registered_by) VALUES($1,$2,$3::jsonb,$4)',
            [id, patientNumber, JSON.stringify(input.alerts), principal.userId]);
          const at = new Date().toISOString();
          const ageYears = typeof input.ageYears === 'number' ? input.ageYears : null;
          const ageRecordedOn = ageYears === null ? null : at.slice(0, 10);
          const ageIsEstimate = ageYears !== null && input.ageIsEstimate === true;
          await client.query(`INSERT INTO patient_identity(patient_id,display_name,profile_image_url,date_of_birth,sex,phone,address,
              identification_marks,registration,age_years,age_recorded_on,age_is_estimate)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12)`,
            [id, input.displayName, input.profileImageUrl, input.dateOfBirth, input.sex, input.phone, input.address,
              JSON.stringify(input.identificationMarks), JSON.stringify(input.registration), ageYears, ageRecordedOn, ageIsEstimate]);
          await client.query(`INSERT INTO care_team(patient_id,staff_id,reason)
            SELECT $1,s.id,'registered' FROM staff s WHERE s.user_id=$2 AND s.removed_at IS NULL`, [id, principal.userId]);
          if (input.background.pastIllness || input.background.medications || input.background.allergies) {
            await client.query(`INSERT INTO patient_background(patient_id,past_illness,medications,allergies,updated_by)
              VALUES($1,$2,$3,$4,$5)`,[id,input.background.pastIllness,input.background.medications,input.background.allergies,principal.userId]);
          }
          const event = await createEvent(0, at, principal.userId, 'structured', { action: 'patient_registered', fields: Object.keys(input).sort() }, '');
          await client.query(`INSERT INTO patient_audit_events(id,patient_id,sequence_no,actor_id,event_type,payload,previous_hash,event_hash,occurred_at)
            VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9)`,
            [crypto.randomUUID(), id, event.seq, principal.userId, event.type, JSON.stringify(event.payload), event.prev_hash, event.hash, event.ts]);
          const patient = {
            id,
            patientNumber,
            displayName: input.displayName,
            profileImageUrl: input.profileImageUrl,
            dateOfBirth: input.dateOfBirth,
            sex: input.sex,
            alerts: input.alerts,
            registration: input.registration,
            ageYears,
            ageRecordedOn,
            ageIsEstimate,
          } satisfies PatientSummary;
          await remember(client, principal, idempotencyKey, hash, patient);
          return { patient, replayed: false };
        });
      } catch (error) {
        if ((error as { code?: unknown })?.code === '23505') throw new DuplicateRecordError();
        throw error;
      }
    },
    async updatePatient(principal, patientId, input) {
      if (!principal.active || !['doctor','asha','administrator'].includes(principal.role)) throw new AccessDeniedError();
      return withPrincipal(pool, principal, async client => {
        const exists = await client.query('SELECT 1 FROM patients WHERE id=$1 FOR UPDATE', [patientId]);
        if (exists.rowCount === 0) return null;
        const at = new Date().toISOString();
        const ageYears = typeof input.ageYears === 'number' ? input.ageYears : null;
        const ageRecordedOn = ageYears === null ? null : at.slice(0, 10);
        const ageIsEstimate = ageYears !== null && input.ageIsEstimate === true;
        await client.query('UPDATE patients SET alerts=$2::jsonb,updated_at=now() WHERE id=$1', [patientId, JSON.stringify(input.alerts)]);
        await client.query(`UPDATE patient_identity SET display_name=$2,profile_image_url=$3,date_of_birth=$4,sex=$5,
          phone=$6,address=$7,identification_marks=$8::jsonb,registration=registration || $9::jsonb,age_years=$10,
          age_recorded_on=$11,age_is_estimate=$12,updated_at=now() WHERE patient_id=$1`,
          [patientId,input.displayName,input.profileImageUrl,input.dateOfBirth,input.sex,input.phone,input.address,
            JSON.stringify(input.identificationMarks),JSON.stringify(input.registration),ageYears,ageRecordedOn,ageIsEstimate]);
        await client.query(`INSERT INTO patient_background(patient_id,past_illness,medications,allergies,updated_by)
          VALUES($1,$2,$3,$4,$5) ON CONFLICT(patient_id) DO UPDATE SET past_illness=excluded.past_illness,
          medications=excluded.medications,allergies=excluded.allergies,updated_by=excluded.updated_by,updated_at=now()`,
          [patientId,input.background.pastIllness,input.background.medications,input.background.allergies,principal.userId]);
        await appendPatientAudit(client, principal, patientId, { action:'patient_updated', fields:Object.keys(input).sort() }, at);
        const row = (await client.query(`SELECT ${patientColumns} FROM patients p JOIN patient_identity i ON i.patient_id=p.id
          WHERE p.id=$1`, [patientId])).rows[0] as Record<string, unknown>;
        const background = (await client.query(`SELECT past_illness,medications,allergies FROM patient_background
          WHERE patient_id=$1`, [patientId])).rows[0] as Record<string, unknown> | undefined;
        return patientDetailsFromRow(row, background);
      });
    },
    async confirmCaseFieldIdempotent(principal, caseId, input: ConfirmCaseFieldInput, idempotencyKey) {
      return withPrincipal(pool, principal, async client => {
        if (input.signal?.aborted) throw input.signal.reason ?? new Error('Cancelled');
        const hash = await requestHash({
          operation: 'confirm_case_field',
          caseId,
          fieldPath: input.fieldPath,
          value: input.value,
          evidenceQuote: input.evidenceQuote,
          ...(input.source ? { source: input.source, previous: input.previous } : {}),
          ...(input.voiceResolution ? {voice_resolution:input.voiceResolution} : {}),
          ...(input.visitId ? { visitId: input.visitId } : {}),
          ...(input.dateEvidence ? { date_quote: input.dateEvidence } : {}),
        });
        const prior = await idempotent(client, principal, idempotencyKey, hash);
        if (prior) return { ...(prior as { case: CaseSummary; activity: PatientActivity }), replayed: true };
        const loaded = await loadCase(client, caseId, true);
        if (!loaded) throw new AccessDeniedError();
        if (loaded.summary.status === 'finalised' || loaded.summary.status === 'closed') throw new Error('CASE_FINALISED');
        if (input.visitId && (await client.query('SELECT 1 FROM visits WHERE id=$1 AND case_id=$2', [input.visitId,caseId])).rowCount !== 1) throw new AccessDeniedError();
        const targetDetails = input.visitId ? await readDetails(client, loaded.row, input.visitId) : loaded.summary.details;
        const old = getPath(targetDetails, input.fieldPath) ?? null;
        if ('previous' in input && canonicalize(input.previous) !== canonicalize(old)) throw new IdempotencyConflictError();
        const targetVisit=input.visitId ?? await currentVisitId(client,caseId);
        await writeField(client, principal, loaded.row, targetVisit, input.fieldPath, structuredClone(input.value), input.occurredAt);
        const activity = await appendCaseAudit(client, principal, caseId, 'field_changed', {
          field: input.fieldPath,
          visit_id:targetVisit,
          old,
          new: input.value,
          ...(input.source ? { source: input.source } : {}),
          ...(input.evidenceQuote?{evidence_quote:input.evidenceQuote}:{}),
          ...(input.voiceResolution ? {voice_resolution:input.voiceResolution} : {}),
          ...(input.dateEvidence ? { date_quote: input.dateEvidence } : {}),
          confirmed: true,
        }, input.occurredAt);
        await client.query('UPDATE cases SET updated_at=$2 WHERE id=$1', [caseId, input.occurredAt]);
        const response = { case: caseSummary(loaded.row, await readDetails(client, loaded.row), await listVisits(client, caseId)), activity };
        await remember(client, principal, idempotencyKey, hash, response);
        return { ...response, replayed: false };
      }, input.signal);
    },
    async addVisitIdempotent(principal, caseId, input, idempotencyKey) {
      return withPrincipal(pool, principal, async client => {
        const hash = await requestHash({ operation: 'add_visit', caseId, ...input });
        const prior = await idempotent(client, principal, idempotencyKey, hash);
        if (prior) return { case: prior as CaseSummary, replayed: true };
        const loaded = await loadCase(client, caseId, true);
        if (!loaded) throw new AccessDeniedError();
        if (loaded.summary.status === 'finalised' || loaded.summary.status === 'closed') throw new Error('CASE_FINALISED');
        const visitId = crypto.randomUUID();
        await client.query('INSERT INTO visits(id,case_id,seen_by_staff_id,arrived_at,place) VALUES($1,$2,$3,$4,$5)',
          [visitId, caseId, await staffIdFor(client, principal), input.arrivedAt, input.place ?? 'hospital']);
        for (const [path,value] of Object.entries(input.fields ?? {})) await writeField(client,principal,loaded.row,visitId,path,value,input.arrivedAt);
        await appendCaseAudit(client, principal, caseId, 'structured', { action: 'visit_added', visit_id: visitId, voice_resolutions:input.voiceResolutions??{}, dictated_fields:input.dictatedFields??{}, dictated_quotes:input.dictatedQuotes??{}, arrived_at: input.arrivedAt, fields:Object.keys(input.fields ?? {}) }, input.arrivedAt);
        const updated = caseSummary(loaded.row, await readDetails(client, loaded.row), await listVisits(client, caseId));
        await remember(client, principal, idempotencyKey, hash, updated);
        return { case: updated, replayed: false };
      });
    },
    async updateVisit(principal, caseId, visitId, input) {
      return withPrincipal(pool, principal, async client => {
        const loaded=await loadCase(client,caseId,true);
        if(!loaded)return null;
        if(loaded.summary.status==='finalised'||loaded.summary.status==='closed')throw new Error('CASE_FINALISED');
        const updated=await client.query(`UPDATE visits SET arrived_at=$3,place=$4 WHERE id=$1 AND case_id=$2
          RETURNING id,arrived_at,place`,[visitId,caseId,input.arrivedAt,input.place]);
        const visit=updated.rows[0];
        if(!visit)return null;
        await appendCaseAudit(client,principal,caseId,'structured',{action:'visit_updated',visit_id:visitId,arrived_at:input.arrivedAt,place:input.place},input.occurredAt);
        return {visit:{id:visit.id as string,arrivedAt:new Date(visit.arrived_at as Date|string).toISOString(),place:visit.place as import('./types.ts').VisitPlace},details:await readDetails(client,loaded.row,visitId)};
      });
    },
    async appendActivity(principal, caseId, input: AppendActivityInput) {
      return withPrincipal(pool, principal, async client => {
        if (!await loadCaseRow(client, caseId, true)) throw new AccessDeniedError();
        return appendCaseAudit(client, principal, caseId, input.type, input.payload, input.occurredAt);
      });
    },
    async appendActivityIdempotent(principal, caseId, input, idempotencyKey) {
      return withPrincipal(pool, principal, async client => {
        const hash = await requestHash({ operation: 'append_activity', caseId, type: input.type, payload: input.payload });
        const prior = await idempotent(client, principal, idempotencyKey, hash);
        if (prior) return { activity: prior as PatientActivity, replayed: true };
        if (!await loadCaseRow(client, caseId, true)) throw new AccessDeniedError();
        const activity = await appendCaseAudit(client, principal, caseId, input.type, input.payload, input.occurredAt);
        await remember(client, principal, idempotencyKey, hash, activity);
        return { activity, replayed: false };
      });
    },
  };
}
