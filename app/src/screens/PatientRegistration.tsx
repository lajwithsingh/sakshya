import '@fontsource-variable/manrope';

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';

import { Avatar } from '../components/ProfileMenu.tsx';
import { SideDrawer } from '../components/SideDrawer.tsx';
import { workspaceFetch as fetch } from '../data/workspace.ts';
import type { PatientRecord } from '../../../server/records/types.ts';
import './patientProfile.css';

type Copy = Readonly<Record<string, string>>;
type Sex = '' | 'female' | 'male' | 'intersex';

interface Draft {
  readonly displayName:string;
  readonly profileImageUrl:string;
  readonly sex:Sex;
  readonly dateOfBirth:string;
  readonly ageYears:string;
  readonly ageIsEstimate:boolean;
  readonly phone:string;
  readonly address:string;
  readonly registrationSource:string;
  readonly registrationNotes:string;
  readonly identificationMarks:string;
  readonly alerts:string;
  readonly pastIllness:string;
  readonly medications:string;
  readonly allergies:string;
}

const blank:Draft={displayName:'',profileImageUrl:'',sex:'',dateOfBirth:'',ageYears:'',ageIsEstimate:true,phone:'',address:'',
  registrationSource:'walk_in',registrationNotes:'',identificationMarks:'',alerts:'',pastIllness:'',medications:'',allergies:''};

function draftFromRecord(record:PatientRecord):Draft{
  const {patient}=record;
  const sex:Sex=['female','male','intersex'].includes(patient.sex)?patient.sex as Sex:'';
  return {displayName:patient.displayName,profileImageUrl:patient.profileImageUrl??'',sex,dateOfBirth:patient.dateOfBirth??'',
    ageYears:patient.ageYears===null||patient.ageYears===undefined?'':String(patient.ageYears),ageIsEstimate:patient.ageIsEstimate===true,
    phone:patient.phone??'',address:patient.address??'',registrationSource:patient.registration?.['source']??'walk_in',
    registrationNotes:patient.registration?.['notes']??'',identificationMarks:patient.identificationMarks.join('\n'),alerts:patient.alerts.join('\n'),
    pastIllness:patient.background.pastIllness??'',medications:patient.background.medications??'',allergies:patient.background.allergies??''};
}

async function request<T>(url:string,init?:RequestInit):Promise<T>{
  const response=await fetch(url,{cache:'no-store',...init});
  const payload=await response.json().catch(()=>({})) as {data?:T;error?:string};
  if(!response.ok||payload.data===undefined)throw new Error(payload.error??'UNAVAILABLE');
  return payload.data;
}

function lines(value:string):string[]{
  return value.split(/\r?\n|,/).map(item=>item.trim()).filter(Boolean);
}

function text(value:string):string|null {
  const clean=value.trim();
  return clean||null;
}

