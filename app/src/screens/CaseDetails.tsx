import {useEffect,useMemo,useState,type FormEvent} from 'react';

import {getPath,isFilled} from '../../../src/engine/rules.ts';
import type {FormField} from '../../../server/records/formFields.ts';
import type {CaseSummary,CaseVisit,PatientRecord,VisitPlace} from '../../../server/records/types.ts';
import {workspaceFetch as fetch} from '../data/workspace.ts';
import {FormFieldInput,ValidationNotice} from './RecordForms.tsx';
import {CaptureMarker,capturedValue,type CaptureItem} from '../components/VoiceCapture.tsx';
import {VoiceDraft} from '../components/VoiceDraft.tsx';
import {useFieldReview} from '../data/fieldReview.ts';
import {reassessmentPath} from '../../../server/records/formFields.ts';
import type {LaterReading} from './RecordForms.tsx';
import {fieldIssues} from '../data/recordValidation.ts';
import jsonLogic from 'json-logic-js';
import {visitTabs} from '../data/visitTabs.ts';
import './caseDetails.css';

type Copy=Record<string,string>;
type CaseTab='overview'|'information'|'visits'|'review';
type VisitTab=typeof visitTabs[number];
type VisitMode='view'|'new'|'edit';
interface CaseDetailPayload {readonly head:string;readonly record:CaseSummary;readonly patientName:string;readonly fields:readonly FormField[];readonly gaps:readonly {readonly question:string;readonly paths:readonly string[]}[];readonly activity:readonly {readonly at:string;readonly type:string;readonly path?:string;readonly source:string}[]}
interface VisitDetailPayload {readonly visit:CaseVisit;readonly details:Readonly<Record<string,unknown>>;readonly fields:readonly FormField[]}
interface VisitChange {readonly value:unknown;readonly previous:unknown;readonly key:string}

const dateTime=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
const caseTabs:readonly CaseTab[]=['overview','information','visits','review'];


function initials(name:string):string {const words=name.trim().split(/\s+/).filter(Boolean);return [words[0],words.at(-1)].filter(Boolean).map(word=>Array.from(word!)[0]?.toLocaleUpperCase()).join('');}
function localDateTimeValue(value:Date|string=new Date()):string {const date=value instanceof Date?value:new Date(value);const local=new Date(date.getTime()-date.getTimezoneOffset()*60000);return local.toISOString().slice(0,16);}
function setFieldValue(tree:Readonly<Record<string,unknown>>,path:string,value:unknown):Record<string,unknown>{const next=structuredClone(tree) as Record<string,unknown>;const parts=path.split('.');let owner=next;for(const part of parts.slice(0,-1)){const child=owner[part];if(!child||typeof child!=='object'||Array.isArray(child))owner[part]={};owner=owner[part] as Record<string,unknown>;}owner[parts.at(-1)!]=value;return next;}
async function request<T>(url:string,init?:RequestInit):Promise<T>{const response=await fetch(url,{cache:'no-store',...init});const payload=await response.json().catch(()=>({})) as {data?:T;error?:string};if(!response.ok||payload.data===undefined)throw new Error(payload.error??'UNAVAILABLE');return payload.data;}

function display(value:unknown,field:FormField,copy:Copy):string {
  if(!isFilled(value))return copy['formBlank']??'—';
  if(field.type==='time'&&typeof value==='string'&&Number.isFinite(Date.parse(value)))return dateTime.format(new Date(value));
  if(Array.isArray(value))return value.map((row,index)=>{if(row===null||typeof row!=='object'||Array.isArray(row))return String(row);const values=Object.entries(row).filter(([,item])=>isFilled(item)).map(([key,item])=>`${copy['formCol_'+key]??key.replaceAll('_',' ')}: ${typeof item==='string'&&Number.isFinite(Date.parse(item))?dateTime.format(new Date(item)):String(item)}`);return `${index+1}. ${values.join(' · ')}`;}).join('  |  ');
  if(value!==null&&typeof value==='object')return Object.entries(value).filter(([,item])=>isFilled(item)).map(([key,item])=>`${key.replaceAll('_',' ')}: ${String(item)}`).join(' · ');
  return copy['formOption_'+String(value)]??String(value);
}

