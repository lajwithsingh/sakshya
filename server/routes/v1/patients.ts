import { Hono } from 'hono';

import type { RequestAuthenticator } from '../../auth/access.ts';
import { AuthenticationError, AuthorizationError } from '../../auth/access.ts';
import { AccessDeniedError, DuplicateRecordError, IdempotencyConflictError } from '../../records/errors.ts';
import type { CreatePatientInput, RecordRepository } from '../../records/types.ts';

const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{8,128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DISPLAY_NAME = /^[\p{L} .'-]{2,200}$/u;
// F37: registration states the sex and either a date of birth or an age (an estimated age is flagged).
const SEX = new Set(['female', 'male', 'intersex']);

function optionalText(value:unknown,max:number):value is string|null|undefined {
  return value===null||value===undefined||(typeof value==='string'&&value.length<=max);
}

function textList(value:unknown,maxItems=30,maxLength=250):value is string[]{
  return Array.isArray(value)&&value.length<=maxItems&&value.every(item=>typeof item==='string'&&item.length>0&&item.length<=maxLength);
}

function stringRecord(value:unknown):value is Record<string,string>{
  return typeof value==='object'&&value!==null&&!Array.isArray(value)&&Object.keys(value).length<=10
    &&Object.entries(value).every(([key,item])=>key.length<=50&&typeof item==='string'&&item.length<=1000);
}

function nullable(value:unknown):string|null {
  return typeof value==='string'&&value.trim()?value.trim():null;
}

function patientInput(body: Record<string, unknown> | null): CreatePatientInput | null {
  const displayName = body?.['displayName'];
  const dateOfBirth = body?.['dateOfBirth'];
  const sex = body?.['sex'];
  const ageYears = body?.['ageYears'] ?? null;
  const ageIsEstimate = body?.['ageIsEstimate'] ?? false;
  const profileImageUrl = body?.['profileImageUrl'] ?? null;
  const phone = body?.['phone'] ?? null;
  const address = body?.['address'] ?? null;
  const identificationMarks = body?.['identificationMarks'];
  const alerts = body?.['alerts'];
  const registration = body?.['registration'];
  const background = body?.['background'];
  const backgroundValid=typeof background==='object'&&background!==null&&!Array.isArray(background)
    &&optionalText((background as Record<string,unknown>)['pastIllness'],4000)
    &&optionalText((background as Record<string,unknown>)['medications'],4000)
    &&optionalText((background as Record<string,unknown>)['allergies'],4000);
  const validDate = typeof dateOfBirth === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth) && Number.isFinite(Date.parse(dateOfBirth));
  const validAge = typeof ageYears === 'number' && Number.isInteger(ageYears) && ageYears >= 0 && ageYears <= 130;
  if (typeof displayName !== 'string' || !DISPLAY_NAME.test(displayName.trim())
    || !(dateOfBirth === null || dateOfBirth === undefined || validDate) || !(ageYears === null || validAge) || typeof ageIsEstimate !== 'boolean'
    || !(validDate || validAge) || typeof sex !== 'string' || !SEX.has(sex)
    || !optionalText(profileImageUrl,1000) || (typeof profileImageUrl==='string'&&profileImageUrl.trim()!==''&&!/^(https?:\/\/|\/)/i.test(profileImageUrl.trim()))
    || !optionalText(phone,50) || !optionalText(address,2000) || !textList(identificationMarks) || !textList(alerts)
    || !stringRecord(registration) || !backgroundValid) return null;
  const backgroundFields=background as Record<string,unknown>;
  return {
    displayName:displayName.trim(),profileImageUrl:nullable(profileImageUrl),dateOfBirth:validDate?dateOfBirth:null,
    sex:sex as 'female'|'male'|'intersex',...(validAge?{ageYears,ageIsEstimate}:{}),phone:nullable(phone),address:nullable(address),
    identificationMarks,alerts,registration,
    background:{pastIllness:nullable(backgroundFields['pastIllness']),medications:nullable(backgroundFields['medications']),allergies:nullable(backgroundFields['allergies'])},
  };
}

function statusFor(error: unknown): 401 | 403 | 404 | 409 | 500 {
  if (error instanceof AuthenticationError) return 401;
  if (error instanceof AuthorizationError) return 403;
  if (error instanceof AccessDeniedError) return 404;
  if (error instanceof DuplicateRecordError || error instanceof IdempotencyConflictError) return 409;
  return 500;
}

export function patientRoutes(repository: RecordRepository | null, authenticate: RequestAuthenticator): Hono {
  const routes = new Hono();
  routes.post('/patients', async (context) => {
    try {
      const principal = await authenticate(context.req.header('authorization'));
      if (!['doctor','asha','administrator'].includes(principal.role)) return context.json({ error: 'Access denied' }, 403);
      if (!repository) return context.json({ error: 'Record service unavailable' }, 503);
      const key = context.req.header('idempotency-key') ?? '';
      if (!IDEMPOTENCY_KEY.test(key)) return context.json({ error: 'A valid Idempotency-Key is required' }, 422);
      const body = await context.req.json().catch(() => null) as Record<string, unknown> | null;
      const input=patientInput(body);
      if (body?.['summaryProvided'] !== true || body?.['identityReadbackConfirmed'] !== true || !input) {
        return context.json({ error: 'Name, sex, an age or date of birth, a summary and confirmed identity are required' }, 422);
      }
      const result = await repository.createPatientIdempotent(principal, input, key);
      const data = { id: result.patient.id, patientNumber: result.patient.patientNumber, displayName: result.patient.displayName };
      context.header('location', `/api/v1/patients/${result.patient.id}`);
      if (result.replayed) {
        context.header('idempotency-replayed', 'true');
        return context.json({ data }, 200);
      }
      return context.json({ data }, 201);
    } catch (error) {
      const status = statusFor(error);
      const message = status === 401 ? 'Authentication required' : status === 403 ? 'Access denied'
        : status === 404 ? 'Record not found' : status === 409 ? 'Idempotency conflict' : 'Record service unavailable';
      return context.json({ error: message }, status);
    }
  });
  routes.patch('/patients/:patientId', async context => {
    try {
      const principal=await authenticate(context.req.header('authorization'));
      if(!['doctor','asha','administrator'].includes(principal.role))return context.json({error:'Access denied'},403);
      if(!repository)return context.json({error:'Record service unavailable'},503);
      const patientId=context.req.param('patientId');
      if(!UUID.test(patientId))return context.json({error:'Record not found'},404);
      const body=await context.req.json().catch(()=>null) as Record<string,unknown>|null;
      const input=patientInput(body);
      if(body?.['confirmed']!==true||!input)return context.json({error:'Confirm the complete patient details before saving'},422);
      const patient=await repository.updatePatient(principal,patientId,input);
      return patient?context.json({data:patient},200):context.json({error:'Record not found'},404);
    }catch(error){
      const status=statusFor(error);
      const message=status===401?'Authentication required':status===403?'Access denied':status===404?'Record not found':'Record service unavailable';
      return context.json({error:message},status);
    }
  });
  return routes;
}
