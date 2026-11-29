import { Pool } from 'pg';

import { migrateDown, migrateUp } from '../server/db/migrate.ts';

const databaseUrl = process.env['DATABASE_URL'];
if (!databaseUrl) throw new Error('DATABASE_URL is required');
const direction = process.argv[2] ?? 'up';
if (direction !== 'up' && direction !== 'down') throw new Error('Usage: npm run db:migrate -- up|down');

const pool = new Pool({ connectionString: databaseUrl, max: 1 });
try {
  if (direction === 'up') await migrateUp(pool);
  else await migrateDown(pool);
  console.log(`Database migration ${direction} complete`);
} finally {
  await pool.end();
}
