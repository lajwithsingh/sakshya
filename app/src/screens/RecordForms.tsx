import { workspaceFetch as fetch, workspace } from '../data/workspace.ts';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { SideDrawer } from '../components/SideDrawer.tsx';
import { PatientRegistry } from './AdminScreen.tsx';
import jsonLogic from 'json-logic-js';
import { getPath, isFilled } from '../../../src/engine/rules.ts';
import type { FormField } from '../../../server/records/formFields.ts';
import {VoiceDraft} from '../components/VoiceDraft.tsx';
import {useFieldReview, readingText, type FieldReview} from '../data/fieldReview.ts';
import {reassessmentPath,validFormValue} from '../../../server/records/formFields.ts';
import {fieldIssues,fieldWarning} from '../data/recordValidation.ts';
import type { CaseSummary, VisitPlace } from '../../../server/records/types.ts';
import './caseDetails.css';

type Copy = Record<string,string>;
type VisitFormTab='overview'|'observations'|'injuries'|'treatment'|'evidence'|'doses';
const visitFormTabs:readonly VisitFormTab[]=['overview','observations','injuries','treatment','evidence','doses'];
type Patient = {id:string; displayName:string; patientNumber:string; profileImageUrl:string|null; sex:string;address?:string|null;registration?:Record<string,string>};
type Detail = {head:string;record:CaseSummary; patientName:string; fields:FormField[]; conditionalFields:FormField[]; gaps:{question:string;paths:string[]}[];
  activity:{at:string;type:string;path?:string;source:string}[]};
type Change = {value:unknown;previous:unknown;key:string};
type Changes = Record<string,Change>;
const kinds=['assault','road_traffic','poisoning','burns','sexual_violence','antenatal'];
const localTime=(value:unknown)=>typeof value==='string' && Number.isFinite(Date.parse(value))
  ? new Date(Date.parse(value)+330*60000).toISOString().slice(0,16):'';
const localDateTimeInput=()=>{const now=new Date();return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,16);};
async function api<T>(url:string,body?:unknown,key=crypto.randomUUID() as string,signal?:AbortSignal):Promise<T>{
  const response=await fetch('/api/v1/'+url,{cache:'no-store',...(signal?{signal}:{}),...(body===undefined?{}:{method:'POST',headers:{'content-type':'application/json','idempotency-key':key},body:JSON.stringify(body)})});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error??'UNAVAILABLE');
  return result.data;
}
function message(copy:Copy,error:unknown){return copy['formError_'+(error instanceof Error?error.message:'')]??copy['formError_UNAVAILABLE'];}
function setFieldValue(tree:Readonly<Record<string,unknown>>,path:string,value:unknown):Record<string,unknown>{
  const next=structuredClone(tree) as Record<string,unknown>;
  const parts=path.split('.');let owner=next;
  for(const part of parts.slice(0,-1)){const child=owner[part];if(!child||typeof child!=='object'||Array.isArray(child))owner[part]={};owner=owner[part] as Record<string,unknown>;}
  owner[parts.at(-1)!]=value;return next;
}
function activeFormFields(fields:readonly FormField[],details:Readonly<Record<string,unknown>>):FormField[]{
  return fields.filter(field=>!field.when||jsonLogic.apply(field.when as never,details));
}

function PatientMark({name,profileImageUrl}:{name:string;profileImageUrl?:string|null}){
  const words=name.trim().split(/\s+/);
  return <span className="form-avatar" aria-hidden="true">{profileImageUrl?<img src={profileImageUrl} alt=""/>:[...new Set([0,words.length-1])].map(i=>Array.from(words[i]??'')[0]).join('').toLocaleUpperCase()}</span>;
}

function personInitials(name:string):string{
  const words=name.trim().split(/\s+/).filter(Boolean);
  return [words[0],words.at(-1)].filter(Boolean).map(word=>Array.from(word!)[0]?.toLocaleUpperCase()).join('');
}

