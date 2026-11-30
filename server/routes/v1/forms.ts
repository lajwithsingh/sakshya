import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import type { RequestAuthenticator } from '../../auth/access.ts';
import { AuthenticationError, AuthorizationError } from '../../auth/access.ts';
import { evaluate, type CaseData } from '../../../src/engine/rules.ts';
import { fieldProblem } from '../../records/fieldValidation.ts';
import { canonicalize } from '../../../src/engine/canonicalize.ts';
import { getPath } from '../../../src/engine/rules.ts';
import type { CaseRecord, RecordPrincipal, RecordRepository } from '../../records/types.ts';
import { AccessDeniedError, DuplicateRecordError, IdempotencyConflictError } from '../../records/errors.ts';
import { getFormFields, validFormValue } from '../../records/formFields.ts';
import { isWorkflow, loadClinicalRules } from '../../records/workflows.ts';
import { clinicalInstant } from '../../tools/clinicalTime.ts';
import { setPath } from '../../records/sections.ts';

type Context = {Variables:{actor:RecordPrincipal; repo:RecordRepository}};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const recordValue=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value);

// Older audit entries did not store a visit ID. Only a single-visit case is unambiguous.
function withDictatedValues(fields:ReturnType<typeof getFormFields>,item:CaseRecord,visitId:string|undefined,details:Readonly<Record<string,unknown>>) {
  const last=new Map<string,{seq:number;value:unknown;quote:string;dictated:boolean}>();
  const byPath=new Map(fields.map(field=>[field.path,field]));
  for(const event of item.timeline){
    const payload=event.payload;
    const fieldPath=payload['field'];
    const candidates=event.type==='field_changed' && typeof fieldPath==='string'
      ? [[fieldPath,payload['new']] as const]
      : recordValue(payload['dictated_fields'])?Object.entries(payload['dictated_fields']):[];
    for(const [path,value] of candidates){
      const field=byPath.get(path);
      if(!field || (last.get(path)?.seq??-1)>=event.audit.seq)continue;
      if(field.entity==='visit'){
        const target=event.payload['visit_id']??(item.case.visits?.length===1?item.case.visits[0]?.id:null);
        if(!target || target!==visitId)continue;
      }
      const quotes=payload['dictated_quotes'];
      const original=payload['evidence_quote']??(recordValue(quotes)?quotes[path]:null);
      const quote=[payload['date_quote'],original].filter((s):s is string=>typeof s==='string'&&!!s).join(' … ');
      last.set(path,{seq:event.audit.seq,value,quote,dictated:event.type==='structured'||!!payload['evidence_quote']||payload['source']==='voice_form'});
    }
  }
  return fields.map(field=>{
    const latest=last.get(field.path);
    const value=getPath(details,field.path);
    return latest?.dictated && value!=null && canonicalize(value)===canonicalize(latest.value??null)
      ? {...field,dictated:{value,quote:latest.quote,order:latest.seq}} : field;
  });
}

function dictatedValues(raw:unknown,values:Record<string,unknown>){
  if(!recordValue(raw))return {};
  return Object.fromEntries(Object.entries(values).filter(([path,value])=>
    Object.hasOwn(raw,path) && (canonicalize(value)===canonicalize(raw[path]) ||
    (path.endsWith('_at') && typeof value==='string' && typeof raw[path]==='string' && clinicalInstant(raw[path],value)===value))));
}

function captureQuotes(raw:unknown,dictated:Record<string,unknown>){
  const quotes:Record<string,string>={};
  if(recordValue(raw))for(const path of Object.keys(dictated)){
    const quote=raw[path];
    if(typeof quote==='string' && quote.trim() && quote.length<=4100)quotes[path]=quote;
  }
  return quotes;
}

function resolution(raw:unknown,value:unknown){
  return recordValue(raw) && 'spoken' in raw && 'confirmed' in raw && canonicalize(raw['confirmed'])===canonicalize(value)
    ? {spoken:raw['spoken'],entered:raw['entered']??null,original:raw['original']??raw['spoken'],confirmed:value} : undefined;
}

