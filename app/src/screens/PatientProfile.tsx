import { useEffect, useState } from 'react';

import type { PatientRecord } from '../../../server/records/types.ts';
import { Avatar } from '../components/ProfileMenu.tsx';
import { workspaceFetch as fetch } from '../data/workspace.ts';
import './patientProfile.css';

const dateFormat=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'UTC'});
const dateTimeFormat=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});

function shown(value:string|null|undefined):string{return value?.trim()||'—';}
function list(values:readonly string[]):string{return values.length?values.join(' · '):'—';}
type ProfileTab='information'|'medical'|'cases';

export function PatientProfile({id,revision,copy,onEdit}:{id:string;revision:number;copy:Record<string,string>;onEdit:()=>void}){
  const [record,setRecord]=useState<PatientRecord|null>(null);
  const [failed,setFailed]=useState(false);
  const [attempt,retry]=useState(0);
  const [activeTab,setActiveTab]=useState<ProfileTab>('information');
  useEffect(()=>{
    const controller=new AbortController();setFailed(false);setRecord(null);
    void fetch('/api/v1/patients/'+encodeURIComponent(id),{signal:controller.signal,cache:'no-store'})
      .then(async response=>{if(!response.ok)throw new Error();const payload=await response.json() as {data:PatientRecord};if(!controller.signal.aborted)setRecord(payload.data);})
      .catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return()=>controller.abort();
  },[id,attempt,revision]);
  if(failed)return <p role="alert">{copy['formError_UNAVAILABLE']} <button onClick={()=>retry(current=>current+1)}>{copy['reportsRetry']}</button></p>;
  if(!record)return <p role="status">{copy['reportsLoading']}</p>;
  const {patient,cases}=record;
  const profile='#patients?id='+patient.id;
  const age=patient.dateOfBirth?dateFormat.format(new Date(patient.dateOfBirth)):
    patient.ageYears===null||patient.ageYears===undefined?'—':`${patient.ageYears} ${copy['patientYears']}${patient.ageIsEstimate?' · '+(copy['estimated']??'estimated'):''}`;
  const source=patient.registration?.['source'];
  const tabs:[ProfileTab,string][]=[['information',copy['patientInformationTab']??'Patient information'],['medical',copy['patientMedicalTab']??'Medical background'],['cases',`${copy['patientCasesTab']??'Cases'} (${cases.length})`]];
  return <article className="patient-profile" data-open-record={id} data-report-reference={patient.patientNumber}>
    <header className="patient-profile-page-head">
      <nav className="patient-profile-breadcrumb" aria-label={copy['breadcrumbLabel']??'Breadcrumb'}>
        <a href="#patients">{copy['dashboardNavPatients']}</a>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5"/></svg>
        <span aria-current="page">{copy['patientDetails']??'Patient details'}</span>
      </nav>
      <h1>{copy['patientDetails']??'Patient details'}</h1>
    </header>
    <nav className="patient-profile-tabs" role="tablist" aria-label={copy['patientProfileSections']??'Patient profile sections'}>{tabs.map(([key,label])=><button key={key} type="button" role="tab" aria-selected={activeTab===key} aria-controls={`patient-tab-${key}`} id={`patient-tab-button-${key}`} onClick={()=>setActiveTab(key)}>{label}</button>)}</nav>
    <header className="patient-profile-hero">
      <div className="patient-profile-person"><Avatar name={patient.displayName} profileImageUrl={patient.profileImageUrl}/><div><h2>{patient.displayName}</h2><p><span>{patient.patientNumber}</span><i aria-hidden="true"/> {copy['patientSex_'+patient.sex]??patient.sex}<i aria-hidden="true"/> {age}</p></div></div>
      <div className="patient-profile-actions">
        <button className="patient-profile-edit" type="button" data-record-edit onClick={onEdit}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.8 3.7 16.3 7.2M4 16l3.2-.7 8.4-8.4a1.25 1.25 0 0 0 0-1.8l-.7-.7a1.25 1.25 0 0 0-1.8 0l-8.4 8.4L4 16Z"/></svg>{copy['editPatient']??'Edit patient'}</button>
        <a className="form-primary patient-profile-new-case" href={profile+'&panel=new-case'}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg>{copy['patientNewCase']??'New case'}</a>
      </div>
    </header>
    <section className="patient-profile-tab-panel" role="tabpanel" id={`patient-tab-${activeTab}`} aria-labelledby={`patient-tab-button-${activeTab}`}>
      {activeTab==='information'&&<>
        <div className="patient-profile-grid">
          <section className="patient-info-card"><header><span aria-hidden="true"><svg viewBox="0 0 20 20"><circle cx="10" cy="6.5" r="3"/><path d="M4.5 16c.6-3 2.4-4.5 5.5-4.5s4.9 1.5 5.5 4.5"/></svg></span><h2>{copy['patientIdentityTitle']}</h2></header><dl>
            <div><dt>{copy['patientNumber']??'Patient number'}</dt><dd>{patient.patientNumber}</dd></div>
            <div><dt>{copy['patientSex']}</dt><dd>{copy['patientSex_'+patient.sex]??patient.sex}</dd></div>
            <div><dt>{patient.dateOfBirth?copy['patientDateOfBirth']:copy['patientAgeYears']}</dt><dd>{age}</dd></div>
            <div><dt>{copy['patientIdentificationMarks']}</dt><dd>{list(patient.identificationMarks)}</dd></div>
          </dl></section>
          <section className="patient-info-card"><header><span aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M6.1 3.7 8 7.4 6.6 8.8c.8 1.8 2.2 3.2 4 4l1.4-1.4 3.7 1.9v2.2c0 .7-.6 1.2-1.2 1.2C8.2 16.7 3.3 11.8 3.3 5.5c0-.7.5-1.2 1.2-1.2h1.6Z"/></svg></span><h2>{copy['patientContactTitle']}</h2></header><dl>
            <div><dt>{copy['patientPhone']}</dt><dd>{shown(patient.phone)}</dd></div>
            <div><dt>{copy['patientAddress']}</dt><dd>{shown(patient.address)}</dd></div>
            <div><dt>{copy['patientRegistrationSource']}</dt><dd>{source?copy['patientSource_'+source]??source:'—'}</dd></div>
            <div><dt>{copy['patientRegistrationNotes']}</dt><dd>{shown(patient.registration?.['notes'])}</dd></div>
          </dl></section>
        </div>
      </>}
      {activeTab==='medical'&&<section className="patient-info-card patient-medical-card"><header><span aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M10 16s-6-3.5-6-8a3.5 3.5 0 0 1 6-2.4A3.5 3.5 0 0 1 16 8c0 4.5-6 8-6 8Z"/></svg></span><h2>{copy['patientMedicalTitle']}</h2></header><dl>
        <div><dt>{copy['patientAlerts']}</dt><dd>{list(patient.alerts)}</dd></div>
        <div><dt>{copy['patientPastIllness']}</dt><dd>{shown(patient.background.pastIllness)}</dd></div>
        <div><dt>{copy['patientMedications']}</dt><dd>{shown(patient.background.medications)}</dd></div>
        <div><dt>{copy['patientAllergies']}</dt><dd>{shown(patient.background.allergies)}</dd></div>
        <div><dt>{copy['patientIdentificationMarks']}</dt><dd>{list(patient.identificationMarks)}</dd></div>
      </dl></section>}
      {activeTab==='cases'&&<section className="patient-cases"><header><div><span>{copy['patientHistory']??'Clinical history'}</span><h2>{copy['dashboardNavCases']}</h2></div><strong className="patient-cases-count">{cases.length}</strong></header>
        {cases.length===0?<div className="patient-cases-empty"><strong>{copy['dashboardNoCases']}</strong><p>{copy['patientNoCasesHint']??'Start the first case or visit from this patient record.'}</p></div>:
        <div className="pd-scroll patient-case-table-wrap"><table className="pd-table patient-case-table"><thead><tr><th>{copy['dashboardCaseId']}</th><th>{copy['dashboardCaseType']}</th><th>{copy['formArrivalTime']}</th><th>{copy['responsibleOfficer']}</th><th>{copy['visitHistory']}</th><th>{copy['dashboardStatus']}</th></tr></thead><tbody>{cases.map(item=><tr key={item.id}>
          <td data-label={copy['dashboardCaseId']}><a data-record-name={patient.displayName} data-record-number={item.mlcNumber} href={'#case-history?id='+item.id}>{item.mlcNumber}</a></td>
          <td data-label={copy['dashboardCaseType']}>{copy['library_'+item.caseType]??item.caseType}</td>
          <td data-label={copy['formArrivalTime']}>{dateTimeFormat.format(new Date(item.visits?.[0]?.arrivedAt??item.createdAt))}</td>
          <td data-label={copy['responsibleOfficer']}>{item.officerName??'—'}</td>
          <td data-label={copy['visitHistory']}>{item.visits?.length??1}</td>
          <td data-label={copy['dashboardStatus']}><span className="pd-status" data-status={item.status==='in_review'?'review':item.status==='finalised'?'ready':item.status}>{copy['formStatus_'+item.status]??copy['dashboardStatus_'+(item.status==='in_review'?'review':item.status==='finalised'?'ready':item.status)]??item.status}</span></td>
        </tr>)}</tbody></table></div>}
      </section>}
    </section>
  </article>;
}
