import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';
import { connectionFile, demoDirectory } from '../server/db/localDemo.ts';
import { migrateUp } from '../server/db/migrate.ts';
import { demoCounts } from './demoCounts.ts';

// Provisions the named empty local database on this machine. It never inserts records;
// `--reset` permanently drops and recreates the database, so only the labelled demo container is touched.
const reset = process.argv.slice(2).includes('--reset');
const container = 'mlc-voice-db';
const volume = 'mlc-voice-pg17';
mkdirSync(demoDirectory, { recursive: true, mode: 0o700 });
const setupFile = join(demoDirectory, 'local-demo-setup.json');
if (!existsSync(setupFile)) writeFileSync(setupFile, JSON.stringify({
  admin: randomBytes(32).toString('hex'), password: randomBytes(32).toString('hex'),
}), { flag: 'wx', mode: 0o600 });
const { admin, password } = JSON.parse(readFileSync(setupFile, 'utf8'));
if (![admin,password].every(x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x))) throw new Error('Local demo configuration is invalid.');
const docker = (...args: string[]) => execFileSync('docker', args, {
  encoding: 'utf8', windowsHide: true, env: { ...process.env, POSTGRES_PASSWORD: admin },
}).trim();
const managed = () => ['true'].includes(docker('inspect','--format','{{or (index .Config.Labels "mlc.voice.local") (index .Config.Labels "mlc.voice.demo")}}',container));
if (docker('ps','-a','--filter','name=^/'+container+'$','--format','{{.Names}}') === container) {
  if (!managed()) throw new Error('The local database container name is already in use.');
  docker('start',container);
} else {
  docker('run','-d','--name',container,'--label','mlc.voice.local=true','--restart','unless-stopped',
    '-e','POSTGRES_PASSWORD','-e','POSTGRES_DB=mlc_voice','-v',volume+':/var/lib/postgresql/data','-p','127.0.0.1::5432','postgres:17-alpine');
}
const port = Number(docker('port',container,'5432/tcp').split(':').at(-1));
if (reset) {
  if (!managed()) throw new Error('Refusing to reset: the container is not the managed local database.');
  const maintenance = new Pool({host:'127.0.0.1',port,database:'postgres',user:'postgres',password:admin,connectionTimeoutMillis:2000});
  try {
    for (let n=0; ; n++) {
      try { await maintenance.query('SELECT 1'); break; } catch (error) { if (n>=25) throw error; await new Promise(r=>setTimeout(r,500)); }
    }
    if ((await maintenance.query("SELECT 1 FROM pg_database WHERE datname='mlc_voice'")).rowCount) {
      const before = new Pool({host:'127.0.0.1',port,database:'mlc_voice',user:'postgres',password:admin});
      try { console.log('Before reset:', await demoCounts(before)); } finally { await before.end(); }
      await maintenance.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='mlc_voice' AND pid<>pg_backend_pid()");
      await maintenance.query('DROP DATABASE mlc_voice');
    }
    await maintenance.query('CREATE DATABASE mlc_voice');
  } finally { await maintenance.end(); }
}
const pool = new Pool({host:'127.0.0.1',port,database:'mlc_voice',user:'postgres',password:admin,connectionTimeoutMillis:2000});
try {
  for (let n=0; ; n++) {
    try { await pool.query('SELECT 1'); break; } catch (error) { if (n>=25) throw error; await new Promise(r=>setTimeout(r,500)); }
  }
  await migrateUp(pool);
  if (!(await pool.query("SELECT 1 FROM pg_roles WHERE rolname='mlc_demo'")).rowCount) {
    await pool.query("CREATE ROLE mlc_demo LOGIN PASSWORD '" + password + "'");
  }
  await pool.query('GRANT USAGE ON SCHEMA public TO mlc_demo');
  await pool.query('GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO mlc_demo');
  const check = new Pool({host:'127.0.0.1',port,database:'mlc_voice',user:'mlc_demo',password});
  try { await check.query('SELECT 1'); } finally { await check.end(); }
  const tmp = connectionFile + '.' + process.pid;
  writeFileSync(tmp, JSON.stringify({port,password}), {mode:0o600});
  renameSync(tmp,connectionFile);
  const counts = await demoCounts(pool);
  if (reset) console.log('After reset:', counts);
  console.log('Local PostgreSQL database is ready. npm start will use its persistent records.');
  if (!counts.staff) console.log('No staff accounts yet. Invite the first real account with: npm run staff:invite -- --name "Dr Name" --email "doctor@example.com" --role medical_officer --registration REG-1 --council NMC');
} finally { await pool.end(); }
