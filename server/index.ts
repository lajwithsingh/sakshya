import { serve, type WebSocketServerLike } from '@hono/node-server';
import { Pool } from 'pg';
import { WebSocketServer } from 'ws';

import { createApp } from './app.ts';
import { postgresChats } from './chats.ts';
import { createPostgresPrototypeProfiles } from './auth/prototypeProfiles.ts';
import { createPostgresRecordRepository } from './records/postgres.ts';
import { localDemoUrl } from './db/localDemo.ts';
import { createPostgresOfficerDirectory } from './admin/officers.ts';

const port = Number.parseInt(process.env['PORT'] ?? '3000', 10);
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new RangeError('PORT must be an integer between 1 and 65535');
}

const nodeEnv = process.env['NODE_ENV'] ?? 'development';
const databaseUrl = process.env['DATABASE_URL'] || (nodeEnv !== 'production' ? localDemoUrl() : undefined);
if (!databaseUrl) throw new Error('A database is required. Run npm run db:local first.');
const databasePool = new Pool({ connectionString: databaseUrl, max: nodeEnv === 'production' ? 10 : 5, idleTimeoutMillis: 30_000 });
const prototypeProfiles = createPostgresPrototypeProfiles(databasePool);
const app = createApp({
  nodeEnv,
  recordRepository: createPostgresRecordRepository(databasePool),
  authenticateRecordRequest: prototypeProfiles.authenticate,
  prototypeProfiles,
  chatArchive: postgresChats(databasePool),
  officerDirectory: createPostgresOfficerDirectory(databasePool),
  ashaDirectory: createPostgresOfficerDirectory(databasePool, 'asha'),
  adminDirectory: createPostgresOfficerDirectory(databasePool, 'admin'),
});
const websocketServer = new WebSocketServer({ noServer: true });

serve({
  fetch: app.fetch,
  port,
  websocket: { server: websocketServer as unknown as WebSocketServerLike },
}, (info) => {
  console.log(`MLC Voice listening on http://localhost:${info.port}`);
});
