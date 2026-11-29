import { upgradeWebSocket } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { chatRoutes, type ChatArchive } from './chats.ts';

import { createQrStore, type QrStore } from './qr.ts';
import {
  callConfiguredLlm,
  LlmConfigurationError,
  structureNarration,
  type LlmCaller,
} from './structure.ts';
import {
  callGoogleCloudStt,
  isSupportedSttLanguage,
  isSupportedSttMimeType,
  isValidBase64Audio,
  type SttCaller,
  type SttRequest,
} from './stt.ts';
import type { AllegedHistory } from '../src/engine/rules.ts';
import {
  createGeminiLiveEvents,
  type LiveSessionContext,
  type LiveToolExecutor,
} from './live.ts';
import { AuthenticationError, AuthorizationError, type RequestAuthenticator } from './auth/access.ts';
import type { PrototypeProfileDirectory, PrototypeRole } from './auth/prototypeProfiles.ts';
import type { RecordPrincipal, RecordRepository } from './records/types.ts';
import { createV1Api } from './routes/v1/api.ts';
import { createRecordToolGateway, loadWorkflowRuleFiles } from './tools/records.ts';
import { createMemoryOfficerDirectory, type OfficerDirectory } from './admin/officers.ts';

export interface RuntimeConfig {
  readonly liveSessionSignal?: (request: Request) => AbortSignal | undefined;
  readonly ashaDirectory?: OfficerDirectory;
  readonly adminDirectory?: OfficerDirectory;
  readonly clinicalRole?: 'asha'|'medical-officer';
  readonly chatArchive?: ChatArchive;
  readonly nodeEnv: string;
  readonly llmCaller?: LlmCaller;
  readonly qrStore?: QrStore;
  readonly sttCaller?: SttCaller;
  readonly recordRepository?: RecordRepository;
  readonly authenticateRecordRequest?: RequestAuthenticator;
  readonly now?: () => string;
  readonly recordRateLimit?: number;
  readonly liveToolExecutorFactory?: (context: LiveSessionContext) => LiveToolExecutor;
  readonly officerDirectory?: OfficerDirectory;
  readonly prototypeProfiles?: PrototypeProfileDirectory;
}

const MAX_NARRATION_LENGTH = 50_000;