function display(value:unknown,field:FormField,copy:Copy):string{
  if(value==null)return copy['formBlank']??'—';
  if(field.type==='time')return localTime(value).replace('T',' ');
  if(Array.isArray(value))return value.map(row=>Object.entries(row).filter(([k,v])=>v!=null && field.columns?.includes(k)).map(([k,v])=>(copy['formCol_'+k]??k)+' '+v).join(', ')).join(' · ');
  return typeof value==='object'?JSON.stringify(value):String(value);
}
export function ValidationNotice({issues}:{issues:readonly string[]}){
  return issues.length?<div className="record-validation" role="status"><strong>Complete this section to continue</strong><ul>{issues.map((issue,index)=><li key={index}>{issue}</li>)}</ul></div>:null;
}
function SectionHeadingForForm({eyebrow,title}:{eyebrow:string;title:string}){
  return <header className="case-details-section-head"><div><span>{eyebrow}</span><h2>{title}</h2></div></header>;
}
type FieldProps={field:FormField;value:unknown;change:(value:unknown)=>void;copy:Copy};
export type LaterReading={field:string;reading:string;assessed_at:string};
export function FormFieldInput({field,value,change,copy,review,onLater,arrival}:FieldProps & {
  review?:FieldReview;onLater?:(reading:LaterReading)=>void;arrival?:string;
}){
  const [at,setAt]=useState('');
  const entry=review?.entryFor(field);
  if(field.path===reassessmentPath){
    return Array.isArray(value)&&value.length>0?<section><strong>Later assessments</strong><ul>{value.map((row,i)=><li key={i}>{localTime(row.assessed_at).replace('T',' ')} · {row.field} · {row.reading}</li>)}</ul></section>:null;
  }
  const accept=(chosen:unknown)=>{review?.resolve(field,chosen);change(chosen);setAt('');};
  const assessedAt=Date.parse(at+'+05:30');
  const arrived=arrival?Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(arrival)?arrival:arrival+'+05:30'):NaN;
  const warning=fieldWarning(field,setFieldValue({},field.path,value),arrival);
  return <div className="clinical-entry" data-conflict={entry?.pending||undefined} data-dictated={entry?.pending?readingText(entry.spoken):undefined} data-warning={warning||undefined}>
    <FieldControl field={field} value={value} change={next=>change(review?review.change(field,value,next):next)} copy={copy}/>
    {warning&&!entry?.pending&&<p className="field-warning" role="status">{warning}</p>}
    {(field.guidance||!!field.ruleReferences?.length)&&<details className="field-guidance"><summary>Field guidance</summary>
      {field.guidance?<><p>{field.guidance.meaning} {field.guidance.capture}</p><a href={field.guidance.reference.url} target="_blank" rel="noreferrer">{field.guidance.reference.title} · {field.guidance.reference.passage}</a></>
        :<><p>{field.question||field.label}</p>{field.ruleReferences?.map((ref,i)=><p key={i}><a href={ref.url} target="_blank" rel="noreferrer">{ref.title}{ref.pinpoint?' · '+ref.pinpoint:''}</a>{!ref.verified&&' · Citation awaiting review'}</p>)}</>}
    </details>}
    {entry?.pending&&<div className="field-conflict" role="alert"><strong>Which reading belongs to this assessment?</strong>
      <p>{field.label} · Dictated {readingText(entry.spoken)} · Form {readingText(value)}</p>
      <div><button type="button" data-resolution-number={typeof entry.spoken==='number'?entry.spoken:undefined} onClick={()=>accept(entry.spoken)}>Use dictated {readingText(entry.spoken)}</button>
      <button type="button" data-resolution-number={typeof value==='number'?value:undefined} disabled={!validFormValue(field,value)} onClick={()=>accept(value)}>Use form value {readingText(value)}</button></div>
      {field.entity==='visit'&&onLater&&value!=null&&<><label>Later assessment time (IST)<input type="datetime-local" value={at} onChange={e=>setAt(e.target.value)}/></label>
        <button type="button" disabled={!Number.isFinite(assessedAt)||assessedAt<=arrived||!validFormValue(field,value)} onClick={()=>{
          onLater({field:field.path,reading:readingText(value),assessed_at:new Date(assessedAt).toISOString()});
          accept(entry.spoken);
        }}>Record form value as a later assessment</button>
        <button type="button" disabled={!Number.isFinite(assessedAt)||assessedAt<=arrived||!validFormValue(field,entry.spoken)} onClick={()=>{
          onLater({field:field.path,reading:readingText(entry.spoken),assessed_at:new Date(assessedAt).toISOString()});
          accept(value);
        }}>Record dictated value as a later assessment</button></>}
    </div>}
  </div>;
}
function FieldControl({field:f,value,change,copy}:FieldProps){
  if(f.type==='rows'){
    const rows=Array.isArray(value)?value as Record<string,unknown>[]:[];
    const rowLabel=f.path==='wounds'?(copy['formWound']??'Injury'):f.path==='maternal.doses'?(copy['formDose']??'Dose'):(copy['formItem']??'Item');
    return <fieldset className="form-repeat" data-clinical-path={f.path}><legend>{f.label}{f.required?' (required)':''}</legend><small>{f.question}</small>
      {rows.map((r,i)=><div key={i} className="form-row"><header><strong>{rowLabel} {i+1}</strong>
        <button type="button" onClick={()=>change(rows.filter((_,j)=>j!==i))}>{copy['formRemove']}</button></header>
        {f.columns?.map(k=>{const numeric=k.endsWith('_cm')||k==='evidence_index';const inputType=k==='date'?'date':k.endsWith('_at')?'datetime-local':numeric?'number':'text';return <label key={k}>{copy['formCol_'+k]??k.replaceAll('_',' ')}<input type={inputType} step={numeric?'any':undefined} min={numeric?'0':undefined} value={String(r[k]??'')} onChange={e=>change(rows.map((row,j)=>i===j?{...row,[k]:numeric?(e.target.value===''?null:Number(e.target.value)):e.target.value}:row))}/></label>;})}</div>)}
      <button type="button" onClick={()=>change([...rows,{}])}>{copy[f.path==='wounds'?'formAddWound':f.path==='maternal.doses'?'formAddDose':'Add item']}</button></fieldset>;
  }
  const text=value==null?'':String(value);
  const longText=/(history|circumstances|symptoms|investigations|care_given|prior_care|requisition|procedure_decisions|clinical_reasoning|outcomes|preparedness|followup_plan|preserved_material)/.test(f.path);
  return <label className="form-field" data-clinical-path={f.path}><strong>{copy['field_'+f.path]??f.label}{f.required?' (required)':''}</strong>{f.question && <small>{f.question}</small>}
    {!f.editable?<output>{text||'—'}</output>:f.type==='choice'?<select value={text} onChange={e=>change(e.target.value||null)}><option value="">{copy['formSelect']}</option>
      {text && !f.options?.includes(text) && <option>{text}</option>}{f.options?.map(o=><option value={o} key={o}>{copy['formOption_'+o]??o}</option>)}</select>
      :f.type==='time'?<input type="datetime-local" value={text.includes('Z')||/[+-]\d\d:\d\d$/.test(text)?localTime(text):text} onChange={e=>change(e.target.value||null)}/>
      :f.type==='number'?<input type="number" min="0" max="100" step="any" value={text} onChange={e=>change(e.target.value===''?null:Number(e.target.value))}/>
      :longText?<textarea rows={3} maxLength={8000} value={text} onChange={e=>change(e.target.value||null)}/>
      :<input type="text" maxLength={8000} value={text} onChange={e=>change(e.target.value||null)}/>}</label>;
}

