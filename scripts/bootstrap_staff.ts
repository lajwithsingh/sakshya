// Creates a selectable staff profile in the local prototype database.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';

import { connectionFile, demoDirectory } from '../server/db/localDemo.ts';
import { parseBootstrapArgs } from './staffArgs.ts';

const staff = parseBootstrapArgs(process.argv.slice(2));
const { admin } = JSON.parse(readFileSync(join(demoDirectory, 'local-demo-setup.json'), 'utf8'));
const { port } = JSON.parse(readFileSync(connectionFile, 'utf8'));
if (!/^[0-9a-f]{64}$/.test(admin) || !Number.isInteger(port)) throw new Error('Run npm run db:local first.');

const designation = { medical_officer: 'Medical officer', admin: 'Admin', asha: 'ASHA worker' } as const;

const pool = new Pool({ host: '127.0.0.1', port, database: 'mlc_voice', user: 'postgres', password: admin, connectionTimeoutMillis: 3000 });
const client = await pool.connect();
try {
  await client.query('BEGIN');
  const id = crypto.randomUUID();
  await client.query('INSERT INTO users (id, google_subject, email, display_name) VALUES ($1, $2, $3, $4)',
    [id, 'pending:' + id, staff.email, staff.name]);
  const staffId = crypto.randomUUID();
  await client.query('INSERT INTO staff (id, user_id, role, designation) VALUES ($1, $2, $3, $4)',
    [staffId, id, staff.role, designation[staff.role]]);
  if (staff.role === 'medical_officer') await client.query(
    'INSERT INTO medical_officer_details (staff_id, registration_number, council, qualification) VALUES ($1, $2, $3, $4)',
    [staffId, staff.registration, staff.council, staff.qualification]);
  await client.query('COMMIT');
  console.log(`Created ${designation[staff.role]} "${staff.name}" (${staff.email}). Select this profile in the app.`);
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
  await pool.end();
}
