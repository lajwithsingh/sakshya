import type { Pool } from 'pg';

/** Row counts shown before and after a local reset, so the user sees exactly what was removed. */
export async function demoCounts(pool: Pool): Promise<Record<string, number>> {
  const tables = { users: 'users', staff: 'staff', patients: 'patients', cases: 'cases',
    reports: 'report_versions', audit_events: 'case_audit_events', voice_chats: 'voice_chats' } as const;
  const counts: Record<string, number> = {};
  for (const [label, table] of Object.entries(tables)) {
    const exists = (await pool.query('SELECT to_regclass($1) AS name', ['public.' + table])).rows[0]?.name;
    counts[label] = exists ? Number((await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n) : 0;
  }
  return counts;
}
