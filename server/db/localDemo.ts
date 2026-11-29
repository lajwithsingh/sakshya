import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const demoDirectory = join(homedir(), '.mlc-voice');
export const connectionFile = join(demoDirectory, 'local-demo-database.json');
export function localDemoUrl(): string | undefined {
  if (!existsSync(connectionFile)) return undefined;
  const { port, password } = JSON.parse(readFileSync(connectionFile, 'utf8'));
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^[0-9a-f]{64}$/.test(password)) throw new Error('Run npm run db:local to reconnect the local database.');
  return 'postgresql://mlc_demo:' + password + '@127.0.0.1:' + port + '/mlc_voice';
}