export function createApp(config: RuntimeConfig) {
  const app = new Hono<{Variables:{actor:RecordPrincipal}}>();
  const llmCaller = config.llmCaller ?? callConfiguredLlm;
  const qrStore = config.qrStore ?? createQrStore();
  const sttCaller = config.sttCaller ?? callGoogleCloudStt;
  const officerDirectory = config.officerDirectory ?? createMemoryOfficerDirectory();
  const recordRepository = config.recordRepository ?? null;
  const authenticateRecordRequest = config.authenticateRecordRequest
    ?? (async () => { throw new AuthenticationError(); });
  const now = config.now ?? (() => new Date().toISOString());
  const liveToolExecutorFactory = config.liveToolExecutorFactory;

  app.get('/api/health', (context) => context.json({ ok: true, service: 'mlc-voice' }));

  app.use('*', async (context, next) => {
    const forwardedProtocol = context.req.header('x-forwarded-proto')?.split(',')[0]?.trim();
    const requestUrl = new URL(context.req.url);
    const isSecure = requestUrl.protocol === 'https:' || forwardedProtocol === 'https';
    if (config.nodeEnv === 'production' && !isSecure) {
      requestUrl.protocol = 'https:';
      return context.redirect(requestUrl.toString(), 308);
    }
    await next();
  });

  app.use('/api/live', async (context, next) => {
    const origin = context.req.header('origin');
    let originHost = '';
    try {
      originHost = origin ? new URL(origin).host : '';
    } catch {
      return context.text('Forbidden', 403);
    }
    if (originHost.length === 0 || originHost !== new URL(context.req.url).host) {
      return context.text('Forbidden', 403);
    }
    const session=context.req.query('session');
    try { context.set('actor',await authenticateRecordRequest(context.req.header('authorization')??(session?'Bearer '+session:undefined))); }
    catch { return context.text('Select a profile',401); }
    await next();
  });

  app.get('/api/workspace/profiles',async context=>{
    context.header('Cache-Control','no-store');
    if(!config.prototypeProfiles)return context.json({error:'Profile directory unavailable'},503);
    return context.json({profiles:await config.prototypeProfiles.listProfiles()});
  });
  app.post('/api/workspace',async context=>{
    context.header('Cache-Control','no-store');
    if(!config.prototypeProfiles)return context.json({error:'Profile directory unavailable'},503);
    const origin=context.req.header('origin');
    if(origin&&origin!==new URL(context.req.url).origin)return context.json({error:'Access denied'},403);
    const body=await context.req.json().catch(()=>null) as {role?:unknown;account?:unknown}|null;
    if(!body||!['admin','medical-officer','asha'].includes(String(body.role))||typeof body.account!=='string')return context.json({error:'Invalid profile'},422);
    try { return context.json({prototype:true,...await config.prototypeProfiles.selectProfile(body.role as PrototypeRole,body.account)}); }
    catch(error){return context.json({error:error instanceof AuthorizationError?'Inactive account':'Profile unavailable'},error instanceof AuthorizationError?403:503);}
  });
  app.get('/api/workspace', async context => {
    context.header('Cache-Control','no-store');
    let actor:RecordPrincipal;
    try { actor=await authenticateRecordRequest(context.req.header('authorization')); }
    catch { return context.json({prototype:true}); }
    const role = actor.role === 'administrator' ? 'admin' : actor.role === 'doctor' ? 'medical-officer' : actor.role;
    if (role === 'forensic_reviewer') return context.json({error:'Workspace unavailable'},403);
    return context.json({prototype:true,role,active:actor.active,account:actor.userId,
      name:actor.displayName,profileImageUrl:actor.profileImageUrl});
  });

  app.get('/api/live', upgradeWebSocket(context => {
    const actor = context.var['actor'] as RecordPrincipal | undefined;
    const clinicalRole = config.clinicalRole ?? (actor?.role === 'doctor' ? 'medical-officer' : actor?.role === 'asha' ? 'asha' : undefined);
    const factory = actor && clinicalRole && recordRepository ? (live:LiveSessionContext) => createRecordToolGateway({
      repository:recordRepository,principal:actor,transcript:live.transcript,now,audit:async()=>undefined,
      workflowRules:new Map([...loadWorkflowRuleFiles()].filter(([kind])=>(kind==='antenatal')===(clinicalRole==='asha'))),
    }) : liveToolExecutorFactory;
    return createGeminiLiveEvents({
      sessionSignal: config.liveSessionSignal?.(context.req.raw),
      ...(clinicalRole ? {clinicalRole} : {}),
      textFirst: context.req.query('mode') === 'text',
      ...(factory ? {toolExecutorFactory:factory} : {}),
    });
  }));

  app.route('/api/v1/chats', chatRoutes(config.chatArchive, authenticateRecordRequest, config.nodeEnv !== 'production'));
  app.route('/api/v1', createV1Api({
    repository: recordRepository,
    authenticate: authenticateRecordRequest,
    now,
    rateLimit: config.recordRateLimit ?? 120,
    officerDirectory,
    ...(config.ashaDirectory ? { ashaDirectory: config.ashaDirectory } : {}),
    ...(config.adminDirectory ? { adminDirectory: config.adminDirectory } : {}),
  }));

  app.post('/api/structure', async (context) => {
    let body: unknown;
    try {
      body = await context.req.json();
    } catch {
      return context.json({ error: 'Invalid JSON body' }, 400);
    }

    const narration =
      body !== null && typeof body === 'object'
        ? (body as Record<string, unknown>)['narration']
        : undefined;
    if (typeof narration !== 'string' || narration.trim().length === 0) {
      return context.json({ error: 'narration must be a non-empty string' }, 400);
    }
    if (narration.length > MAX_NARRATION_LENGTH) {
      return context.json({ error: 'narration is too long' }, 400);
    }

    try {
      const result = await structureNarration(narration, llmCaller);
      return context.json(result, 200);
    } catch (error: unknown) {
      if (error instanceof LlmConfigurationError) {
        return context.json({
          error: 'Google Cloud server authentication is required',
          code: 'LLM_NOT_CONFIGURED',
        }, 503);
      }
      return context.json({ error: 'Structuring service unavailable' }, 503);
    }
  });

  app.post('/api/qr', (context) => {
    const { token, expiresAt } = qrStore.create();
    return context.json({ token, url: `/family/${token}`, expiresAt }, 201);
  });

  app.get('/api/qr/:token', (context) => {
    const status = qrStore.status(context.req.param('token'));
    if (!status.valid) return context.json(status, status.reason === 'not_found' ? 404 : 410);
    return context.json(status, 200);
  });

  app.post('/api/qr/:token/submit', async (context) => {
    let body: unknown;
    try {
      body = await context.req.json();
    } catch {
      return context.json({ ok: false, reason: 'invalid' }, 400);
    }
    const outcome = qrStore.submit(context.req.param('token'), body as AllegedHistory);
    if (!outcome.ok) {
      const code = outcome.reason === 'invalid' ? 400 : outcome.reason === 'not_found' ? 404 : 410;
      return context.json(outcome, code);
    }
    return context.json({ ok: true }, 200);
  });

  app.get('/api/qr/:token/history', (context) => {
    const history = qrStore.getHistory(context.req.param('token'));
    return context.json({ history }, 200);
  });

  app.post('/api/stt', async (context) => {
    let body: unknown;
    try {
      body = await context.req.json();
    } catch {
      return context.json({ error: 'Invalid JSON body' }, 400);
    }
    const rec = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const audioBase64 = rec['audioBase64'];
    const mimeType = rec['mimeType'];
    const language = rec['language'];
    if (
      typeof audioBase64 !== 'string' ||
      audioBase64.length > 3_000_000 ||
      !isValidBase64Audio(audioBase64) ||
      typeof mimeType !== 'string' ||
      !isSupportedSttMimeType(mimeType) ||
      typeof language !== 'string' ||
      !isSupportedSttLanguage(language)
    ) {
      return context.json({ error: 'Invalid audio payload' }, 400);
    }
    try {
      const result = await sttCaller({ audioBase64, mimeType, language } satisfies SttRequest);
      return context.json(result, 200);
    } catch {
      return context.json({ error: 'Speech service unavailable' }, 503);
    }
  });

  app.use('/assets/*', serveStatic({ root: './app/dist' }));
  app.use('/profiles/*', serveStatic({ root: './app/dist' }));
  app.get('/manifest.webmanifest', serveStatic({ path: './app/dist/manifest.webmanifest' }));
  app.get('/icon-192.svg', serveStatic({ path: './app/dist/icon-192.svg' }));
  app.get('/icon-512.svg', serveStatic({ path: './app/dist/icon-512.svg' }));
  app.get('/sw.js', serveStatic({ path: './app/dist/sw.js' }));
  app.get('/workbox-*', serveStatic({ root: './app/dist' }));
  app.get('*', serveStatic({ path: './app/dist/index.html' }));

  return app;
}
