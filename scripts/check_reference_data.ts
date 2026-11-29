import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';

import { evaluate } from '../src/engine/rules.ts';
import { verifyChain, type AuditEvent } from '../src/engine/audit.ts';
import { loadCaseRow, readDetails } from '../server/records/caseStore.ts';
import { loadClinicalRules, type ClinicalWorkflow } from '../server/records/workflows.ts';
import { connectionFile, demoDirectory } from '../server/db/localDemo.ts';

const { admin } = JSON.parse(readFileSync(join(demoDirectory,'local-demo-setup.json'),'utf8')) as {admin:string};
const { port } = JSON.parse(readFileSync(connectionFile,'utf8')) as {port:number};
const pool = new Pool({host:'127.0.0.1',port,database:'mlc_voice',user:'postgres',password:admin});
const failures:string[]=[];
const expect = (condition:boolean, message:string) => { if (!condition) failures.push(message); };
try {
  const counts=(await pool.query(`SELECT
    (SELECT count(*)::int FROM users) users,(SELECT count(*)::int FROM staff) staff,
    (SELECT count(*)::int FROM patients) patients,(SELECT count(*)::int FROM cases) cases,
    (SELECT count(*)::int FROM visits) visits,(SELECT count(*)::int FROM police_intimations) police,
    (SELECT count(*)::int FROM evidence_items) evidence,(SELECT count(*)::int FROM custody_transfers) custody,
    (SELECT count(*)::int FROM report_versions WHERE kind='final') reports`)).rows[0];
  for (const [key,value] of Object.entries({users:5,staff:5,patients:10,cases:14,visits:21,police:12,evidence:12,custody:12,reports:14})) expect(Number(counts[key])===value,`${key}: expected ${value}, got ${counts[key]}`);
  const patientsWithoutCases=Number((await pool.query('SELECT count(*)::int n FROM patients p WHERE NOT EXISTS(SELECT 1 FROM cases c WHERE c.patient_id=p.id)')).rows[0].n);
  const repeatCasePatients=Number((await pool.query('SELECT count(*)::int n FROM (SELECT patient_id FROM cases GROUP BY patient_id HAVING count(*)>1) x')).rows[0].n);
  const repeatVisitCases=Number((await pool.query('SELECT count(*)::int n FROM (SELECT case_id FROM visits GROUP BY case_id HAVING count(*)>1) x')).rows[0].n);
  expect(patientsWithoutCases===0,'Every patient must have at least one case.');
  expect(repeatCasePatients===4,`Expected 4 patients with multiple cases, got ${repeatCasePatients}.`);
  expect(repeatVisitCases===5,`Expected 5 cases with multiple visits, got ${repeatVisitCases}.`);
  const incomplete=(await pool.query(`SELECT c.reference FROM cases c WHERE
    NOT EXISTS(SELECT 1 FROM case_incidents i WHERE i.case_id=c.id) OR
    NOT EXISTS(SELECT 1 FROM case_sections s WHERE s.case_id=c.id) OR
    NOT EXISTS(SELECT 1 FROM consents x WHERE x.case_id=c.id) OR
    NOT EXISTS(SELECT 1 FROM referrals r WHERE r.case_id=c.id) OR
    NOT EXISTS(SELECT 1 FROM report_versions v WHERE v.case_id=c.id AND v.kind='final') OR
    (c.kind<>'pregnancy' AND (NOT EXISTS(SELECT 1 FROM police_intimations p WHERE p.case_id=c.id)
      OR NOT EXISTS(SELECT 1 FROM evidence_items e WHERE e.case_id=c.id)
      OR NOT EXISTS(SELECT 1 FROM custody_transfers t WHERE t.case_id=c.id)))`)).rows.map(row=>row.reference as string);
  expect(incomplete.length===0,`Incomplete relational cases: ${incomplete.join(', ')}`);
  const incompleteVisits=(await pool.query(`SELECT v.id FROM visits v WHERE NOT EXISTS(SELECT 1 FROM visit_observations o WHERE o.visit_id=v.id)
    OR NOT EXISTS(SELECT 1 FROM visit_actions a WHERE a.visit_id=v.id)`)).rowCount??0;
  expect(incompleteVisits===0,`${incompleteVisits} visits lack observations or actions.`);
  const profiles=(await pool.query(`SELECT profile_image_url FROM users UNION ALL SELECT profile_image_url FROM patient_identity`)).rows;
  expect(profiles.length===15,`Expected 15 profile paths, got ${profiles.length}.`);
  for (const row of profiles) {
    const url=row.profile_image_url as string|null;
    expect(!!url && existsSync(join(process.cwd(),'app','public',url!.replace(/^\//,''))),`Missing profile asset: ${url??'null'}`);
  }
  const caseRows=await pool.query('SELECT id,kind,reference FROM cases ORDER BY reference');
  for (const item of caseRows.rows) {
    const client=await pool.connect();
    try {
      const lockedRow=await loadCaseRow(client,item.id as string);
      if (!lockedRow) { failures.push(`Cannot load ${item.reference}.`); continue; }
      const details=await readDetails(client,lockedRow);
      const workflow=(item.kind==='pregnancy'?'antenatal':item.kind) as ClinicalWorkflow;
      const result=evaluate(details,loadClinicalRules(workflow));
      expect(result.canFinalise,`${item.reference} has blocking fields: ${result.findings.filter(hit=>hit.severity==='block').map(hit=>hit.rule_id).join(', ')}`);
    } finally { client.release(); }
    const events=(await pool.query(`SELECT sequence_no,occurred_at,actor_id,event_type,payload,previous_hash,event_hash FROM case_audit_events WHERE case_id=$1 ORDER BY sequence_no`,[item.id])).rows.map(event=>({seq:Number(event.sequence_no),ts:new Date(event.occurred_at).toISOString(),actor:event.actor_id as string,type:event.event_type,payload:event.payload,prev_hash:event.previous_hash,hash:event.event_hash}) as AuditEvent);
    const verified=await verifyChain(events);
    expect(verified.valid,`${item.reference} audit chain failed verification.`);
    const head=events.at(-1)?.hash;
    const reportHead=(await pool.query("SELECT audit_head FROM report_versions WHERE case_id=$1 AND kind='final'",[item.id])).rows[0]?.audit_head;
    expect(head===reportHead,`${item.reference} report is not bound to the final audit head.`);
  }
  if (failures.length) throw new Error('Reference data validation failed:\n- '+failures.join('\n- '));
  console.log('Reference data check OK:',{...counts,patientsWithoutCases,repeatCasePatients,repeatVisitCases,profiles:profiles.length});
} finally { await pool.end(); }