const noCount=()=>{};
/**
 * New case in the right-side drawer (F34). Step 1 saves or picks the patient, so the patient is in the
 * register before any case detail is entered; step 2 records the encounter and creates the draft case.
 */
export function NewCaseFlow({copy,patientId,initialKind,onCreated,onClose,onAddPatient,companion,page=false}:{copy:Copy;patientId?:string;initialKind?:string;onCreated:(caseId:string)=>void;onClose:()=>void;onAddPatient:()=>void;companion?:ReactNode;page?:boolean}){
  const [patient,setPatient]=useState<Patient|null>(null);
  const [kind,setKind]=useState(initialKind && kinds.includes(initialKind) && (workspace.role==='asha')===(initialKind==='antenatal') ? initialKind : workspace.role==='asha'?'antenatal':'assault');
  const [step,setStep]=useState(0),[fields,setFields]=useState<FormField[]>([]),[draft,setDraft]=useState<Record<string,unknown>>({});
  const [visitTime,setVisitTime]=useState(()=>workspace.role==='asha'?'':localDateTimeInput()),[visitPlace,setVisitPlace]=useState<VisitPlace>(workspace.role==='asha'?'village':'hospital');
  const [visitSection,setVisitSection]=useState<VisitFormTab>('overview');
  const [confirmed,setConfirmed]=useState(false),[loadingFields,setLoadingFields]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const key=useRef(crypto.randomUUID() as string);
  const review=useFieldReview(key.current+'/'+kind+'/'+(patient?.id??''));
  function later(row:LaterReading){setDraft(current=>setFieldValue(current,reassessmentPath,[...(getPath(current,reassessmentPath) as LaterReading[]??[]),row]));}
  const selectionRequest=useRef(0);
  async function choose(id:string){
    setBusy(true);setError('');
    const request=++selectionRequest.current;
    try{const record=await api<{patient:Patient}>('patients/'+encodeURIComponent(id));if(request!==selectionRequest.current)return;if(workspace.role==='asha'&&record.patient.sex==='male'){setError(copy['ashaPatientIneligible']??'This patient is not eligible for an ASHA visit.');return;}setPatient(record.patient);setStep(page&&workspace.role!=='asha'?0:1);}
    catch(e){if(request===selectionRequest.current)setError(message(copy,e)??'');}finally{if(request===selectionRequest.current)setBusy(false);}
  }
  useEffect(()=>{if(patientId)void choose(patientId);return ()=>{selectionRequest.current++;};},[patientId]);
  useEffect(()=>{const controller=new AbortController();setLoadingFields(true);setFields([]);setError('');setDraft({});setConfirmed(false);setVisitSection('overview');
    void api<{kind:string;fields:FormField[]}>('forms/schemas/'+kind,undefined,undefined,controller.signal).then(result=>{if(!controller.signal.aborted)setFields(result.fields);})
      .catch(reason=>{if(!controller.signal.aborted)setError(message(copy,reason)??'');}).finally(()=>{if(!controller.signal.aborted)setLoadingFields(false);});
    return()=>controller.abort();},[kind,copy]);
  useEffect(()=>{setConfirmed(false);},[draft,visitTime,visitPlace,patient]);
  useEffect(()=>{
    const address=patient?.registration?.['residential_address']||patient?.address;
    if(address)setDraft(current=>setFieldValue(current,'patient.residential_address',address));
  },[patient,kind]);
  const activeFields=activeFormFields(fields,draft).filter(field=>field.editable);
  const details=activeFields.filter(field=>field.entity==='case'||(field.entity==='patient'&&field.required));
  const visitApplicable=activeFields.filter(field=>field.entity==='visit'&&field.path!=='encounter.arrived_at');
  const values=Object.fromEntries(details.map(field=>[field.path,getPath(draft,field.path)]).filter(([,value])=>isFilled(value)));
  const visitValues=Object.fromEntries(visitApplicable.map(field=>[field.path,getPath(draft,field.path)]).filter(([,value])=>isFilled(value)));
  const fieldsForVisitSection=(tab:VisitFormTab):readonly FormField[]=>visitApplicable.filter(field=>{
    if(tab==='overview')return field.group==='registration'||field.group==='visit';
    if(tab==='observations')return field.group==='findings'&&field.path!=='wounds';
    if(tab==='injuries')return field.path==='wounds';
    if(tab==='treatment')return field.group==='followup';
    if(tab==='evidence')return field.group==='evidence'||field.path.startsWith('evidence_items.');
    return field.group==='doses'||field.path==='maternal.doses';
  });
  const arrivalField=fields.find(f=>f.path==='encounter.arrived_at');
  // Antara asks in the order the practitioner sees the tabs: Case information, then each visit tab.
  const tabOrderedVisitFields=[...new Set([...visitFormTabs.flatMap(tab=>fieldsForVisitSection(tab)),...visitApplicable])];
  function updateFirstVisit(field:FormField,value:unknown){
    if(field.path==='encounter.arrived_at')setVisitTime(typeof value==='string'?(/Z$|[+-]\d\d:\d\d$/i.test(value)?localTime(value):value):'');
    setDraft(current=>setFieldValue(current,field.path,value));
  }
  const visitTimeValid=visitTime.length>0&&Number.isFinite(Date.parse(visitTime));
  const caseIssues=[...fieldIssues(details,draft,visitTime),...review.issues(details)];
  const sections=visitFormTabs.filter(tab=>tab==='overview'||fieldsForVisitSection(tab).length>0);
  const visitIssues=(tab:VisitFormTab)=>[
    ...(tab==='overview'&&!visitTimeValid?['Enter the visit arrival date and time.']:[]),
    ...(tab==='overview'&&arrivalField?review.issues([arrivalField]):[]),
    ...fieldIssues(fieldsForVisitSection(tab),draft,visitTime),...review.issues(fieldsForVisitSection(tab)),
  ];
  const firstVisitGap=sections.find(tab=>visitIssues(tab).length>0);
  const caseReady=!!patient && !busy && !loadingFields && fields.length>0;
  const canOpen=(target:number)=>target===0 || caseReady;
  const antenatal=kind==='antenatal';
  const stage=step===0?'patient-selection':step===1?'case-information':step===2?visitSection:'case-review';
  useEffect(()=>{document.dispatchEvent(new Event('antara-form-section'));},[stage,fields]);
  const sectionFields=step===1?details:step===2?[...(visitSection==='overview'&&arrivalField?[arrivalField]:[]),...fieldsForVisitSection(visitSection)]:[];
  const currentIssues=step===1?caseIssues:step===2?visitIssues(visitSection):step===3?[...caseIssues,...sections.flatMap(visitIssues)]:[];
  const nextEnabled=caseReady && !review.blocked && !currentIssues.length && (step!==3||(!firstVisitGap&&!caseIssues.length&&confirmed));
  const saving=useRef(false);
  async function create(form:HTMLFormElement){
    if(saving.current||!patient||!caseReady||review.blocked||caseIssues.length||firstVisitGap||!confirmed)return;
    saving.current=true;setBusy(true);setError('');
    try{const r=await api<CaseSummary>('forms',{kind,patientId:patient.id,fields:values,arrivedAt:new Date(antenatal?visitTime+'+05:30':visitTime).toISOString(),visitPlace,visitFields:visitValues,voiceResolutions:review.resolutions(),dictatedFields:review.dictatedValues(),dictatedQuotes:review.quotes(),confirmed:true,validateComplete:true},key.current);
      form.dispatchEvent(new CustomEvent('antara-save-result',{detail:true}));onCreated(r.id);}
    catch(e){setError(message(copy,e)??'');form.dispatchEvent(new CustomEvent('antara-save-result',{detail:false}));}
    finally{saving.current=false;setBusy(false);}
  }
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!nextEnabled)return;
    if(page&&step===2){
      const next=sections[sections.indexOf(visitSection)+1];
      if(next){setVisitSection(next);return;}
    }
    if(step<(page?3:2)){setStep(step+1);return;}
    if(confirmed&&visitTimeValid)void create(event.currentTarget);
  }
  function previous(){if(step===1){setPatient(null);setStep(0);}else setStep(current=>Math.max(1,current-1));}
  const steps=[{label:copy['caseStepPatient']??'Patient'},{label:copy['caseStepInformation']??'Case information'},{label:copy['patientStepReview']??'Review'}];
  if(page){
    const formTabs=[copy['caseTab_overview']??'Overview',copy['caseTab_information']??'Case information',`${copy['caseTab_visits']??'Visits'} (1)`,copy['caseTab_review']??'Review'];
    const tabSteps=[0,1,2,3];
    return <form id="new-case-form" data-voice-section={stage} data-selected-patient={patient?.id} data-antenatal-stage={antenatal?stage:undefined} data-review-key={antenatal&&step===3?key.current:undefined} className="case-details case-details-form" onSubmit={submit}>
      {patient&&!loadingFields&&<VoiceDraft patient={patient.displayName} visit="Visit 1 · New case" reveal={path=>{
        const tab=path==='encounter.arrived_at'?'overview':sections.find(section=>fieldsForVisitSection(section).some(f=>f.path===path));
        if(tab){setStep(2);setVisitSection(tab);}else setStep(1);
      }} sectionFields={sectionFields} kind={kind} scope={patient.id+kind} section={stage} fields={[...details,...(arrivalField?[arrivalField]:[]),...tabOrderedVisitFields]} details={draft} change={updateFirstVisit} review={review} arrival={visitTime}/> }
      <header className="case-details-page-head"><nav aria-label={copy['breadcrumbLabel']??'Breadcrumb'}><a href="#case-history">{copy['dashboardNavCases']}</a><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5"/></svg><span aria-current="page">{copy['newCaseTitle']??'New case'}</span></nav><h1>{copy['caseDetails']??'Case details'}</h1></header>
      <nav className="case-details-tabs" role="tablist" aria-label={copy['caseDetailsSections']??'Case details sections'}>{formTabs.map((label,index)=><button key={label} type="button" role="tab" disabled={!canOpen(tabSteps[index]!)} aria-selected={step===tabSteps[index]} onClick={()=>setStep(tabSteps[index]!)}>{label}</button>)}</nav>
      <header className="case-details-hero"><div className="case-details-patient"><span className="case-details-avatar" aria-hidden="true">{patient?.profileImageUrl?<img src={patient.profileImageUrl} alt=""/>:personInitials(patient?.displayName||'New case')}</span><div><h2>{patient?.displayName??(copy['caseSelectPatient']??'Select patient')}</h2><p><strong>{patient?.patientNumber??(copy['caseNotCreated']??'Case not created')}</strong><i aria-hidden="true"/>{copy['library_'+kind]??kind}</p></div></div><div className="case-details-mode"><span>{copy['creating']??'Creating'}</span><strong>{copy['newCaseTitle']??'New case'}</strong></div></header>
      <section className="case-details-panel" role="tabpanel">
        {step===0&&<>{!patient?<div className="case-patient-selection"><header><div><span>{copy['caseStepPatient']??'Patient'}</span><h2>{copy['caseSelectPatient']??'Select patient'}</h2></div><button type="button" className="form-primary" onClick={onAddPatient}>+ {copy['patientCreateTitle']??'Add patient'}</button></header><PatientRegistry copy={copy} registrationOnly allowCreate={false} revision={0} onCount={noCount} onSelect={id=>{if(antenatal)window.location.hash='case-history?'+new URLSearchParams({panel:'new-case',kind,patient:id}).toString();else void choose(id);}} patientFilter={candidate=>workspace.role!=='asha'||candidate.sex!=='male'}/></div>:<><SectionHeadingForForm eyebrow={copy['caseRecordedInformation']??'Case information'} title={copy['caseTab_overview']??'Case overview'}/><dl className="case-overview-grid"><div><dt>{copy['formPatient']}</dt><dd>{patient.displayName}</dd></div><div><dt>{copy['patientNumber']??'Patient number'}</dt><dd>{patient.patientNumber}</dd></div><div className="case-form-control"><dt>{copy['formKind']}</dt><dd><select value={kind} onChange={event=>setKind(event.target.value)}>{kinds.filter(value=>!workspace.role||(value==='antenatal')===(workspace.role==='asha')).map(value=><option value={value} key={value}>{copy['library_'+value]}</option>)}</select></dd></div><div><dt>{copy['responsibleOfficer']}</dt><dd>{copy['caseOfficerAssignedAutomatically']??'Assigned automatically when the case is saved'}</dd></div></dl></>}</>}
        {step===1&&<><SectionHeadingForForm eyebrow={copy['caseRecordedInformation']??'Recorded information'} title={copy['caseTab_information']??'Case information'}/><fieldset className="case-details-form-fields" disabled={busy||loadingFields}>{details.length?details.map(field=><FormFieldInput key={field.path} field={field} review={review} arrival={visitTime} onLater={later} value={getPath(draft,field.path)} change={value=>setDraft(current=>setFieldValue(current,field.path,value))} copy={copy}/>):<p className="case-details-empty">{copy['caseNoAdditionalFields']??'No additional case information is required for this case type.'}</p>}</fieldset></>}
        {step===2&&<><SectionHeadingForForm eyebrow={copy['caseFirstVisit']??'Visit 1'} title={copy['caseVisitStepDetails']??'First visit'}/><nav className="case-visit-tabs" role="tablist" aria-label={copy['caseVisitSections']??'Visit 1 sections'}>
          {sections.map(tab=><button key={tab} type="button" role="tab" disabled={!caseReady} aria-selected={visitSection===tab} onClick={()=>setVisitSection(tab)}>{copy['caseVisitTab_'+tab]??tab}</button>)}
        </nav><div className="case-first-visit-tab-panel case-visit-panel" role="tabpanel">
          {visitSection==='overview'&&<div className="case-first-visit-basics">{arrivalField&&<FormFieldInput field={arrivalField} value={visitTime} review={review} change={v=>updateFirstVisit(arrivalField,v)} copy={copy}/>}<label>{copy['caseVisitPlace']??'Visit place'}<select value={visitPlace} onChange={event=>setVisitPlace(event.target.value as VisitPlace)}>{(['hospital','home','village','other'] as const).map(place=><option key={place} value={place}>{copy['caseVisitPlace_'+place]??place}</option>)}</select></label></div>}
          <fieldset className="case-details-form-fields" disabled={busy||loadingFields}>{fieldsForVisitSection(visitSection).map(field=><FormFieldInput key={field.path} field={field} review={review} arrival={visitTime} onLater={later} value={getPath(draft,field.path)} change={value=>setDraft(current=>setFieldValue(current,field.path,value))} copy={copy}/>)}</fieldset>
        </div></>}
        {step===3&&<><SectionHeadingForForm eyebrow={copy['caseReviewSummary']??'Case summary'} title={copy['caseTab_review']??'Review'}/><section className="case-review-summary"><div><strong>{Object.keys(values).length}</strong><span>{copy['caseRecordedFields']??'case fields recorded'}</span></div><div><strong>1</strong><span>{copy['caseVisitsRecorded']??'visit recorded'}</span></div><div><strong>{Object.keys(visitValues).length}</strong><span>{copy['caseVisitFieldsRecorded']??'visit fields recorded'}</span></div></section><section className="case-review-section"><header><h2>{copy['caseLevelInformation']??'Case-level information'}</h2><span>{Object.keys(values).length}</span></header><dl className="case-details-fields">{details.filter(field=>isFilled(getPath(draft,field.path))).map(field=><div key={field.path}><dt>{copy['field_'+field.path]??field.label}</dt><dd>{display(getPath(draft,field.path),field,copy)}</dd></div>)}</dl></section><section className="case-review-section"><header><h2>{copy['caseFirstVisit']??'Visit 1'}</h2><span>{Object.keys(visitValues).length}</span></header><dl className="case-details-fields"><div><dt>{copy['caseVisitArrival']??'Arrival date and time'}</dt><dd>{visitTime.replace('T',' ')}</dd></div><div><dt>{copy['caseVisitPlace']??'Visit place'}</dt><dd>{copy['caseVisitPlace_'+visitPlace]??visitPlace}</dd></div>{visitApplicable.filter(field=>isFilled(getPath(draft,field.path))).map(field=><div key={field.path}><dt>{copy['field_'+field.path]??field.label}</dt><dd>{display(getPath(draft,field.path),field,copy)}</dd></div>)}</dl></section><label className="wizard-confirm case-form-confirm" data-selected={confirmed}><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/><span><strong>{copy['caseConfirmTitle']??'Case and first visit confirmed'}</strong><small>{copy['caseConfirmHint']??'I reviewed the case information and Visit 1 details.'}</small></span></label></>}
        {currentIssues.length>0&&<ValidationNotice issues={currentIssues}/>}
        {error&&<p className="wizard-error" role="alert">{error}</p>}
      </section>
      <footer className="detail-form-actions"><button type="button" className="detail-form-cancel" onClick={onClose}>{copy['cancelStaff']??'Cancel'}</button>{step>0&&<button type="button" disabled={busy} onClick={()=>{const previousVisit=sections[sections.indexOf(visitSection)-1];if(step===2&&previousVisit)setVisitSection(previousVisit);else setStep(current=>current-1);}}>{copy['staffBack']??'Back'}</button>}<button type="submit" data-voice-action={step===3?'save':'advance'} className="form-primary" disabled={!nextEnabled}>{step===3?(antenatal?'Save case':(copy['formCreateDraft']??'Create case')):(copy['staffNextStep']??'Next')}</button></footer>
    </form>;
  }
  return <SideDrawer title={copy[workspace.role==='asha'?'newVisit':'newCaseTitle']??''} subtitle={copy['newCaseHint']} closeLabel={copy['drawerClose']??''} backLabel={copy['staffBack']??'Back'} onClose={onClose}
    steps={page?undefined:steps} current={step} stepWord={copy['stepLabel']} companion={page?undefined:companion} variant={page?'page':'drawer'}
    footer={patient?<><button type="button" className="wizard-cancel" onClick={onClose}>{copy['cancelStaff']}</button>{page?<button type="button" className="wizard-previous" disabled={busy} onClick={()=>setPatient(null)}>{copy['caseChangePatient']??'Change patient'}</button>:<button type="button" className="wizard-previous" disabled={busy} onClick={previous}>{copy['staffBack']}</button>}
      <button form="new-case-form" className="form-primary wizard-next" disabled={busy||loadingFields||review.blocked||(page?!confirmed:step===2&&!confirmed)}>{page||step===2?(copy['formCreateDraft']??'Create case'):(copy['staffNextStep']??'Next')}</button></>:<button type="button" onClick={onClose}>{copy['cancelStaff']}</button>}>
    {!patient ? <div className="drawer-patient-step"><div className="drawer-patient-step-head"><div><h3>{copy['caseSelectPatient']??'Select patient'}</h3><p className="drawer-hint">{copy['caseStepPatientHint']}</p></div><button type="button" className="form-primary" onClick={onAddPatient}><span aria-hidden="true">＋</span>{copy['patientCreateTitle']}</button></div>
      <PatientRegistry copy={copy} registrationOnly allowCreate={false} revision={0} onCount={noCount} onSelect={id=>void choose(id)} patientFilter={candidate=>workspace.role!=='asha'||candidate.sex!=='male'}/></div>
    : <form id="new-case-form" className={`patient-registration-wizard case-registration-wizard${page?' record-form-single':''}`} onSubmit={submit}>
      {(page||step===1)&&<section className="patient-wizard-step"><header><h3>{copy['caseInformationTitle']??'Case information'}</h3><p>{copy['caseInformationHint']??'Choose the case type and record the incident information that belongs to this case.'}</p></header>
        <section className="drawer-patient-card" aria-label={copy['caseStepPatient']}><PatientMark name={patient.displayName} profileImageUrl={patient.profileImageUrl}/><div><small>{copy['casePatientSaved']}</small><strong>{patient.displayName}</strong>{patient.patientNumber&&<span>{patient.patientNumber}</span>}</div></section>
        <label>{copy['formKind']}<select value={kind} onChange={event=>setKind(event.target.value)}>{kinds.filter(value=>!workspace.role||(value==='antenatal')===(workspace.role==='asha')).map(value=><option value={value} key={value}>{copy['library_'+value]}</option>)}</select></label>
        <fieldset className="record-wizard-fields" disabled={busy||loadingFields}>{details.length?details.map(field=><FormFieldInput key={field.path} field={field} review={review} arrival={visitTime} onLater={later} value={getPath(draft,field.path)} change={value=>setDraft(current=>setFieldValue(current,field.path,value))} copy={copy}/>):<p className="drawer-hint">{copy['caseNoAdditionalFields']??'No additional case information is required for this case type.'}</p>}</fieldset>
      </section>}
      {(page||step===2)&&<section className="patient-wizard-step"><header><h3>{copy['caseReviewTitle']??'Confirm case'}</h3><p>{copy['caseReviewHint']??'Confirm the case-level information. Add clinical findings later from a visit.'}</p></header>
        {!page&&<><section className="drawer-patient-card"><PatientMark name={patient.displayName} profileImageUrl={patient.profileImageUrl}/><div><small>{copy['casePatientSaved']}</small><strong>{patient.displayName}</strong><span>{copy['library_'+kind]}</span></div></section>
        <dl className="drawer-review">{details.filter(field=>isFilled(getPath(draft,field.path))).map(field=><div key={field.path}><dt>{copy['field_'+field.path]??field.label}</dt><dd>{display(getPath(draft,field.path),field,copy)}</dd></div>)}{!Object.keys(values).length&&<div><dt>{copy['caseStepDetails']}</dt><dd>{copy['caseNoRecordedInformation']??'No additional information recorded yet.'}</dd></div>}</dl></>}
        <label className="wizard-confirm" data-selected={confirmed}><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/><span><strong>{copy['caseConfirmTitle']??'Case details confirmed'}</strong><small>{copy['caseConfirmHint']??'I reviewed the case information and will record visit details from the Visits tab.'}</small></span></label>
      </section>}
    </form>}
    {error && <p role="alert">{error}</p>}
  </SideDrawer>;
}