function draftResolutions(raw:unknown,values:Record<string,unknown>){
  if(!recordValue(raw))return {};
  const result:Record<string,unknown>={};
  for(const [path,value] of Object.entries(values)){
    const entry=raw[path];
    if(!recordValue(entry) || !('spoken' in entry) || JSON.stringify(entry).length>40000)continue;
    if(canonicalize(entry['confirmed']??null)===canonicalize(value) ||
       (path.endsWith('_at') && typeof value==='string' && clinicalInstant(entry['confirmed'],value)===value)){
      result[path]={spoken:entry['spoken'],entered:entry['entered']??null,confirmed:value};
    }
  }
  return result;
}

function formValues(fields:ReturnType<typeof getFormFields>,raw:unknown,now:()=>string):Record<string,unknown>|null {
  if(raw===undefined)return {};
  if(!recordValue(raw))return null;
  const allowed=new Map(fields.filter(field=>field.editable).map(field=>[field.path,field]));
  const values:Record<string,unknown>={};
  for(const [path,rawValue] of Object.entries(raw)){
    const field=allowed.get(path);
    if(!field)return null;
    let value=rawValue;
    if(field.type==='time'&&value!==null){value=clinicalInstant(value,now());if(!value)return null;}
    if(!validFormValue(field,value))return null;
    values[path]=value;
  }
  return values;
}

