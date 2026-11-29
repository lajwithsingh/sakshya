import type { PoolClient } from 'pg';

import { createEvent, type AuditEvent, type AuditEventType } from '../../src/engine/audit.ts';
import { AccessDeniedError, IdempotencyConflictError } from './errors.ts';
import { caseKindFromDb, placementFor, setPath, statusFromDb } from './sections.ts';
import type { CaseSummary, CaseVisit, PatientActivity, RecordPrincipal } from './types.ts';

export interface CaseRow {
  readonly id: string;
  readonly patient_id: string;
  readonly kind: string;
  readonly reference: string;
  readonly status: string;
  readonly workflow_version: string;
  readonly created_at: Date | string;
  readonly responsible_staff_id: string;
  readonly officer_user_id: string;
  readonly officer_name: string;
  readonly patient_number: string;
  readonly registration: Record<string, unknown> | null;
}

export const caseSelect = `SELECT c.id,c.patient_id,c.kind,c.reference,c.status,c.workflow_version,c.created_at,
  c.responsible_staff_id,s.user_id AS officer_user_id,u.display_name AS officer_name,p.patient_number,i.registration
  FROM cases c JOIN staff s ON s.id=c.responsible_staff_id JOIN users u ON u.id=s.user_id
  JOIN patients p ON p.id=c.patient_id JOIN patient_identity i ON i.patient_id=c.patient_id`;

const iso = (value: Date | string) => (value instanceof Date ? value : new Date(value)).toISOString();
const json = (value: unknown) => JSON.stringify(value);

export async function loadCaseRow(client: PoolClient, caseId: string, lock = false): Promise<CaseRow | null> {
  const result = await client.query(caseSelect + ' WHERE c.id=$1' + (lock ? ' FOR UPDATE OF c' : ''), [caseId]);
  return (result.rows[0] as CaseRow | undefined) ?? null;
}

export async function staffIdFor(client: PoolClient, principal: RecordPrincipal): Promise<string> {
  const result = await client.query('SELECT id FROM staff WHERE user_id=$1 AND active AND removed_at IS NULL', [principal.userId]);
  if (!result.rows[0]) throw new AccessDeniedError();
  return result.rows[0].id as string;
}

export async function currentVisitId(client: PoolClient, caseId: string): Promise<string | null> {
  const result = await client.query('SELECT id FROM visits WHERE case_id=$1 ORDER BY arrived_at DESC, created_at DESC, id LIMIT 1', [caseId]);
  return (result.rows[0]?.id as string | undefined) ?? null;
}