function FieldRows({fields,details,copy}:{readonly fields:readonly FormField[];readonly details:Readonly<Record<string,unknown>>;readonly copy:Copy}){
  if(!fields.length)return <p className="case-details-empty">{copy['caseNoRecordedInformation']??'No information has been recorded in this section yet.'}</p>;
  return <dl className="case-details-fields">{fields.map(field=>{const value=getPath(details,field.path);return <div key={field.path} tabIndex={-1} data-clinical-path={field.path}><dt>{copy['field_'+field.path]??field.label}</dt><dd data-empty={!isFilled(value)}>{display(value,field,copy)}</dd></div>;})}</dl>;
}
function SectionHeading({eyebrow,title,count}:{readonly eyebrow:string;readonly title:string;readonly count?:string}){return <header className="case-details-section-head"><div><span>{eyebrow}</span><h2>{title}</h2></div>{count&&<strong>{count}</strong>}</header>;}

function fieldsForVisitTab(fields:readonly FormField[],tab:VisitTab):readonly FormField[]{return fields.filter(field=>{
  if(tab==='overview')return field.path!=='encounter.arrived_at'&&(field.group==='registration'||field.group==='visit');
  if(tab==='observations')return field.group==='findings'&&field.path!=='wounds';
  if(tab==='injuries')return field.path==='wounds';
  if(tab==='treatment')return field.group==='followup';
  if(tab==='evidence')return field.group==='evidence'||field.path.startsWith('evidence_items.');
  return field.group==='doses'||field.path==='maternal.doses';
});}

