import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Pool } from 'pg';
import { AuthenticationError, AuthorizationError, type RequestAuthenticator } from './auth/access.ts';
import { withPrincipal } from './records/postgres.ts';
import type { RecordPrincipal } from './records/types.ts';
import { chatRevision, type SavedChat } from '../app/src/storage/chats.ts';

export interface ChatArchive {
  put(principal: RecordPrincipal, chat: SavedChat): Promise<void>;
  list(principal: RecordPrincipal): Promise<SavedChat[]>;
}
export function postgresChats(pool: Pool): ChatArchive {
  return {
    put: (principal, chat) => withPrincipal(pool, principal, async client => {
      await client.query(`INSERT INTO voice_chats(user_id,id,started_at,revision,conversation)
        VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (id) DO UPDATE SET revision=excluded.revision,conversation=excluded.conversation
        WHERE voice_chats.revision < excluded.revision`,
        [principal.userId, chat.id, new Date(chat.startedAt), chatRevision(chat), JSON.stringify(chat)]);
    }),
    list: principal => withPrincipal(pool, principal, async client => (await client.query(
      'SELECT conversation FROM voice_chats WHERE user_id=$1 ORDER BY started_at DESC',
      [principal.userId])).rows.map(row => row['conversation'] as SavedChat)),
  };
}

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key));
}
const timestamp = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= 8.64e15;
function validChat(v: unknown, id: string): v is SavedChat {
  return fields(v,['id','startedAt','caseType','lines','diagnostics']) && v['id'] === id &&
    /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(id) &&
    timestamp(v['startedAt']) && (v['caseType'] === null || typeof v['caseType'] === 'string' && v['caseType'].length <= 64) &&
    Array.isArray(v['lines']) && v['lines'].every(l => fields(l,['speaker','text','id','at','updatedAt']) &&
      ['assistant','doctor','system'].includes(String(l['speaker'])) && Number.isSafeInteger(l['id']) &&
      typeof l['text'] === 'string' && (l['at'] === undefined || timestamp(l['at'])) &&
      (l['updatedAt'] === undefined || timestamp(l['updatedAt']))) &&
    (v['diagnostics'] === undefined || Array.isArray(v['diagnostics']) && v['diagnostics'].every(validDiagnostic));
}

function validDiagnostic(d: unknown): boolean {
  if (fields(d,['at','event','text']) && d['event']==='caption_final') {
    return timestamp(d['at']) && typeof d['text']==='string' && d['text'].trim().length>0;
  }
  return fields(d,['at','event','tool','code']) && timestamp(d['at']) &&
    ['tool','idle','error','closed','reply','resume','speech'].includes(String(d['event'])) &&
    [d['tool'],d['code']].every(tag => tag === undefined || typeof tag === 'string' && /^[\w-]{1,80}$/.test(tag));
}

export function chatRoutes(archive: ChatArchive | undefined, authenticate: RequestAuthenticator, localDemo: boolean) {
  const api = new Hono<{Variables:{principal: RecordPrincipal}}>();
  api.use('*',async (c,next) => {
    c.header('Cache-Control','no-store');
    try { c.set('principal',await authenticate(c.req.header('authorization'))); }
    catch (e) { return c.json({error:'Access denied'},e instanceof AuthorizationError ? 403 : e instanceof AuthenticationError ? 401 : 503); }
    if (!archive) return c.json({error:'Chat archive unavailable'},503);
    await next();
  });
  api.get('/', async c => c.json({data:await archive!.list(c.get('principal')), importLocal:localDemo}));
  api.put('/:id', bodyLimit({maxSize:4*1024*1024}), async c => {
    const body: unknown = await c.req.json().catch(()=>null);
    if (!validChat(body,c.req.param('id'))) return c.json({error:'Invalid chat'},422);
    await archive!.put(c.get('principal'),body);
    return c.json({saved:true});
  });
  return api;
}
