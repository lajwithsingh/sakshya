import { readFile } from 'node:fs/promises';

import type { Pool } from 'pg';

const baseline = new URL('../../migrations/0001_single_organization.up.sql', import.meta.url);

async function run(pool: Pool, path: URL): Promise<void> {
  await pool.query(await readFile(path, 'utf8'));
}

/** Creates the current single-organization schema in an empty database. */
export async function migrateUp(pool: Pool): Promise<void> {
  const state = await pool.query("SELECT to_regclass('public.users') AS users");
  if (!state.rows[0]?.users) await run(pool, baseline);
}

/** The consolidated baseline intentionally has no destructive automatic rollback. */
export async function migrateDown(_pool: Pool): Promise<void> {
  throw new Error('The single-organization baseline is reset by recreating the empty database.');
}