export async function readDetails(client: PoolClient, row: CaseRow, selectedVisitId?: string): Promise<Record<string, unknown>> {
  const tree: Record<string, unknown> = {};
  const c = row.id;
  setPath(tree, 'patient.patient_number', row.patient_number);
  for (const [key, value] of Object.entries(row.registration ?? {})) setPath(tree, 'patient.' + key, value);
  const background = (await client.query('SELECT past_illness,medications,allergies FROM patient_background WHERE patient_id=$1', [row.patient_id])).rows[0];
  if (background) for (const [column, path] of [['past_illness', 'case.medical_history'], ['medications', 'case.medications'], ['allergies', 'case.allergies']] as const) {
    if (background[column] !== null) setPath(tree, path, background[column]);
  }
  const incident = (await client.query('SELECT alleged_history,history_source,prior_care,extra FROM case_incidents WHERE case_id=$1', [c])).rows[0];
  if (incident) {
    for (const [column, path] of [['alleged_history', 'case.alleged_history'], ['history_source', 'case.history_source'], ['prior_care', 'case.prior_care']] as const) {
      if (incident[column] !== null) setPath(tree, path, incident[column]);
    }
    for (const [path, value] of Object.entries(incident.extra as Record<string, unknown>)) setPath(tree, path, value);
  }
  const police = (await client.query('SELECT station,district,reference,officer,notified_at,requisition FROM police_intimations WHERE case_id=$1', [c])).rows[0];
  if (police) for (const [column, value] of Object.entries(police)) if (value !== null) setPath(tree, 'case.police_intimation.' + column, value instanceof Date ? value.toISOString() : value);
  for (const section of (await client.query('SELECT fields FROM case_sections WHERE case_id=$1', [c])).rows) {
    for (const [path, value] of Object.entries(section.fields as Record<string, unknown>)) setPath(tree, path, value);
  }
  const visits = (await client.query(`SELECT v.id,v.arrived_at,v.arrival,o.fields AS observations,a.fields AS actions FROM visits v
    LEFT JOIN visit_observations o ON o.visit_id=v.id
    LEFT JOIN visit_actions a ON a.visit_id=v.id
    WHERE v.case_id=$1${selectedVisitId ? ' AND v.id=$2' : ''} ORDER BY v.arrived_at,v.created_at,v.id`, selectedVisitId ? [c, selectedVisitId] : [c])).rows;
  if (!visits.length) return tree;
  for (const visitRow of visits) {
    for (const part of [visitRow.arrival, visitRow.observations, visitRow.actions] as (Record<string, unknown> | null)[]) {
      for (const [path, value] of Object.entries(part ?? {})) setPath(tree, path, value);
    }
  }
  const visit = visits.at(-1)!.id as string;
  setPath(tree, 'encounter.arrived_at', iso(visits.at(-1)!.arrived_at));
  const wounds = (await client.query(selectedVisitId ? `SELECT f.notes FROM injuries i
    JOIN injury_findings f ON f.injury_id=i.id AND f.visit_id=$2
    WHERE i.case_id=$1 AND i.removed_at IS NULL ORDER BY i.number` : `SELECT f.notes FROM injuries i
    JOIN LATERAL (SELECT notes FROM injury_findings x WHERE x.injury_id=i.id
      ORDER BY (x.visit_id=$2) DESC,x.updated_at DESC LIMIT 1) f ON true
    WHERE i.case_id=$1 AND i.removed_at IS NULL ORDER BY i.number`, [c, visit])).rows;
  if (wounds.length) setPath(tree, 'wounds', wounds.map(wound => wound.notes));
  const doses = (await client.query(`SELECT product,dose_date::text AS date,dose,source FROM visit_doses
    WHERE visit_id=$1 AND removed_at IS NULL ORDER BY position`, [visit])).rows;
  if (doses.length) setPath(tree, 'maternal.doses', doses);
  const evidence = (await client.query(`SELECT e.id,e.item_type,e.description,e.seal_reference,e.collected_at
    FROM evidence_items e WHERE e.visit_id=$1 ORDER BY e.collected_at,e.id`, [visit])).rows;
  if (evidence.length) {
    setPath(tree, 'evidence_items.inventory', evidence.map(item => ({
      type: item.item_type, description: item.description, seal_reference: item.seal_reference,
      collected_at: iso(item.collected_at),
    })));
    const indexByEvidence = new Map(evidence.map((item, index) => [item.id as string, index + 1]));
    const transfers = (await client.query(`SELECT t.evidence_item_id,t.handed_to,t.receipt_reference,t.handed_at
      FROM custody_transfers t JOIN evidence_items e ON e.id=t.evidence_item_id
      WHERE e.visit_id=$1 ORDER BY t.handed_at,t.id`, [visit])).rows.map(item => ({
        evidence_index: indexByEvidence.get(item.evidence_item_id as string), handed_to: item.handed_to,
        receipt_reference: item.receipt_reference, handed_at: iso(item.handed_at),
      }));
    if (transfers.length) setPath(tree, 'evidence_items.transfer', transfers);
  }
  return tree;
}

export async function listVisits(client: PoolClient, caseId: string): Promise<CaseVisit[]> {
  const result = await client.query('SELECT id,arrived_at,place FROM visits WHERE case_id=$1 ORDER BY arrived_at,created_at,id', [caseId]);
  return result.rows.map(visit => ({ id: visit.id as string, arrivedAt: iso(visit.arrived_at), place: visit.place as CaseVisit['place'] }));
}

export function caseSummary(row: CaseRow, details: Record<string, unknown>, visits?: readonly CaseVisit[]): CaseSummary {
  return {
    ...(visits ? { visits } : {}),
    id: row.id,
    patientId: row.patient_id,
    officerId: row.officer_user_id,
    officerName: row.officer_name,
    mlcNumber: row.reference,
    caseType: caseKindFromDb(row.kind) as CaseSummary['caseType'],
    status: statusFromDb(row.status) as CaseSummary['status'],
    workflowVersion: row.workflow_version,
    createdAt: iso(row.created_at),
    details,
  };
}