export function PatientRegistrationDrawer({copy,companion,onClose,onRegistered,patientId,page=false,antenatalRegistration=false}:{antenatalRegistration?:boolean;copy:Copy;companion?:ReactNode;onClose:()=>void;onRegistered:(id:string)=>void;patientId?:string;page?:boolean}){
  const requestKey=useRef(crypto.randomUUID());
  const [step,setStep]=useState(0);
  const [draft,setDraft]=useState<Draft>(blank);
  const [loadedRecord,setLoadedRecord]=useState<PatientRecord|null>(null);
  const [loadState,setLoadState]=useState<'loading'|'ready'|'error'>(patientId?'loading':'ready');
  const [loadAttempt,setLoadAttempt]=useState(0);
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const name=draft.displayName.trim();
  const ageValid=/^\d{1,3}$/.test(draft.ageYears.trim())&&Number(draft.ageYears)<=130;
  const identityValid=name.length>=3&&!!draft.sex&&(!antenatalRegistration||draft.sex!=='male')&&(!!draft.dateOfBirth||ageValid);
  const photoValid=!draft.profileImageUrl.trim()||/^(https?:\/\/|\/)/i.test(draft.profileImageUrl.trim());
  const today=new Date().toISOString().slice(0,10);
  const steps=useMemo(()=>[
    {label:copy['patientStepIdentity']??'Identity'},
    {label:copy['patientStepContact']??'Contact'},
    {label:copy['patientStepMedical']??'Medical'},
    {label:copy['patientStepReview']??'Review'},
  ],[copy]);

  useEffect(()=>{
    if(!patientId){setDraft(blank);setLoadedRecord(null);setLoadState('ready');return;}
    const controller=new AbortController();
    setLoadState('loading');setError('');setConfirmed(false);setStep(0);
    void request<PatientRecord>('/api/v1/patients/'+encodeURIComponent(patientId),{signal:controller.signal})
      .then(record=>{if(!controller.signal.aborted){setDraft(draftFromRecord(record));setLoadedRecord(record);setLoadState('ready');}})
      .catch(()=>{if(!controller.signal.aborted)setLoadState('error');});
    return()=>controller.abort();
  },[patientId,loadAttempt]);

  const update=<K extends keyof Draft>(key:K,value:Draft[K])=>setDraft(current=>({...current,[key]:value}));
  const canContinue=step===0?identityValid&&photoValid:true;
  useEffect(()=>{document.dispatchEvent(new Event('antara-form-section'));},[step,loadState]);

  async function submit(event:FormEvent<HTMLFormElement>):Promise<void>{
    event.preventDefault();
    if(page&&step<2){if(step!==0||canContinue)setStep(current=>current+1);return;}
    if(!page&&step<3){if(canContinue)setStep(current=>current+1);return;}
    if((!page&&!confirmed)||busy||!identityValid||!photoValid)return;
    const form=event.currentTarget;
    setBusy(true);setError('');
    try{
      const patient=await request<{readonly id:string}>(patientId?'/api/v1/patients/'+encodeURIComponent(patientId):'/api/v1/patients',{
        method:patientId?'PATCH':'POST',headers:{'content-type':'application/json',...(!patientId?{'idempotency-key':requestKey.current}: {})},
        body:JSON.stringify({displayName:name,profileImageUrl:text(draft.profileImageUrl),sex:draft.sex,dateOfBirth:draft.dateOfBirth||null,
          ...(!draft.dateOfBirth&&ageValid?{ageYears:Number(draft.ageYears),ageIsEstimate:draft.ageIsEstimate}:{}),
          phone:text(draft.phone),address:text(draft.address),identificationMarks:lines(draft.identificationMarks),alerts:lines(draft.alerts),
          registration:{source:draft.registrationSource,notes:draft.registrationNotes.trim()},
          background:{pastIllness:text(draft.pastIllness),medications:text(draft.medications),allergies:text(draft.allergies)},
          ...(patientId?{confirmed:true}:{summaryProvided:true,identityReadbackConfirmed:true})}),
      });
      form.dispatchEvent(new CustomEvent('antara-save-result',{detail:true}));
      onRegistered(patient.id);
    }catch(reason){setError(reason instanceof Error?reason.message:'UNAVAILABLE');form.dispatchEvent(new CustomEvent('antara-save-result',{detail:false}));}
    finally{setBusy(false);}
  }

  const footer=<>
    <button type="button" className="wizard-cancel" onClick={onClose}>{copy['cancelStaff']??'Cancel'}</button>
    {!page&&step>0&&<button type="button" className="wizard-previous" onClick={()=>setStep(current=>current-1)} disabled={busy}>{copy['staffBack']??'Previous'}</button>}
    <button form="patient-registration-form" className="form-primary wizard-next" disabled={busy||(page?(!identityValid||!photoValid||!confirmed):(step<3?!canContinue:!confirmed))}>
      {page||step===3?(patientId?(copy['patientSaveChanges']??'Save changes'):(copy['patientRegisterAction']??'Register patient')):(copy['staffNextStep']??'Next')}
    </button>
  </>;

  if(page){
    if(loadState==='loading')return <p role="status">{copy['reportsLoading']}</p>;
    if(loadState==='error')return <p className="wizard-error" role="alert">{copy['formError_UNAVAILABLE']} <button type="button" onClick={()=>setLoadAttempt(current=>current+1)}>{copy['reportsRetry']}</button></p>;
    const tabs=[copy['patientInformationTab']??'Patient information',copy['patientMedicalTab']??'Medical background',`${copy['patientCasesTab']??'Cases'} (${loadedRecord?.cases.length??0})`];
    const sexLabel=draft.sex?(copy['patientSex_'+draft.sex]??draft.sex):(copy['formBlank']??'Not selected');
    const ageLabel=draft.dateOfBirth||draft.ageYears?draft.dateOfBirth||`${draft.ageYears} ${copy['patientYears']??'years'}`:(copy['patientAgeOrBirth']??'Date of birth or age');
    const modeTitle=patientId?(copy['editPatientTitle']??'Edit patient'):(copy['newPatientTitle']??'Add new patient');
    return <form id="patient-registration-form" data-voice-section={['identity','background','patient-review'][step]} data-edit-record={loadedRecord?.patient.id} data-antenatal-stage={antenatalRegistration?['identity','background','patient-review'][step]:undefined} data-review-key={antenatalRegistration&&step===2?requestKey.current:undefined} className="patient-profile patient-profile-form" onSubmit={event=>void submit(event)}>
      <header className="patient-profile-page-head">
        <nav className="patient-profile-breadcrumb" aria-label={copy['breadcrumbLabel']??'Breadcrumb'}><a href="#patients">{copy['dashboardNavPatients']}</a><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5"/></svg><span aria-current="page">{modeTitle}</span></nav>
        <h1>{copy['patientDetails']??'Patient details'}</h1>
      </header>
      <nav className="patient-profile-tabs" role="tablist" aria-label={copy['patientProfileSections']??'Patient profile sections'}>{tabs.map((label,index)=><button key={label} type="button" role="tab" aria-selected={step===index} onClick={()=>setStep(index)}>{label}</button>)}</nav>
      <header className="patient-profile-hero">
        <div className="patient-profile-person"><Avatar name={name||copy['patientPhotoPlaceholder']||'New patient'} profileImageUrl={text(draft.profileImageUrl)}/><div><h2>{name||copy['patientNamePlaceholder']||'New patient'}</h2><p><span>{loadedRecord?.patient.patientNumber??(copy['patientNumberPending']??'Number assigned after save')}</span><i aria-hidden="true"/>{sexLabel}<i aria-hidden="true"/>{ageLabel}</p></div></div>
        <div className="patient-profile-mode"><span>{patientId?(copy['editing']??'Editing'):(copy['creating']??'Creating')}</span><strong>{modeTitle}</strong></div>
      </header>
      <section className="patient-profile-tab-panel patient-profile-form-panel" role="tabpanel">
        {step===0&&<div className="patient-profile-grid">
          <section className="patient-info-card"><header><span aria-hidden="true"><svg viewBox="0 0 20 20"><circle cx="10" cy="6.5" r="3"/><path d="M4.5 16c.6-3 2.4-4.5 5.5-4.5s4.9 1.5 5.5 4.5"/></svg></span><h2>{copy['patientIdentityTitle']}</h2></header><dl>
            <div><dt>{copy['formPatient']}</dt><dd><input autoFocus required minLength={3} maxLength={200} data-voice-entry="literal" value={draft.displayName} onChange={event=>update('displayName',event.target.value)} placeholder={copy['patientNamePlaceholder']}/></dd></div>
            <div><dt>{copy['patientPhotoUrl']}</dt><dd><input type="url" maxLength={1000} value={draft.profileImageUrl} onChange={event=>update('profileImageUrl',event.target.value)} placeholder="https://…"/>{!photoValid&&<small className="patient-field-error">{copy['patientPhotoInvalid']}</small>}</dd></div>
            <div><dt>{copy['patientSex']}</dt><dd><div className="patient-inline-options">{(['female','male','intersex'] as const).filter(value=>!antenatalRegistration||value!=='male').map(value=><label key={value} data-selected={draft.sex===value}><input type="radio" name="patient-sex" value={value} checked={draft.sex===value} onChange={()=>update('sex',value)}/><span>{copy['patientSex_'+value]}</span></label>)}</div></dd></div>
            <div><dt>{copy['patientDateOfBirth']}</dt><dd><input type="date" max={today} value={draft.dateOfBirth} onChange={event=>update('dateOfBirth',event.target.value)}/></dd></div>
            <div><dt>{copy['patientAgeYears']}</dt><dd><div className="patient-inline-age"><input type="number" inputMode="numeric" min={0} max={130} disabled={!!draft.dateOfBirth} value={draft.ageYears} onChange={event=>update('ageYears',event.target.value)}/><label><input type="checkbox" disabled={!!draft.dateOfBirth||!draft.ageYears} checked={draft.ageIsEstimate} onChange={event=>update('ageIsEstimate',event.target.checked)}/>{copy['patientAgeEstimate']}</label></div></dd></div>
            <div><dt>{copy['patientIdentificationMarks']}</dt><dd><textarea rows={2} maxLength={4000} value={draft.identificationMarks} onChange={event=>update('identificationMarks',event.target.value)} placeholder={copy['patientListHint']}/></dd></div>
          </dl></section>
          <section className="patient-info-card"><header><span aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M6.1 3.7 8 7.4 6.6 8.8c.8 1.8 2.2 3.2 4 4l1.4-1.4 3.7 1.9v2.2c0 .7-.6 1.2-1.2 1.2C8.2 16.7 3.3 11.8 3.3 5.5c0-.7.5-1.2 1.2-1.2h1.6Z"/></svg></span><h2>{copy['patientContactTitle']}</h2></header><dl>
            <div><dt>{copy['patientPhone']}</dt><dd><input type="tel" maxLength={50} value={draft.phone} onChange={event=>update('phone',event.target.value)} placeholder={copy['patientPhonePlaceholder']}/></dd></div>
            <div><dt>{copy['patientAddress']}</dt><dd><textarea rows={3} maxLength={2000} data-voice-entry="literal" value={draft.address} onChange={event=>update('address',event.target.value)} placeholder={copy['patientAddressPlaceholder']}/></dd></div>
            <div><dt>{copy['patientRegistrationSource']}</dt><dd><select value={draft.registrationSource} onChange={event=>update('registrationSource',event.target.value)}>{['walk_in','asha','police','referral','outreach','other'].map(value=><option key={value} value={value}>{copy['patientSource_'+value]}</option>)}</select></dd></div>
            <div><dt>{copy['patientRegistrationNotes']}</dt><dd><textarea rows={3} maxLength={1000} value={draft.registrationNotes} onChange={event=>update('registrationNotes',event.target.value)} placeholder={copy['patientRegistrationNotesHint']}/></dd></div>
          </dl></section>
        </div>}
        {step===1&&<section className="patient-info-card patient-medical-card"><header><span aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M10 16s-6-3.5-6-8a3.5 3.5 0 0 1 6-2.4A3.5 3.5 0 0 1 16 8c0 4.5-6 8-6 8Z"/></svg></span><h2>{copy['patientMedicalTitle']}</h2></header><dl>
          <div><dt>{copy['patientAlerts']}</dt><dd><textarea rows={2} maxLength={4000} value={draft.alerts} onChange={event=>update('alerts',event.target.value)} placeholder={copy['patientListHint']}/></dd></div>
          <div><dt>{copy['patientPastIllness']}</dt><dd><textarea rows={2} maxLength={4000} value={draft.pastIllness} onChange={event=>update('pastIllness',event.target.value)}/></dd></div>
          <div><dt>{copy['patientMedications']}</dt><dd><textarea rows={2} maxLength={4000} value={draft.medications} onChange={event=>update('medications',event.target.value)}/></dd></div>
          <div><dt>{copy['patientAllergies']}</dt><dd><textarea rows={2} maxLength={4000} value={draft.allergies} onChange={event=>update('allergies',event.target.value)}/></dd></div>
        </dl></section>}
        {step===2&&<section className="patient-cases patient-form-review"><header><div><span>{copy['patientHistory']??'Clinical history'}</span><h2>{copy['dashboardNavCases']}</h2></div><strong className="patient-cases-count">{loadedRecord?.cases.length??0}</strong></header>
          {(loadedRecord?.cases.length??0)>0?<div className="pd-scroll patient-case-table-wrap"><table className="pd-table patient-case-table"><thead><tr><th>{copy['dashboardCaseId']}</th><th>{copy['dashboardCaseType']}</th><th>{copy['dashboardStatus']}</th></tr></thead><tbody>{loadedRecord!.cases.map(item=><tr key={item.id}><td>{item.mlcNumber}</td><td>{copy['library_'+item.caseType]??item.caseType}</td><td>{copy['formStatus_'+item.status]??item.status}</td></tr>)}</tbody></table></div>:<div className="patient-cases-empty"><strong>{copy['dashboardNoCases']}</strong><p>{copy['patientCasesAfterSave']??'Cases can be added after the patient record is saved.'}</p></div>}
          <div className="patient-save-summary"><strong>{patientId?(copy['patientSaveChanges']??'Save patient changes'):(copy['patientRegisterAction']??'Register patient')}</strong><p>{copy['patientDetailsConfirmHint']??'Review the patient details, then save the record.'}</p></div>
          {error&&<p className="wizard-error" role="alert">{copy['patientRegistrationFailed']}: {error}</p>}
        </section>}
      </section>
      <footer className="detail-form-actions"><button type="button" className="detail-form-cancel" onClick={onClose}>{copy['cancelStaff']??'Cancel'}</button>{step>0&&<button type="button" onClick={()=>setStep(current=>current-1)} disabled={busy}>{copy['staffBack']??'Back'}</button>}<button type="submit" data-voice-action={step===2?'save':'advance'} className="form-primary" disabled={busy||(step===0&&!canContinue)||(step===2&&(!identityValid||!photoValid))}>{step===2?(patientId?(copy['patientSaveChanges']??'Save changes'):(copy['patientRegisterAction']??'Register patient')):(copy['staffNextStep']??'Next')}</button></footer>
    </form>;
  }

  return <SideDrawer title={patientId?(copy['editPatientTitle']??'Edit patient'):(copy['newPatientTitle']??'Add new patient')}
    closeLabel={copy['drawerClose']??'Close'} backLabel={copy['staffBack']??'Back'} onClose={onClose} steps={page?undefined:steps} current={step} stepWord={copy['stepLabel']??'Step'} companion={page?undefined:companion} footer={loadState==='ready'?footer:undefined} variant={page?'page':'drawer'}>
    {loadState==='loading'?<p role="status">{copy['reportsLoading']}</p>:loadState==='error'?<p className="wizard-error" role="alert">{copy['formError_UNAVAILABLE']} <button type="button" onClick={()=>setLoadAttempt(current=>current+1)}>{copy['reportsRetry']}</button></p>:<form id="patient-registration-form" className={`patient-registration-wizard${page?' record-form-single':''}`} onSubmit={event=>void submit(event)}>
      {(page||step===0)&&<section className="patient-wizard-step" aria-labelledby="patient-step-identity">
        <header><h3 id="patient-step-identity">{copy['patientIdentityTitle']}</h3><p>{copy['patientIdentityHint']}</p></header>
        <div className="patient-photo-row"><Avatar name={name||copy['patientPhotoPlaceholder']||'Patient'} profileImageUrl={text(draft.profileImageUrl)}/><label>{copy['patientPhotoUrl']}<input type="text" inputMode="url" maxLength={1000} value={draft.profileImageUrl} onChange={event=>update('profileImageUrl',event.target.value)} placeholder="https://…"/><small>{copy['patientPhotoHint']}</small></label></div>
        {!photoValid&&<p className="wizard-error" role="alert">{copy['patientPhotoInvalid']}</p>}
        <label>{copy['formPatient']}<input autoFocus required minLength={3} maxLength={200} data-voice-entry="literal" value={draft.displayName} onChange={event=>update('displayName',event.target.value)} placeholder={copy['patientNamePlaceholder']}/></label>
        <fieldset className="patient-choice"><legend>{copy['patientSex']}</legend><div>{(['female','male','intersex'] as const).map(value=><label key={value} data-selected={draft.sex===value}><input type="radio" name="patient-sex" value={value} checked={draft.sex===value} onChange={()=>update('sex',value)}/>{copy['patientSex_'+value]}</label>)}</div></fieldset>
        <fieldset className="patient-age"><legend>{copy['patientAgeOrBirth']}</legend><div className="wizard-two-columns">
          <label>{copy['patientDateOfBirth']}<input type="date" max={today} value={draft.dateOfBirth} onChange={event=>update('dateOfBirth',event.target.value)}/></label>
          <label>{copy['patientAgeYears']}<input type="number" inputMode="numeric" min={0} max={130} disabled={!!draft.dateOfBirth} value={draft.ageYears} onChange={event=>update('ageYears',event.target.value)}/></label>
        </div><label className="wizard-check"><input type="checkbox" disabled={!!draft.dateOfBirth||!draft.ageYears} checked={draft.ageIsEstimate} onChange={event=>update('ageIsEstimate',event.target.checked)}/><span>{copy['patientAgeEstimate']}</span></label></fieldset>
      </section>}

      {(page||step===1)&&<section className="patient-wizard-step" aria-labelledby="patient-step-contact">
        <header><h3 id="patient-step-contact">{copy['patientContactTitle']}</h3><p>{copy['patientContactHint']}</p></header>
        <label>{copy['patientPhone']}<input type="tel" maxLength={50} value={draft.phone} onChange={event=>update('phone',event.target.value)} placeholder={copy['patientPhonePlaceholder']}/></label>
        <label>{copy['patientAddress']}<textarea maxLength={2000} rows={4} data-voice-entry="literal" value={draft.address} onChange={event=>update('address',event.target.value)} placeholder={copy['patientAddressPlaceholder']}/></label>
        <label>{copy['patientRegistrationSource']}<select value={draft.registrationSource} onChange={event=>update('registrationSource',event.target.value)}>{['walk_in','asha','police','referral','outreach','other'].map(value=><option key={value} value={value}>{copy['patientSource_'+value]}</option>)}</select></label>
        <label>{copy['patientRegistrationNotes']}<textarea maxLength={1000} rows={3} value={draft.registrationNotes} onChange={event=>update('registrationNotes',event.target.value)} placeholder={copy['patientRegistrationNotesHint']}/></label>
      </section>}

      {(page||step===2)&&<section className="patient-wizard-step" aria-labelledby="patient-step-medical">
        <header><h3 id="patient-step-medical">{copy['patientMedicalTitle']}</h3><p>{copy['patientMedicalHint']}</p></header>
        <label>{copy['patientIdentificationMarks']}<textarea maxLength={4000} rows={3} value={draft.identificationMarks} onChange={event=>update('identificationMarks',event.target.value)} placeholder={copy['patientListHint']}/></label>
        <label>{copy['patientAlerts']}<textarea maxLength={4000} rows={3} value={draft.alerts} onChange={event=>update('alerts',event.target.value)} placeholder={copy['patientListHint']}/></label>
        <label>{copy['patientPastIllness']}<textarea maxLength={4000} rows={3} value={draft.pastIllness} onChange={event=>update('pastIllness',event.target.value)}/></label>
        <label>{copy['patientMedications']}<textarea maxLength={4000} rows={3} value={draft.medications} onChange={event=>update('medications',event.target.value)}/></label>
        <label>{copy['patientAllergies']}<textarea maxLength={4000} rows={3} value={draft.allergies} onChange={event=>update('allergies',event.target.value)}/></label>
      </section>}

      {(page||step===3)&&<section className="patient-wizard-step" aria-labelledby="patient-step-review">
        <header><h3 id="patient-step-review">{copy['patientReviewTitle']}</h3><p>{patientId?(copy['patientEditReviewHint']??'Confirm the updated details before saving.') : copy['patientReviewHint']}</p></header>
        {!page&&<><div className="patient-review-person"><Avatar name={name} profileImageUrl={text(draft.profileImageUrl)}/><div><strong>{name}</strong><span>{copy['patientSex_'+draft.sex]} · {draft.dateOfBirth||draft.ageYears+' '+copy['patientYears']}</span></div></div>
        <dl className="drawer-review">
          <div><dt>{copy['patientPhone']}</dt><dd>{text(draft.phone)??'—'}</dd></div>
          <div><dt>{copy['patientAddress']}</dt><dd>{text(draft.address)??'—'}</dd></div>
          <div><dt>{copy['patientRegistrationSource']}</dt><dd>{copy['patientSource_'+draft.registrationSource]}</dd></div>
          <div><dt>{copy['patientAlerts']}</dt><dd>{lines(draft.alerts).join(' · ')||'—'}</dd></div>
          <div><dt>{copy['patientMedicalTitle']}</dt><dd>{[text(draft.pastIllness),text(draft.medications),text(draft.allergies)].filter(Boolean).join(' · ')||'—'}</dd></div>
        </dl></>}
        <label className="wizard-confirm" data-selected={confirmed}><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/><span><strong>{copy['patientConfirmTitle']}</strong><small>{copy['patientDetailsConfirmHint']??'I reviewed the patient details and confirmed they are correct.'}</small></span></label>
        {error&&<p className="wizard-error" role="alert">{copy['patientRegistrationFailed']}: {error}</p>}
      </section>}
    </form>}
  </SideDrawer>;
}