export function formRoutes(repository:RecordRepository|null, authenticate:RequestAuthenticator, now:()=>string, limited:(p:RecordPrincipal)=>boolean) {
  const app=new Hono<Context>();
  app.use('*',async(c,next)=>{
    c.header('Cache-Control','no-store');
    const actor=await authenticate(c.req.header('authorization'));
    if(!actor.active || (c.req.method!=='GET' && !['doctor','asha','administrator'].includes(actor.role)))return c.json({error:'FORBIDDEN'},403);
    if(limited(actor))return c.json({error:'RATE_LIMIT'},429);
    if(!repository)return c.json({error:'UNAVAILABLE'},503);
    if(c.req.method==='POST' && !/^[\w.:-]{8,128}$/.test(c.req.header('idempotency-key') ?? ''))return c.json({error:'INVALID_REQUEST'},422);
    c.set('actor',actor);c.set('repo',repository);await next();
  });
  app.onError((error,c)=>{
    if(error instanceof AuthenticationError)return c.json({error:'AUTH_REQUIRED'},401);
    if(error instanceof AuthorizationError)return c.json({error:'FORBIDDEN'},403);
    if(error instanceof AccessDeniedError)return c.json({error:'NOT_FOUND'},404);
    if(error instanceof DuplicateRecordError || error instanceof IdempotencyConflictError)return c.json({error:'CONFLICT'},409);
    if(['CASE_FINALISED','INCOMPLETE_CASE'].includes(error.message))return c.json({error:error.message},409);
    if(error instanceof SyntaxError)return c.json({error:'INVALID_REQUEST'},422);
    return c.json({error:'UNAVAILABLE'},500);
  });
  app.get('/',async c=>{
    const family=c.req.query('family')??'all';
    if(family!=='all' && family!=='mlc' && family!=='antenatal')return c.json({error:'INVALID_REQUEST'},422);
    const at=c.req.query('afterTime'), id=c.req.query('afterId');
    const officerId=c.req.query('officer');
    if(officerId!==undefined && !uuid.test(officerId))return c.json({error:'INVALID_REQUEST'},422);
    if ((at || id) && (!at || !Number.isFinite(Date.parse(at)) || !id || !uuid.test(id))) return c.json({error:'INVALID_REQUEST'},422);
    const data=await c.var.repo.listRegister(c.var.actor,(c.req.query('q')??'').trim().slice(0,100),family,
      at && id ? {id,createdAt:at} : undefined, officerId);
    const last=data.length===100 ? data.at(-1) : undefined;
    return c.json({data,next:last?{afterId:last.id,afterTime:last.createdAt}:null});
  });
  app.get('/schemas/:kind',c=>{
    const kind=c.req.param('kind');
    if(!isWorkflow(kind))return c.json({error:'NOT_FOUND'},404);
    return c.json({data:{kind,fields:getFormFields(loadClinicalRules(kind))}});
  });
  app.post('/',async c=>{
    const body=await c.req.json();
    if(!body || body.confirmed!==true || !isWorkflow(body.kind))return c.json({error:'INVALID_REQUEST'},422);
    const arrivedAt=body.arrivedAt===undefined?undefined:clinicalInstant(body.arrivedAt,now());
    if(!arrivedAt)return c.json({error:'INVALID_TIME'},422);
    const schema=getFormFields(loadClinicalRules(body.kind));
    const initialFields=formValues(schema.filter(field=>field.entity==='case'||(field.entity==='patient'&&field.required&&field.editable)),body.fields,now);
    const initialVisitFields=formValues(schema.filter(field=>field.entity==='visit'&&field.path!=='encounter.arrived_at'),body.visitFields,now);
    const visitPlace=body.visitPlace??(c.var.actor.role==='asha'?'village':'hospital');
    if(!initialFields||!initialVisitFields||!['hospital','home','village','other'].includes(visitPlace))return c.json({error:'INVALID_FIELD'},422);
    const key=c.req.header('idempotency-key')!;
    const digest=createHash('sha256').update([c.var.actor.userId,key].join(':')).digest('hex');
    const newId=[digest.slice(0,8),digest.slice(8,12),'4'+digest.slice(13,16),'8'+digest.slice(17,20),digest.slice(20,32)].join('-');
    const alias=typeof body.alias==='string'?body.alias.trim():'';
    if(body.patientId ? !uuid.test(body.patientId) || alias : alias.length<2 || alias.length>100)return c.json({error:'INVALID_PATIENT'},422);
    if(c.var.actor.role==='asha' && (body.kind!=='antenatal'||!body.patientId))return c.json({error:'INVALID_PATIENT'},422);
    if(body.validateComplete===true || c.var.actor.role==='asha'){
      const profile=body.patientId?await c.var.repo.getPatient(c.var.actor,body.patientId):null;
      if(!profile||(c.var.actor.role==='asha' && profile.patient.sex==='male'))return c.json({error:'INVALID_PATIENT'},422);
      const proposed:Record<string,unknown>={patient:{...profile.patient.registration,patient_number:profile.patient.patientNumber}};
      for(const [path,value] of Object.entries({...initialFields,...initialVisitFields}))setPath(proposed,path,value);
      setPath(proposed,'encounter.arrived_at',arrivedAt);
      const supplied={...initialFields,...initialVisitFields};
      const invalid=schema.filter(f=>Object.hasOwn(supplied,f.path) && fieldProblem(f,proposed,arrivedAt));
      if(invalid.length)return c.json({error:'INVALID_FIELD',fields:invalid.map(f=>f.path)},422);
      const gaps=evaluate(proposed as CaseData,loadClinicalRules(body.kind)).findings.filter(finding=>finding.severity==='block');
      if(gaps.length)return c.json({error:'REQUIRED_FIELDS',fields:gaps.flatMap(finding=>finding.missing)},422);
    }
    if(alias) {
      const matches=await c.var.repo.searchPatientPage(c.var.actor,alias,null);
      if(matches.items.some(p=>p.id!==newId && p.displayName.toLowerCase()===alias.toLowerCase()))return c.json({error:'MATCH_EXISTS'},409);
    }
    const pregnancyRef=typeof body.pregnancyRef==='string'?body.pregnancyRef.trim():'';
    if(pregnancyRef.length>100 || (pregnancyRef && body.kind!=='antenatal'))return c.json({error:'INVALID_FIELD'},422);
    const dictated=dictatedValues(body.dictatedFields,{...initialFields,...initialVisitFields,'encounter.arrived_at':arrivedAt});
    const result=await c.var.repo.createCaseIdempotent(c.var.actor,body.patientId||newId,{
      ...(alias?{newPatientName:alias}:{}),...(pregnancyRef?{pregnancyRef}:{}),caseType:body.kind,arrivedAt,visitPlace,
      initialFields,initialVisitFields,voiceResolutions:draftResolutions(body.voiceResolutions,{...initialFields,...initialVisitFields}),dictatedFields:dictated,dictatedQuotes:captureQuotes(body.dictatedQuotes,dictated),mlcNumber:(body.kind==='antenatal'?'ANC-':'MLC-')+digest.slice(0,16),workflowVersion:'1.0.0',
    },key);
    return c.json({data:result.case},result.replayed?200:201);
  });
  app.get('/:id',async c=>{
    const id=c.req.param('id');
    const item=uuid.test(id)?await c.var.repo.getCase(c.var.actor,id):null;
    if(!item)return c.json({error:'NOT_FOUND'},404);
    const rule=loadClinicalRules(item.case.caseType);
    const patient=await c.var.repo.getPatient(c.var.actor,item.case.patientId);
    return c.json({data:{head:item.timeline.at(-1)?.audit.hash,record:item.case,patientName:patient?.patient.displayName,fields:withDictatedValues(getFormFields(rule,item.case.details),item,item.case.visits?.at(-1)?.id,item.case.details),
      conditionalFields:withDictatedValues(getFormFields(rule).filter(field=>field.when),item,item.case.visits?.at(-1)?.id,item.case.details),
      gaps:evaluate(item.case.details as CaseData,rule).findings.filter(f=>f.severity==='block').map(f=>({question:f.gap_question,paths:f.missing})),
      activity:item.timeline.map(e=>({at:e.occurredAt,type:e.type,path:e.payload['field'],source:e.payload['source']??(e.payload['evidence_quote']?'voice':'record')}))}});
  });
  // F38: a case holds many visits; a new visit becomes the current one for later field writes.
  app.post('/:id/visits',async c=>{
    const id=c.req.param('id');
    if(!uuid.test(id))return c.json({error:'NOT_FOUND'},404);
    const body=await c.req.json();
    const place=body?.place ?? 'hospital';
    if(!['hospital','home','village','other'].includes(place))return c.json({error:'INVALID_REQUEST'},422);
    const arrivedAt=clinicalInstant(body?.arrivedAt,now());
    if(!arrivedAt)return c.json({error:'INVALID_TIME'},422);
    const item=await c.var.repo.getCase(c.var.actor,id);
    if(!item)return c.json({error:'NOT_FOUND'},404);
    const fields=formValues(getFormFields(loadClinicalRules(item.case.caseType)).filter(field=>field.entity==='visit'),body?.fields,now);
    if(!fields)return c.json({error:'INVALID_FIELD'},422);
    const proposed:Record<string,unknown>={};
    for(const [path,value] of Object.entries(fields))setPath(proposed,path,value);
    if(getFormFields(loadClinicalRules(item.case.caseType)).some(f=>Object.hasOwn(fields,f.path) && fieldProblem(f,proposed,arrivedAt)))return c.json({error:'INVALID_FIELD'},422);
    const dictated=dictatedValues(body.dictatedFields,{...fields,'encounter.arrived_at':arrivedAt});
    const result=await c.var.repo.addVisitIdempotent(c.var.actor,id,{arrivedAt,place,fields,voiceResolutions:draftResolutions(body.voiceResolutions,fields),dictatedFields:dictated,dictatedQuotes:captureQuotes(body.dictatedQuotes,dictated)},c.req.header('idempotency-key')!);
    return c.json({data:result.case},result.replayed?200:201);
  });
  app.get('/:id/visits/:visitId',async c=>{
    const id=c.req.param('id'),visitId=c.req.param('visitId');
    if(!uuid.test(id)||!uuid.test(visitId))return c.json({error:'NOT_FOUND'},404);
    const item=await c.var.repo.getCase(c.var.actor,id);
    const visit=item?await c.var.repo.getCaseVisit(c.var.actor,id,visitId):null;
    if(!item||!visit)return c.json({error:'NOT_FOUND'},404);
    const fields=getFormFields(loadClinicalRules(item.case.caseType)).filter(field=>field.entity==='visit');
    return c.json({data:{visit:visit.visit,details:visit.details,fields:withDictatedValues(fields,item,visitId,visit.details)}});
  });
  app.patch('/:id/visits/:visitId',async c=>{
    const id=c.req.param('id'),visitId=c.req.param('visitId');
    if(!uuid.test(id)||!uuid.test(visitId))return c.json({error:'NOT_FOUND'},404);
    const body=await c.req.json();
    const arrivedAt=clinicalInstant(body?.arrivedAt,now());
    if(body?.confirmed!==true||!arrivedAt||!['hospital','home','village','other'].includes(body?.place))return c.json({error:'INVALID_REQUEST'},422);
    const visit=await c.var.repo.updateVisit(c.var.actor,id,visitId,{arrivedAt,place:body.place,occurredAt:now()});
    return visit?c.json({data:visit}):c.json({error:'NOT_FOUND'},404);
  });
  app.post('/:id/visits/:visitId/fields',async c=>{
    const id=c.req.param('id'),visitId=c.req.param('visitId');
    if(!uuid.test(id)||!uuid.test(visitId))return c.json({error:'NOT_FOUND'},404);
    const item=await c.var.repo.getCase(c.var.actor,id);
    const visit=item?await c.var.repo.getCaseVisit(c.var.actor,id,visitId):null;
    if(!item||!visit)return c.json({error:'NOT_FOUND'},404);
    const body=await c.req.json();
    const field=getFormFields(loadClinicalRules(item.case.caseType)).find(candidate=>candidate.entity==='visit'&&candidate.editable&&candidate.path===body?.path);
    if(!field||body.confirmed!==true||!('previous' in body)||!('value' in body)||JSON.stringify(body.value).length>20000)return c.json({error:'INVALID_FIELD'},422);
    let value=body.value;
    if(field.type==='time'&&value!==null){value=clinicalInstant(value,now());if(!value)return c.json({error:'INVALID_TIME'},422);}
    if(!validFormValue(field,value))return c.json({error:'INVALID_FIELD'},422);
    const proposed=structuredClone(visit.details) as Record<string,unknown>;
    setPath(proposed,field.path,value);
    if(value!==null && fieldProblem(field,proposed))return c.json({error:'INVALID_FIELD'},422);
    const approved=resolution(body.voiceResolution,body.value);
    const previousVoice=withDictatedValues([field],item,visitId,visit.details)[0]?.dictated;
    if(previousVoice && canonicalize(value)!==canonicalize(previousVoice.value) &&
       (!approved || canonicalize(approved.original)!==canonicalize(previousVoice.value)))return c.json({error:'VOICE_CONFLICT'},409);
    await c.var.repo.confirmCaseFieldIdempotent(c.var.actor,id,{visitId,fieldPath:field.path,value,source:body.dictated===true?'voice_form':'manual',...(approved?{voiceResolution:approved}:{}),previous:body.previous,evidenceQuote:body.dictated===true && typeof body.quote==='string'?body.quote.slice(0,4100):'',occurredAt:now()},c.req.header('idempotency-key')!);
    return c.json({saved:true});
  });
  app.post('/:id/fields',async c=>{
    const id=c.req.param('id');
    const item=uuid.test(id)?await c.var.repo.getCase(c.var.actor,id):null;
    if(!item)return c.json({error:'NOT_FOUND'},404);
    const body=await c.req.json();
    const field=getFormFields(loadClinicalRules(item.case.caseType),item.case.details).find(f=>f.editable && f.path===body?.path);
    if(!field || body.confirmed!==true || !('previous' in body) || !('value' in body) || JSON.stringify(body.value).length>20000)return c.json({error:'INVALID_FIELD'},422);
    let value=body.value;
    if(field.type==='time' && value!==null){value=clinicalInstant(value,now());if(!value)return c.json({error:'INVALID_TIME'},422);}
    if(!validFormValue(field,value))return c.json({error:'INVALID_FIELD'},422);
    const proposed=structuredClone(item.case.details) as Record<string,unknown>;
    setPath(proposed,field.path,value);
    if(value!==null && fieldProblem(field,proposed))return c.json({error:'INVALID_FIELD'},422);
    const approved=resolution(body.voiceResolution,body.value);
    const previousVoice=withDictatedValues([field],item,item.case.visits?.at(-1)?.id,item.case.details)[0]?.dictated;
    if(previousVoice && canonicalize(value)!==canonicalize(previousVoice.value) &&
       (!approved || canonicalize(approved.original)!==canonicalize(previousVoice.value)))return c.json({error:'VOICE_CONFLICT'},409);
    await c.var.repo.confirmCaseFieldIdempotent(c.var.actor,id,{fieldPath:field.path,value,source:body.dictated===true?'voice_form':'manual',...(approved?{voiceResolution:approved}:{}),previous:body.previous,evidenceQuote:body.dictated===true && typeof body.quote==='string'?body.quote.slice(0,4100):'',occurredAt:now()},c.req.header('idempotency-key')!);
    return c.json({saved:true});
  });
  app.post('/:id/finalise',async c=>{
    const id=c.req.param('id');
    const body=await c.req.json();
    if(!uuid.test(id) || body?.confirmed!==true || typeof body.head!=='string' || !/^[a-f0-9]{64}$/.test(body.head))return c.json({error:'INVALID_REQUEST'},422);
    return c.json({data:await c.var.repo.finaliseReport(c.var.actor,id,now(),undefined,body.head)});
  });
  return app;
}