const textValue = (value: unknown) => value === null || typeof value === 'string';
const numberValue = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;

export async function writeField(client: PoolClient, principal: RecordPrincipal, row: CaseRow, visitId: string | null, path: string, value: unknown, at: string): Promise<void> {
  const c = row.id;
  const place = placementFor(path);
  const needVisit = () => { if (!visitId) throw new AccessDeniedError(); return visitId; };
  switch (place.kind) {
    case 'patient_number': return;
    case 'patient': {
      const updated = await client.query(`UPDATE patient_identity SET registration=CASE WHEN $3::text IS NULL
        THEN registration-$2::text ELSE registration||jsonb_build_object($2::text,$3::text) END,updated_at=now()
        WHERE patient_id=$1`, [row.patient_id, place.key, value === null ? null : String(value)]);
      if (updated.rowCount !== 1) throw new IdempotencyConflictError();
      await appendPatientAudit(client, principal, row.patient_id, { action: 'patient_field_changed', field: path, case_id: c }, at);
      return;
    }
    case 'background': {
      if (!textValue(value)) throw new IdempotencyConflictError();
      await client.query(`INSERT INTO patient_background(patient_id,${place.column},updated_by) VALUES($1,$2,$3)
        ON CONFLICT(patient_id) DO UPDATE SET ${place.column}=EXCLUDED.${place.column},updated_by=EXCLUDED.updated_by,updated_at=now()`,
        [row.patient_id, value, principal.userId]);
      await appendPatientAudit(client, principal, row.patient_id, { action: 'patient_field_changed', field: path, case_id: c }, at);
      return;
    }
    case 'arrived_at':
      if (typeof value !== 'string') throw new IdempotencyConflictError();
      await client.query('UPDATE visits SET arrived_at=$2 WHERE id=$1', [needVisit(), value]);
      return;
    case 'arrival':
      await client.query(`UPDATE visits SET arrival=CASE WHEN $3::jsonb='null'::jsonb THEN arrival-$2::text
        ELSE arrival||jsonb_build_object($2::text,$3::jsonb) END WHERE id=$1`, [needVisit(), path, json(value)]);
      return;
    case 'incident':
      if (textValue(value)) {
        await client.query(`INSERT INTO case_incidents(case_id,${place.column}) VALUES($1,$2)
          ON CONFLICT(case_id) DO UPDATE SET ${place.column}=EXCLUDED.${place.column},updated_at=now()`, [c, value]);
        return;
      }
      return upsertJson(client, 'case_incidents', 'extra', ['case_id'], ['case_id'], [c], path, value);
    case 'incident_extra':
      return upsertJson(client, 'case_incidents', 'extra', ['case_id'], ['case_id'], [c], path, value);
    case 'police': {
      const staff = await staffIdFor(client, principal);
      await client.query(`INSERT INTO police_intimations(id,case_id,staff_id,${place.column}) VALUES($1,$2,$3,$4)
        ON CONFLICT(case_id) DO UPDATE SET ${place.column}=EXCLUDED.${place.column}`,
        [crypto.randomUUID(), c, staff, value === null ? null : String(value)]);
      return;
    }
    case 'consent_evidence':
      return upsertJson(client, 'case_sections', 'fields', ['case_id','section'], ['case_id','section'], [c,'consent_evidence'], path, value);
    case 'observations':
      return upsertJson(client, 'visit_observations', 'fields', ['case_id','visit_id'], ['visit_id'], [c,needVisit()], path, value);
    case 'actions':
      return upsertJson(client, 'visit_actions', 'fields', ['case_id','visit_id'], ['visit_id'], [c,needVisit()], path, value);
    case 'wounds': {
      const visit = needVisit();
      const rows = Array.isArray(value) ? value as Record<string, unknown>[] : [];
      for (const [index, wound] of rows.entries()) {
        const injury = (await client.query(`INSERT INTO injuries(id,case_id,number,injury_type,region,side,nature,weapon)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8)
          ON CONFLICT(case_id,number) DO UPDATE SET injury_type=EXCLUDED.injury_type,region=EXCLUDED.region,side=EXCLUDED.side,
            nature=EXCLUDED.nature,weapon=EXCLUDED.weapon,removed_at=NULL RETURNING id`,
          [crypto.randomUUID(), c, index + 1, wound['type'] ?? null, wound['region'] ?? null, wound['side'] ?? null, wound['nature'] ?? null, wound['weapon'] ?? null])).rows[0].id as string;
        await client.query(`INSERT INTO injury_findings(id,case_id,visit_id,injury_id,length_cm,width_cm,depth_cm,depth_desc,age_desc,site_detail,notes)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)
          ON CONFLICT(visit_id,injury_id) DO UPDATE SET length_cm=EXCLUDED.length_cm,width_cm=EXCLUDED.width_cm,depth_cm=EXCLUDED.depth_cm,
            depth_desc=EXCLUDED.depth_desc,age_desc=EXCLUDED.age_desc,site_detail=EXCLUDED.site_detail,notes=EXCLUDED.notes,updated_at=now()`,
          [crypto.randomUUID(), c, visit, injury, numberValue(wound['length_cm']), numberValue(wound['width_cm']), numberValue(wound['depth_cm']),
            wound['depth_desc'] ?? null, wound['age_desc'] ?? null, wound['site_detail'] ?? null, json(wound)]);
      }
      await client.query('UPDATE injuries SET removed_at=now() WHERE case_id=$1 AND number>$2 AND removed_at IS NULL', [c, rows.length]);
      return;
    }
    case 'doses': {
      const visit = needVisit();
      const rows = Array.isArray(value) ? value as Record<string, string>[] : [];
      for (const [index, dose] of rows.entries()) {
        await client.query(`INSERT INTO visit_doses(id,case_id,visit_id,position,product,dose_date,dose,source)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8)
          ON CONFLICT(visit_id,position) DO UPDATE SET product=EXCLUDED.product,dose_date=EXCLUDED.dose_date,
            dose=EXCLUDED.dose,source=EXCLUDED.source,removed_at=NULL`,
          [crypto.randomUUID(), c, visit, index + 1, dose['product'], dose['date'], dose['dose'], dose['source']]);
      }
      await client.query('UPDATE visit_doses SET removed_at=now() WHERE visit_id=$1 AND position>$2 AND removed_at IS NULL', [visit, rows.length]);
      return;
    }
    case 'evidence': {
      const visit = needVisit();
      const rows = Array.isArray(value) ? value as Record<string, unknown>[] : [];
      const staff = await staffIdFor(client, principal);
      const existing = (await client.query('SELECT id FROM evidence_items WHERE visit_id=$1 ORDER BY collected_at,id', [visit])).rows.map(item => item.id as string);
      if (place.collection === 'inventory') {
        for (const [index, item] of rows.entries()) {
          const id = existing[index] ?? crypto.randomUUID();
          if (existing[index]) {
            await client.query(`UPDATE evidence_items SET item_type=$2,description=$3,seal_reference=$4,collected_at=$5
              WHERE id=$1 AND case_id=$6 AND visit_id=$7`, [id,item['type'],item['description']??null,item['seal_reference']??null,item['collected_at'],c,visit]);
          } else {
            await client.query(`INSERT INTO evidence_items(id,case_id,visit_id,staff_id,item_type,description,seal_reference,collected_at)
              VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [id,c,visit,staff,item['type'],item['description']??null,item['seal_reference']??null,item['collected_at']]);
          }
        }
        const removed = existing.slice(rows.length);
        if (removed.length) {
          await client.query('DELETE FROM custody_transfers WHERE evidence_item_id=ANY($1::uuid[])', [removed]);
          await client.query('DELETE FROM evidence_items WHERE id=ANY($1::uuid[]) AND visit_id=$2', [removed,visit]);
        }
        return;
      }
      await client.query(`DELETE FROM custody_transfers t USING evidence_items e
        WHERE t.evidence_item_id=e.id AND e.visit_id=$1`, [visit]);
      for (const transfer of rows) {
        const evidenceId = existing[Number(transfer['evidence_index']) - 1];
        if (!evidenceId) throw new IdempotencyConflictError();
        await client.query(`INSERT INTO custody_transfers(id,case_id,evidence_item_id,staff_id,handed_to,receipt_reference,handed_at)
          VALUES($1,$2,$3,$4,$5,$6,$7)`, [crypto.randomUUID(),c,evidenceId,staff,transfer['handed_to'],transfer['receipt_reference']??null,transfer['handed_at']]);
      }
      return;
    }
  }
}

async function upsertJson(
  client: PoolClient,
  table: string,
  column: string,
  insertColumns: readonly string[],
  conflictColumns: readonly string[],
  ids: readonly string[],
  path: string,
  value: unknown,
): Promise<void> {
  const placeholders = insertColumns.map((_, index) => '$' + (index + 1)).join(',');
  const pathParameter = insertColumns.length + 1;
  const valueParameter = insertColumns.length + 2;
  await client.query(`INSERT INTO ${table}(${insertColumns.join(',')},${column})
    VALUES(${placeholders},CASE WHEN $${valueParameter}::jsonb='null'::jsonb THEN '{}'::jsonb
      ELSE jsonb_build_object($${pathParameter}::text,$${valueParameter}::jsonb) END)
    ON CONFLICT(${conflictColumns.join(',')}) DO UPDATE SET ${column}=CASE
      WHEN $${valueParameter}::jsonb='null'::jsonb THEN ${table}.${column}-$${pathParameter}::text
      ELSE ${table}.${column}||jsonb_build_object($${pathParameter}::text,$${valueParameter}::jsonb) END,updated_at=now()`,
    [...ids, path, json(value)]);
}

export async function appendCaseAudit(client: PoolClient, principal: RecordPrincipal, caseId: string, type: AuditEventType, payload: Record<string, unknown>, at: string): Promise<PatientActivity> {
  const last = (await client.query('SELECT sequence_no,event_hash FROM case_audit_events WHERE case_id=$1 ORDER BY sequence_no DESC LIMIT 1', [caseId])).rows[0];
  const audit = await createEvent(last ? Number(last.sequence_no) + 1 : 0, at, principal.userId, type, payload, (last?.event_hash as string | undefined) ?? '');
  await client.query(`INSERT INTO case_audit_events(id,case_id,sequence_no,actor_id,actor_type,event_type,payload,previous_hash,event_hash,occurred_at)
    VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)`,
    [crypto.randomUUID(), caseId, audit.seq, principal.userId, audit.actor, audit.type, json(audit.payload), audit.prev_hash, audit.hash, audit.ts]);
  return { caseId, occurredAt: audit.ts, type: audit.type, payload: audit.payload, audit };
}

export async function appendPatientAudit(client: PoolClient, principal: RecordPrincipal, patientId: string, payload: Record<string, unknown>, at: string): Promise<AuditEvent> {
  const last = (await client.query('SELECT sequence_no,event_hash FROM patient_audit_events WHERE patient_id=$1 ORDER BY sequence_no DESC LIMIT 1', [patientId])).rows[0];
  const event = await createEvent(last ? Number(last.sequence_no) + 1 : 0, at, principal.userId, 'structured', payload, (last?.event_hash as string | undefined) ?? '');
  await client.query(`INSERT INTO patient_audit_events(id,patient_id,sequence_no,actor_id,event_type,payload,previous_hash,event_hash,occurred_at)
    VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9)`,
    [crypto.randomUUID(), patientId, event.seq, principal.userId, event.type, json(event.payload), event.prev_hash, event.hash, event.ts]);
  return event;
}

export function activityFromRow(event: Record<string, unknown>): PatientActivity {
  const audit = {
    seq: Number(event['sequence_no']),
    ts: iso(event['occurred_at'] as Date | string),
    actor: event['actor_type'] as string,
    type: event['event_type'] as AuditEvent['type'],
    payload: event['payload'] as Record<string, unknown>,
    prev_hash: event['previous_hash'] as string,
    hash: event['event_hash'] as string,
  } satisfies AuditEvent;
  return { caseId: event['case_id'] as string, occurredAt: audit.ts, type: audit.type, payload: audit.payload, audit };
}