/** Case-level editing mirrors patient registration; visit fields stay on the case Visits page. */
export function CaseDrawer(props:{id:string;isNew:boolean;section:string;choose:(s:string)=>void;revision:number;copy:Copy;onFinal:()=>void;onClose:()=>void;onFollowup:(patientId:string)=>void;companion?:ReactNode;page?:boolean}){
  const {id,revision,copy,onClose,companion,page=false}=props;
  const [data,setData]=useState<Detail|null>(null),[step,setStep]=useState(0),[draft,setDraft]=useState<Record<string,unknown>>({});
  const [changes,setChanges]=useState<Changes>({}),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [profileImageUrl,setProfileImageUrl]=useState<string|null>(null);
  const [attempt,setAttempt]=useState(0);
  const review=useFieldReview(id);
  useEffect(()=>{const controller=new AbortController();setData(null);setError('');setStep(0);setConfirmed(false);setChanges({});
    void api<Detail>('forms/'+id,undefined,undefined,controller.signal).then(result=>{if(!controller.signal.aborted){setData(result);setDraft(structuredClone(result.record.details) as Record<string,unknown>);void api<{patient:Patient}>('patients/'+encodeURIComponent(result.record.patientId),undefined,undefined,controller.signal).then(patientResult=>{if(!controller.signal.aborted)setProfileImageUrl(patientResult.patient.profileImageUrl);}).catch(()=>{});}})
      .catch(reason=>{if(!controller.signal.aborted)setError(message(copy,reason)??'');});return()=>controller.abort();},[id,revision,attempt,copy]);
  if(!data)return <SideDrawer title={copy['editCase']??'Edit case'} closeLabel={copy['drawerClose']??'Close'} backLabel={copy['staffBack']??'Back'} onClose={onClose} companion={page?undefined:companion} variant={page?'page':'drawer'}><p role={error?'alert':'status'}>{error||copy['reportsLoading']}</p>{error&&<button type="button" onClick={()=>setAttempt(value=>value+1)}>{copy['reportsRetry']}</button>}</SideDrawer>;
  const schema=Array.from(new Map([...data.fields,...data.conditionalFields].map(field=>[field.path,field])).values());
  const details=activeFormFields(schema,draft).filter(field=>field.editable&&(field.entity==='case'||(field.entity==='patient'&&field.required)));
  const caseIssues=[...fieldIssues(details,draft),...review.issues(details)];
  const locked=['finalised','closed'].includes(data.record.status);
  function update(field:FormField,value:unknown){const previous=getPath(data!.record.details,field.path)??null;setDraft(current=>setFieldValue(current,field.path,value));setChanges(current=>({...current,[field.path]:{value,previous:current[field.path]?.previous??previous,key:current[field.path]?.key??crypto.randomUUID()}}));setConfirmed(false);}
  async function save(){if(!confirmed||busy||locked||caseIssues.length)return;setBusy(true);setError('');try{for(const [path,change] of Object.entries(changes))await api('forms/'+id+'/fields',{path,previous:change.previous,value:change.value,confirmed:true,voiceResolution:review.receipt(path),dictated:review.dictatedValues()[path]!==undefined,quote:review.quotes()[path]},change.key);onClose();}catch(reason){setError(message(copy,reason)??'');}finally{setBusy(false);}}
  if(page){
    const formTabs=[copy['caseTab_overview']??'Overview',copy['caseTab_information']??'Case information',`${copy['caseTab_visits']??'Visits'} (${data.record.visits?.length??0})`,copy['caseTab_review']??'Review'];
    const tabSteps=[0,1,-1,2];
    const normalizedStatus=data.record.status==='in_review'?'review':data.record.status==='finalised'?'ready':data.record.status;
    return <form className="case-details case-details-form" data-edit-record={locked?undefined:id} onSubmit={event=>event.preventDefault()}>
      {!locked&&<VoiceDraft patient={data.patientName} visit={data.record.mlcNumber+' · Case information'} reveal={()=>setStep(1)} kind={data.record.caseType} scope={id} section={String(step)} sectionFields={step===1?details:[]} fields={details} details={draft} change={update} review={review}/> }
      <header className="case-details-page-head"><nav aria-label={copy['breadcrumbLabel']??'Breadcrumb'}><a href="#case-history">{copy['dashboardNavCases']}</a><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5"/></svg><span aria-current="page">{copy['editCase']??'Edit case'}</span></nav><h1>{copy['caseDetails']??'Case details'}</h1></header>
      <nav className="case-details-tabs" role="tablist" aria-label={copy['caseDetailsSections']??'Case details sections'}>{formTabs.map((label,index)=><button key={label} type="button" role="tab" disabled={tabSteps[index]===-1||(tabSteps[index]===2&&caseIssues.length>0)} aria-selected={step===tabSteps[index]} onClick={()=>tabSteps[index]!==-1&&setStep(tabSteps[index]!)}>{label}</button>)}</nav>
      <header className="case-details-hero"><div className="case-details-patient"><span className="case-details-avatar" aria-hidden="true">{profileImageUrl?<img src={profileImageUrl} alt=""/>:personInitials(data.patientName)}</span><div><h2><a href={'#patients?id='+data.record.patientId}>{data.patientName}</a></h2><p><strong>{data.record.mlcNumber}</strong><i aria-hidden="true"/>{copy['library_'+data.record.caseType]??data.record.caseType}</p></div></div><div className="case-details-actions"><span className="pd-status" data-status={normalizedStatus}>{copy['dashboardStatus_'+normalizedStatus]??data.record.status}</span><span className="case-editing-label">{copy['editing']??'Editing'}</span></div></header>
      <section className="case-details-panel" role="tabpanel">
        {step===0&&<><SectionHeadingForForm eyebrow={copy['caseRecordedInformation']??'Recorded information'} title={copy['caseTab_overview']??'Case overview'}/><dl className="case-overview-grid"><div><dt>{copy['caseMlrNumber']??'MLR number'}</dt><dd>{data.record.mlcNumber}</dd></div><div><dt>{copy['caseType']??'Case type'}</dt><dd>{copy['library_'+data.record.caseType]??data.record.caseType}</dd></div><div><dt>{copy['responsibleOfficer']}</dt><dd>{data.record.officerName??'—'}</dd></div><div><dt>{copy['caseStatus']??'Status'}</dt><dd>{copy['dashboardStatus_'+normalizedStatus]??data.record.status}</dd></div></dl></>}
        {step===1&&<><SectionHeadingForForm eyebrow={copy['caseRecordedInformation']??'Recorded information'} title={copy['caseTab_information']??'Case information'}/><fieldset className="case-details-form-fields" disabled={busy||locked}>{details.map(field=><FormFieldInput key={field.path} field={field} review={review} value={getPath(draft,field.path)} change={value=>update(field,value)} copy={copy}/>)}</fieldset></>}
        {step===2&&<><SectionHeadingForForm eyebrow={copy['caseReviewSummary']??'Case summary'} title={copy['caseTab_review']??'Review'}/><section className="case-review-summary"><div><strong>{Object.keys(changes).length}</strong><span>{copy['caseChangedFields']??'fields changed'}</span></div><div><strong>{data.record.visits?.length??0}</strong><span>{copy['caseVisitsRecorded']??'visits recorded'}</span></div><div><strong>{details.filter(field=>isFilled(getPath(draft,field.path))).length}</strong><span>{copy['caseRecordedFields']??'case fields recorded'}</span></div></section><label className="wizard-confirm case-form-confirm" data-selected={confirmed}><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/><span><strong>{copy['caseConfirmTitle']??'Case details confirmed'}</strong><small>{copy['caseEditConfirmHint']??'I reviewed these case-level changes and confirmed they are correct.'}</small></span></label></>}
        {step===1&&caseIssues.length>0&&<ValidationNotice issues={caseIssues}/>}
        {error&&<p className="wizard-error" role="alert">{error}</p>}
      </section>
      <footer className="detail-form-actions"><button type="button" className="detail-form-cancel" onClick={onClose}>{copy['cancelStaff']??'Cancel'}</button>{step>0&&<button type="button" disabled={busy} onClick={()=>setStep(current=>current-1)}>{copy['staffBack']??'Back'}</button>}<button type="button" className="form-primary" disabled={busy||locked||review.blocked||(step>=1&&caseIssues.length>0)||(step===2&&(!confirmed||!Object.keys(changes).length))} onClick={()=>step<2?setStep(current=>current+1):void save()}>{step===2?(copy['caseSaveChanges']??'Save changes'):(copy['staffNextStep']??'Next')}</button></footer>
    </form>;
  }
  const steps=[{label:copy['caseStepInformation']??'Case information'},{label:copy['patientStepReview']??'Review'}];
  const footer=page?<><button type="button" className="wizard-cancel" onClick={onClose}>{copy['cancelStaff']??'Cancel'}</button><button type="button" className="form-primary wizard-next" disabled={busy||locked||!confirmed||!Object.keys(changes).length} onClick={()=>void save()}>{copy['caseSaveChanges']??'Save changes'}</button></>:<><button type="button" className="wizard-cancel" onClick={onClose}>{copy['cancelStaff']??'Cancel'}</button>{step>0&&<button type="button" className="wizard-previous" disabled={busy} onClick={()=>setStep(current=>current-1)}>{copy['staffBack']??'Previous'}</button>}<button type="button" className="form-primary wizard-next" disabled={busy||locked||review.blocked||(step===1&&(!confirmed||!Object.keys(changes).length))} onClick={()=>step<1?setStep(current=>current+1):void save()}>{step===1?(copy['caseSaveChanges']??'Save changes'):(copy['staffNextStep']??'Next')}</button></>;
  return <SideDrawer title={copy['editCase']??'Edit case'} subtitle={data.record.mlcNumber} closeLabel={copy['drawerClose']??'Close'} backLabel={copy['staffBack']??'Back'} onClose={onClose} companion={page?undefined:companion} steps={page?undefined:steps} current={step} stepWord={copy['stepLabel']??'Step'} footer={footer} variant={page?'page':'drawer'}>
    <form className={`patient-registration-wizard case-registration-wizard${page?' record-form-single':''}`} onSubmit={event=>event.preventDefault()}>
      {(page||step===0)&&<section className="patient-wizard-step"><header><h3>{copy['caseInformationTitle']??'Case information'}</h3><p>{copy['caseInformationHint']??'Update information that belongs to the case. Visit findings are edited from the Visits tab.'}</p></header><section className="drawer-patient-card"><PatientMark name={data.patientName}/><div><small>{copy['formPatient']}</small><strong>{data.patientName}</strong><span>{copy['library_'+data.record.caseType]} · {data.record.mlcNumber}</span></div></section><fieldset className="record-wizard-fields" disabled={busy||locked}>{details.map(field=><FormFieldInput key={field.path} field={field} review={review} value={getPath(draft,field.path)} change={value=>update(field,value)} copy={copy}/>)}</fieldset></section>}
      {(page||step===1)&&<section className="patient-wizard-step"><header><h3>{copy['caseReviewTitle']??'Confirm changes'}</h3><p>{copy['caseEditReviewHint']??'Review the updated case information before saving.'}</p></header>{!page&&<dl className="drawer-review">{details.filter(field=>isFilled(getPath(draft,field.path))).map(field=><div key={field.path}><dt>{copy['field_'+field.path]??field.label}</dt><dd>{display(getPath(draft,field.path),field,copy)}</dd></div>)}</dl>}<label className="wizard-confirm" data-selected={confirmed}><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/><span><strong>{copy['caseConfirmTitle']??'Case details confirmed'}</strong><small>{copy['caseEditConfirmHint']??'I reviewed these case-level changes and confirmed they are correct.'}</small></span></label>{error&&<p className="wizard-error" role="alert">{error}</p>}</section>}
    </form>
  </SideDrawer>;
}