export function CaseDetails({id,copy,onEdit}:{readonly id:string;readonly copy:Copy;readonly onEdit:()=>void}){
  const [data,setData]=useState<CaseDetailPayload|null>(null),[schemaFields,setSchemaFields]=useState<readonly FormField[]>([]);
  const [profileImageUrl,setProfileImageUrl]=useState<string|null>(null),[failed,setFailed]=useState(false),[attempt,retry]=useState(0);
  const [finalising,setFinalising]=useState(false),[finaliseError,setFinaliseError]=useState('');
  const requestedTabs=new URLSearchParams(window.location.hash.split('?')[1]);
  const [activeTab,setActiveTab]=useState<CaseTab>(()=>caseTabs.find(tab=>tab===requestedTabs.get('tab'))??'overview'),[selectedVisitId,setSelectedVisitId]=useState('');
  const [visitData,setVisitData]=useState<VisitDetailPayload|null>(null),[visitFailed,setVisitFailed]=useState(false),[visitAttempt,retryVisit]=useState(0);
  const [activeVisitTab,setActiveVisitTab]=useState<VisitTab>(()=>visitTabs.find(tab=>tab===requestedTabs.get('visitTab'))??'overview'),[visitMode,setVisitMode]=useState<VisitMode>('view');
  const [visitTime,setVisitTime]=useState(localDateTimeValue),[visitPlace,setVisitPlace]=useState<VisitPlace>('hospital');
  const [newVisitDetails,setNewVisitDetails]=useState<Record<string,unknown>>({});
  const [visitChanges,setVisitChanges]=useState<Record<string,VisitChange>>({}),[savingVisit,setSavingVisit]=useState(false),[visitSaveError,setVisitSaveError]=useState('');

  useEffect(()=>{
    const controller=new AbortController();setData(null);setProfileImageUrl(null);setFailed(false);
    void request<CaseDetailPayload>('/api/v1/forms/'+encodeURIComponent(id),{signal:controller.signal}).then(async payload=>{
      const [patientResult,schemaResult]=await Promise.allSettled([
        request<PatientRecord>('/api/v1/patients/'+encodeURIComponent(payload.record.patientId),{signal:controller.signal}),
        request<{kind:string;fields:FormField[]}>('/api/v1/forms/schemas/'+encodeURIComponent(payload.record.caseType),{signal:controller.signal}),
      ]);
      if(controller.signal.aborted)return;
      setData(payload);setProfileImageUrl(patientResult.status==='fulfilled'?patientResult.value.patient.profileImageUrl:null);
      setSchemaFields(schemaResult.status==='fulfilled'?schemaResult.value.fields:payload.fields);
      setSelectedVisitId(current=>payload.record.visits?.some(visit=>visit.id===current)?current:(payload.record.visits?.at(-1)?.id??''));
    }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return()=>controller.abort();
  },[id,attempt]);

  useEffect(()=>{
    if(!selectedVisitId){setVisitData(null);setVisitFailed(false);return;}
    const controller=new AbortController();setVisitData(null);setVisitFailed(false);
    void request<VisitDetailPayload>(`/api/v1/forms/${encodeURIComponent(id)}/visits/${encodeURIComponent(selectedVisitId)}`,{signal:controller.signal})
      .then(payload=>{if(!controller.signal.aborted)setVisitData(payload);}).catch(()=>{if(!controller.signal.aborted)setVisitFailed(true);});
    return()=>controller.abort();
  },[id,selectedVisitId,visitAttempt]);

  const fieldGroups=useMemo(()=>{
    const caseFields=(data?.fields??[]).filter(f=>f.entity==='case'&&f.path!=='patient.patient_number');
    return {caseFields,information:caseFields};
  },[data]);
  const visitSchema=useMemo(()=>(schemaFields.length?schemaFields:data?.fields??[]).filter(field=>field.entity==='visit'&&field.editable&&field.path!=='encounter.arrived_at'),[schemaFields,data]);

  const review=useFieldReview(id+'/'+visitMode+'/'+(visitMode==='new'?'draft':selectedVisitId));
  if(failed)return <p role="alert">{copy['formError_UNAVAILABLE']} <button onClick={()=>retry(value=>value+1)}>{copy['reportsRetry']}</button></p>;
  if(!data)return <p role="status">{copy['reportsLoading']}</p>;
  const {record}=data;const visits=record.visits??[];const arrival=visits[0]?.arrivedAt??record.createdAt;
  const normalizedStatus=record.status==='in_review'?'review':record.status==='finalised'?'ready':record.status;
  const finalised=record.status==='finalised'||record.status==='closed';
  const reportHref='#reports?id='+encodeURIComponent(id);
  async function finalise(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!data?.head || finalised || finalising || data.gaps.length || visitMode!=='view')return;
    const form=event.currentTarget;
    setFinalising(true);setFinaliseError('');
    try{
      await request('/api/v1/forms/'+encodeURIComponent(id)+'/finalise',{
        method:'POST',headers:{'content-type':'application/json','idempotency-key':crypto.randomUUID()},
        body:JSON.stringify({head:data.head,confirmed:true}),
      });
      form.dispatchEvent(new CustomEvent('antara-save-result',{detail:true}));
      if(form.isConnected)window.location.hash=reportHref;
    }catch(reason){
      setFinaliseError(reason instanceof Error?reason.message:'UNAVAILABLE');
      form.dispatchEvent(new CustomEvent('antara-save-result',{detail:false}));
    }finally{setFinalising(false);}
  }
  const filled=(fields:readonly FormField[],details:Readonly<Record<string,unknown>>=record.details)=>fields.filter(field=>isFilled(getPath(details,field.path)));

  let visitDraft:Readonly<Record<string,unknown>>=visitData?.details??{};
  if(visitMode==='new'){
    visitDraft=record.details;
    for(const field of visitSchema)visitDraft=setFieldValue(visitDraft,field.path,getPath(newVisitDetails,field.path)??null);
  }else{
    for(const [path,change] of Object.entries(visitChanges))visitDraft=setFieldValue(visitDraft,path,change.value);
  }
  const applicableVisit=(visitMode==='edit'&&visitData?visitData.fields.filter(field=>field.editable&&field.path!=='encounter.arrived_at'):visitSchema).filter(field=>!field.when||jsonLogic.apply(field.when as never,visitDraft));
  const arrivalField=(visitMode==='edit'?visitData?.fields:schemaFields)?.find(f=>f.path==='encounter.arrived_at');
  const editorFields=[...(arrivalField?[arrivalField]:[]),...applicableVisit];
  const visitIssues=[...fieldIssues(applicableVisit,visitDraft,visitTime),...review.issues(editorFields)];
  if(!visitTime||!Number.isFinite(Date.parse(visitTime)))visitIssues.unshift('Enter a valid arrival date and time.');

  function selectVisit(visitId:string){setSelectedVisitId(visitId);setActiveVisitTab('overview');setVisitMode('view');setVisitChanges({});setVisitSaveError('');}
  function beginNewVisit(){if(visitMode==='new')return;setVisitMode('new');setVisitTime(localDateTimeValue());setVisitPlace('hospital');setNewVisitDetails({});setVisitSaveError('');}
  function beginEditVisit(){if(!visitData)return;setVisitMode('edit');setVisitTime(localDateTimeValue(visitData.visit.arrivedAt));setVisitPlace(visitData.visit.place);setVisitChanges({});setVisitSaveError('');}
  function editVisitField(field:FormField,value:unknown){if(!visitData)return;setVisitChanges(current=>({...current,[field.path]:{value,previous:current[field.path]?.previous??getPath(visitData.details,field.path)??null,key:current[field.path]?.key??crypto.randomUUID()}}));}

  function writeVisitField(field:FormField,value:unknown){
    if(field.path==='encounter.arrived_at')setVisitTime(typeof value==='string'?(value.endsWith('Z')?localDateTimeValue(value):value):'');
    if(visitMode==='edit')editVisitField(field,value);
    else setNewVisitDetails(current=>setFieldValue(current,field.path,value));
  }
  function later(row:LaterReading){
    const rows=[...(getPath(visitDraft,reassessmentPath) as LaterReading[]??[]),row];
    if(visitMode==='new')setNewVisitDetails(current=>setFieldValue(current,reassessmentPath,rows));
    else {
      const field=applicableVisit.find(f=>f.path===reassessmentPath);
      if(field)editVisitField(field,rows);
    }
  }

  async function addVisit(event:FormEvent<HTMLFormElement>):Promise<void>{
    event.preventDefault();if(visitIssues.length)return;setSavingVisit(true);setVisitSaveError('');
    try{
      const fields=Object.fromEntries(applicableVisit.map(field=>[field.path,getPath(newVisitDetails,field.path)]).filter(([,value])=>isFilled(value)));
      const before=new Set(visits.map(visit=>visit.id));
      const updated=await request<CaseSummary>(`/api/v1/forms/${encodeURIComponent(id)}/visits`,{method:'POST',headers:{'content-type':'application/json','idempotency-key':crypto.randomUUID()},body:JSON.stringify({arrivedAt:new Date(visitTime).toISOString(),place:visitPlace,fields,voiceResolutions:review.resolutions(),dictatedFields:review.dictatedValues(),dictatedQuotes:review.quotes()})});
      retry(value=>value+1);const added=updated.visits?.find(visit=>!before.has(visit.id));
      if(added){setSelectedVisitId(added.id);setActiveVisitTab('overview');}setVisitMode('view');retryVisit(value=>value+1);
    }catch(reason){setVisitSaveError(reason instanceof Error?reason.message:'UNAVAILABLE');}finally{setSavingVisit(false);}
  }

  async function saveVisit():Promise<void>{
    if(!visitData||visitIssues.length)return;setSavingVisit(true);setVisitSaveError('');
    try{
      const orderedChanges=Object.entries(visitChanges).sort(([left],[right])=>Number(right==='evidence_items.inventory')-Number(left==='evidence_items.inventory'));
      for(const [path,change] of orderedChanges)await request<{saved:true}>(`/api/v1/forms/${encodeURIComponent(id)}/visits/${encodeURIComponent(visitData.visit.id)}/fields`,{method:'POST',headers:{'content-type':'application/json','idempotency-key':change.key},body:JSON.stringify({path,previous:change.previous,value:change.value,confirmed:true,voiceResolution:review.receipt(path),dictated:review.dictatedValues()[path]!==undefined,quote:review.quotes()[path]})});
      await request<VisitDetailPayload>(`/api/v1/forms/${encodeURIComponent(id)}/visits/${encodeURIComponent(visitData.visit.id)}`,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({arrivedAt:new Date(visitTime).toISOString(),place:visitPlace,confirmed:true})});
      setVisitMode('view');setVisitChanges({});retry(value=>value+1);retryVisit(value=>value+1);
    }catch(reason){setVisitSaveError(reason instanceof Error?reason.message:'UNAVAILABLE');}finally{setSavingVisit(false);}
  }

  const visitNumber=visitMode==='new'?visits.length+1:visits.findIndex(v=>v.id===selectedVisitId)+1;
  const targetVisit=visitNumber?'Visit '+visitNumber+(visitMode==='new'?' · New visit':' · '+dateTime.format(new Date(visits[visitNumber-1]!.arrivedAt))):record.mlcNumber;
  const savedFields=[...fieldGroups.information,...(visitData?.visit.id===selectedVisitId?visitData.fields:[])];
  const marked=savedFields.filter(f=>f.dictated);
  const savedItems:CaptureItem[]=marked.map<CaptureItem>(f=>({path:f.path,label:copy['field_'+f.path]??f.label,
    value:capturedValue(f,f.dictated!.value),quote:f.dictated!.quote??'',order:f.dictated!.order??0,state:'Saved'})).sort((a,b)=>b.order-a.order);
  const currentVisit=selectedVisitId===visits.at(-1)?.id;
  const nextGap=currentVisit?data.gaps[0]:undefined;
  function reveal(path:string){
    const tab=path==='encounter.arrived_at'?'overview':visitTabs.find(tab=>fieldsForVisitTab(visitMode==='view'?savedFields.filter(f=>f.entity==='visit'):applicableVisit,tab).some(f=>f.path===path));
    if(tab){setActiveTab('visits');setActiveVisitTab(tab);}else setActiveTab('information');
  }
  const renderNewVisit=()=>{
    const clinical=applicableVisit.filter(field=>field.group==='findings'||field.path==='wounds');
    const care=applicableVisit.filter(field=>field.group==='followup'||field.group==='evidence'||field.group==='doses'||field.path.startsWith('evidence_items.'));
    const excluded=new Set([...clinical,...care].map(field=>field.path));const details=applicableVisit.filter(field=>!excluded.has(field.path));
    const fieldSection=(title:string,hint:string,fields:readonly FormField[])=><section className="patient-wizard-step"><header><h3>{title}</h3><p>{hint}</p></header><fieldset className="record-wizard-fields" disabled={savingVisit}>{fields.map(field=><FormFieldInput key={field.path} field={field} review={review} onLater={later} arrival={visitTime} value={getPath(newVisitDetails,field.path)} change={value=>setNewVisitDetails(current=>setFieldValue(current,field.path,value))} copy={copy}/>)}</fieldset></section>;
    return <form className="visit-inline-wizard patient-registration-wizard record-form-single" onSubmit={event=>void addVisit(event)}>
      <section className="patient-wizard-step"><header><h3>{copy['caseVisitStepDetails']??'Visit details'}</h3><p>{copy['caseVisitDetailsHint']??'Record when and where this visit took place.'}</p></header><div className="wizard-two-columns">{arrivalField&&<FormFieldInput field={arrivalField} review={review} value={visitTime} copy={copy} change={v=>writeVisitField(arrivalField,v)}/>}<label>{copy['caseVisitPlace']??'Visit place'}<select value={visitPlace} onChange={event=>setVisitPlace(event.target.value as VisitPlace)}>{(['hospital','home','village','other'] as const).map(place=><option key={place} value={place}>{copy['caseVisitPlace_'+place]??place}</option>)}</select></label></div><fieldset className="record-wizard-fields" disabled={savingVisit}>{details.map(field=><FormFieldInput key={field.path} field={field} review={review} onLater={later} arrival={visitTime} value={getPath(newVisitDetails,field.path)} change={value=>setNewVisitDetails(current=>setFieldValue(current,field.path,value))} copy={copy}/>)}</fieldset></section>
      {fieldSection(copy['caseVisitStepClinical']??'Clinical findings',copy['caseVisitClinicalHint']??'Only information collected during this visit belongs here.',clinical)}
      {fieldSection(copy['caseVisitStepCare']??'Care and evidence',copy['caseVisitCareHint']??'Record treatment, follow-up, evidence and doses for this visit.',care)}
      {visitSaveError&&<p className="wizard-error" role="alert">{copy['caseAddVisitFailed']??'The visit could not be saved.'}</p>}
      <ValidationNotice issues={visitIssues}/>
      <footer className="visit-form-actions"><button type="button" onClick={()=>setVisitMode('view')}>{copy['cancel']??'Cancel'}</button><button type="submit" className="form-primary" disabled={savingVisit||!!visitIssues.length}>{savingVisit?(copy['saving']??'Saving…'):(copy['caseSaveVisit']??'Save visit')}</button></footer>
    </form>;
  };

  const renderVisitRecord=()=>{
    if(visitMode==='new')return renderNewVisit();
    if(!selectedVisitId&&finalised)return <p className="case-details-empty">{copy['caseNoVisits']}</p>;
    if(!selectedVisitId)return <div className="case-visit-empty"><h2>{copy['caseNoVisitsTitle']??'No visits yet'}</h2><p>{copy['caseNoVisits']??'No visits have been recorded for this case.'}</p><button type="button" className="form-primary" onClick={beginNewVisit}>+ {copy['caseAddVisit']??'Add visit'}</button></div>;
    if(visitFailed)return <p role="alert">{copy['formError_UNAVAILABLE']} <button type="button" onClick={()=>retryVisit(value=>value+1)}>{copy['reportsRetry']}</button></p>;
    if(!visitData)return <p role="status">{copy['reportsLoading']}</p>;
    const currentFields=fieldsForVisitTab(visitMode==='edit'?applicableVisit:visitData.fields,activeVisitTab);
    return <><header className="case-visit-record-head"><div><span>{copy['caseVisitRecord']??'Visit record'}</span><h2>{dateTime.format(new Date(visitData.visit.arrivedAt))}</h2></div><div><small>{copy['caseVisitPlace_'+visitData.visit.place]??visitData.visit.place}</small>{!finalised&&visitMode==='view'&&<button type="button" onClick={beginEditVisit}>{copy['caseEditVisit']??'Edit visit'}</button>}</div></header>
      <nav className="case-visit-tabs" role="tablist" aria-label={copy['caseVisitSections']??'Visit sections'}>{visitTabs.map(tab=><button key={tab} type="button" role="tab" aria-selected={activeVisitTab===tab} onClick={()=>setActiveVisitTab(tab)}>{copy['caseVisitTab_'+tab]??tab}</button>)}</nav>
      <div className="case-visit-panel" role="tabpanel">{visitMode==='edit'?<fieldset className="visit-edit-fields patient-registration-wizard" disabled={savingVisit}>{activeVisitTab==='overview'&&<div className="wizard-two-columns">{arrivalField&&<FormFieldInput field={arrivalField} review={review} value={visitTime} copy={copy} change={v=>writeVisitField(arrivalField,v)}/>}<label>{copy['caseVisitPlace']}<select value={visitPlace} onChange={event=>setVisitPlace(event.target.value as VisitPlace)}>{(['hospital','home','village','other'] as const).map(place=><option key={place} value={place}>{copy['caseVisitPlace_'+place]??place}</option>)}</select></label></div>}{currentFields.map(field=><FormFieldInput key={field.path} field={field} review={review} onLater={later} arrival={visitTime} value={getPath(visitDraft,field.path)} change={value=>editVisitField(field,value)} copy={copy}/>)}</fieldset>:<>{activeVisitTab==='overview'&&<dl className="case-visit-meta"><div data-clinical-path="encounter.arrived_at" tabIndex={-1}><dt>{copy['caseVisitArrival']}</dt><dd>{dateTime.format(new Date(visitData.visit.arrivedAt))}</dd></div><div><dt>{copy['caseVisitPlace']}</dt><dd>{copy['caseVisitPlace_'+visitData.visit.place]??visitData.visit.place}</dd></div></dl>}<FieldRows fields={currentFields} details={visitData.details} copy={copy}/></>}</div>
      {visitMode==='edit'&&<ValidationNotice issues={visitIssues}/>}
      {visitMode==='edit'&&<footer className="visit-form-actions"><button type="button" onClick={()=>{setVisitMode('view');setVisitChanges({});setVisitSaveError('');}}>{copy['formDiscard']??'Cancel'}</button><button type="button" className="form-primary" disabled={savingVisit||!!visitIssues.length} onClick={()=>void saveVisit()}>{savingVisit?(copy['saving']??'Saving…'):(copy['caseSaveChanges']??'Save changes')}</button>{visitSaveError&&<p className="wizard-error" role="alert">{copy['formError_'+visitSaveError]??copy['formError_UNAVAILABLE']}</p>}</footer>}</>;
  };

  const renderVisits=()=> <div className="case-visits-layout"><aside className="case-visit-list" aria-label={copy['caseVisits']??'Visits'}><header><div><span>{copy['caseVisitHistory']??'Visit history'}</span><strong>{visits.length}</strong></div>{!finalised&&<button type="button" onClick={beginNewVisit}><span aria-hidden="true">+</span>{copy['caseAddVisit']??'Add visit'}</button>}</header><div className="case-visit-items">{visits.map((visit,index)=><button key={visit.id} type="button" className="case-visit-item" aria-pressed={selectedVisitId===visit.id&&visitMode!=='new'} onClick={()=>selectVisit(visit.id)}><span>{copy['caseVisit']??'Visit'} {index+1}</span><strong>{dateTime.format(new Date(visit.arrivedAt))}</strong><small>{copy['caseVisitPlace_'+visit.place]??visit.place}</small></button>)}{!visits.length&&<p>{copy['caseNoVisits']??'No visits have been recorded for this case.'}</p>}</div></aside><section className="case-visit-record">{renderVisitRecord()}</section></div>;

  return <article className="case-details" data-open-record={id} data-report-reference={record.mlcNumber}><header className="case-details-page-head"><nav aria-label={copy['breadcrumbLabel']??'Breadcrumb'}><a href="#case-history">{copy['dashboardNavCases']}</a><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5"/></svg><span aria-current="page">{copy['caseDetails']??'Case details'}</span></nav><h1>{copy['caseDetails']??'Case details'}</h1></header>
    <nav className="case-details-tabs" role="tablist" aria-label={copy['caseDetailsSections']??'Case details sections'}>{caseTabs.map(tab=><button key={tab} type="button" role="tab" aria-selected={activeTab===tab} aria-controls={`case-tab-${tab}`} id={`case-tab-button-${tab}`} onClick={()=>setActiveTab(tab)}>{tab==='visits'?`${copy['caseTab_visits']??'Visits'} (${visits.length})`:(copy['caseTab_'+tab]??tab)}</button>)}</nav>
    <header className="case-details-hero"><div className="case-details-patient"><span className="case-details-avatar" aria-hidden="true">{profileImageUrl?<img src={profileImageUrl} alt=""/>:initials(data.patientName)}</span><div><h2><a href={'#patients?id='+record.patientId}>{data.patientName}</a></h2><p><strong>{record.mlcNumber}</strong><i aria-hidden="true"/>{copy['library_'+record.caseType]??record.caseType}<i aria-hidden="true"/>{dateTime.format(new Date(arrival))}</p></div></div><div className="case-details-actions"><span className="pd-status" data-status={normalizedStatus}>{copy['dashboardStatus_'+normalizedStatus]??record.status}</span>{finalised?<a href={reportHref}>{copy['readFullReport']}</a>:<><button className="case-details-edit" type="button" data-record-edit onClick={onEdit}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.8 3.7 16.3 7.2M4 16l3.2-.7 8.4-8.4a1.25 1.25 0 0 0 0-1.8l-.7-.7a1.25 1.25 0 0 0-1.8 0l-8.4 8.4L4 16Z"/></svg>{copy['editCase']??'Edit case'}</button>{activeTab!=='review'&&<button type="button" className="form-primary" onClick={()=>setActiveTab('review')}>Review case</button>}</>}</div></header>
    <section className="case-details-panel" role="tabpanel" id={`case-tab-${activeTab}`} aria-labelledby={`case-tab-button-${activeTab}`}>
      {(visitMode==='view'||activeTab!=='visits')&&<CaptureMarker
        summary={{scope:id+'/'+selectedVisitId,patient:data.patientName,visit:targetVisit,mode:'record',items:savedItems,
          question:nextGap?.question??'',nextPath:nextGap?.paths.find(path=>savedFields.some(f=>f.path===path))??''}} reveal={reveal}/>}
      {activeTab==='overview'&&<><SectionHeading eyebrow={copy['caseRecordedInformation']??'Recorded information'} title={copy['caseTab_overview']??'Case overview'}/><dl className="case-overview-grid"><div><dt>{copy['caseMlrNumber']??'MLR number'}</dt><dd>{record.mlcNumber}</dd></div><div><dt>{copy['caseType']??'Case type'}</dt><dd>{copy['library_'+record.caseType]??record.caseType}</dd></div><div><dt>{copy['responsibleOfficer']??'Responsible medical officer'}</dt><dd>{record.officerName??'—'}</dd></div><div><dt>{copy['caseStatus']??'Status'}</dt><dd>{copy['dashboardStatus_'+normalizedStatus]??record.status}</dd></div><div><dt>{copy['caseOpened']??'Case opened'}</dt><dd>{dateTime.format(new Date(record.createdAt))}</dd></div><div><dt>{copy['caseVisitCount']??'Visits'}</dt><dd>{visits.length}</dd></div></dl></>}
      {activeTab==='information'&&<><SectionHeading eyebrow={copy['caseRecordedInformation']??'Recorded information'} title={copy['caseTab_information']??'Case information'} count={`${filled(fieldGroups.information).length}/${fieldGroups.information.length}`}/><FieldRows fields={fieldGroups.information} details={record.details} copy={copy}/></>}
      {activeTab==='visits'&&<>{visitMode!=='view'&&<VoiceDraft patient={data.patientName} visit={targetVisit} reveal={reveal} kind={record.caseType} scope={id+'/'+visitMode+'/'+selectedVisitId} section={activeVisitTab} sectionFields={visitMode==='new'?editorFields:[...(activeVisitTab==='overview'&&arrivalField?[arrivalField]:[]),...fieldsForVisitTab(applicableVisit,activeVisitTab)]} fields={editorFields} details={visitMode==='new'?newVisitDetails:visitDraft} review={review} arrival={visitTime} change={writeVisitField}/>} {renderVisits()}</>}
      {activeTab==='review'&&<><SectionHeading eyebrow={copy['caseReviewSummary']??'Case summary'} title={copy['caseTab_review']??'Review'}/><section className="case-review-summary"><div><strong>{filled(fieldGroups.caseFields).length}</strong><span>{copy['caseRecordedFields']??'case fields recorded'}</span></div><div><strong>{visits.length}</strong><span>{copy['caseVisitsRecorded']??'visits recorded'}</span></div><div><strong>{data.gaps.length}</strong><span>{copy['caseOutstandingItems']??'outstanding items'}</span></div></section>{fieldGroups.caseFields.length>0&&<section className="case-review-section"><header><h2>{copy['caseLevelInformation']??'Case-level information'}</h2><span>{filled(fieldGroups.caseFields).length}</span></header><FieldRows fields={filled(fieldGroups.caseFields)} details={record.details} copy={copy}/></section>}</>}
      {activeTab==='review'&&!finalised&&<form id="case-finalisation-form" onSubmit={finalise}>
        <ValidationNotice issues={data.gaps.map(gap=>gap.question)}/>
        {visitMode!=='view'&&<p role="status">Save or cancel your visit changes before finalising the case.</p>}
        {finaliseError&&<p role="alert">{finaliseError==='CONFLICT'?'The case changed. Reload it and review the latest version.':copy['formError_'+finaliseError]??copy['formError_UNAVAILABLE']} <button type="button" onClick={()=>{setFinaliseError('');retry(value=>value+1);}}>Reload case</button></p>}
        <footer className="visit-form-actions"><button type="submit" className="form-primary" data-voice-action="finalise" disabled={finalising||!data.head||!!data.gaps.length||visitMode!=='view'}>
          {finalising?'Finalising…':'Finalise and open report'}
        </button></footer>
      </form>}
    </section></article>;
}
