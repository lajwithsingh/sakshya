import {directoryRef,matchesDirectoryQuery} from '../data/voiceDirectory.ts';
import {useEffect,useState} from 'react';

import type {FormField} from '../../../server/records/formFields.ts';
import type {CaseSummary,CaseVisit,PatientDetails,PatientRecord,ReportEntry,SavedReport} from '../../../server/records/types.ts';
import {ArchivedReport,type PrintableCaseRecord,type PrintableOfficer,type PrintableVisit} from '../components/ArchivedReport.tsx';
import {Avatar} from '../components/ProfileMenu.tsx';
import {workspace,workspaceFetch as fetch} from '../data/workspace.ts';
import './reports.css';

interface Props {
  readonly id?:string;
  readonly copy:Record<string,string>;
  readonly query?:string;
  readonly patientNumber?:string;
  readonly revision:number;
  readonly onCount?:(count:number)=>void;
  readonly onQueryChange?:(value:string)=>void;
}

const reportDate=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'});
interface CaseDetailPayload {readonly record:CaseSummary;readonly fields:readonly FormField[];readonly activity:readonly {readonly at:string;readonly type:string;readonly path?:string;readonly source:string}[]}
interface VisitDetailPayload {readonly visit:CaseVisit;readonly details:Readonly<Record<string,unknown>>;readonly fields:readonly FormField[]}
function comparableName(value:string):string{return value.replace(/^dr\.?\s+/i,'').replace(/\s+/g,' ').trim().toLocaleLowerCase();}
function reportDoctorName(html:string):string{
  const document=new DOMParser().parseFromString(html,'text/html');
  for(const heading of document.querySelectorAll('th'))if(heading.textContent?.trim().toLocaleLowerCase()==='medical officer')return heading.nextElementSibling?.textContent?.trim()??'';
  return document.querySelector('.signature-cell strong')?.textContent?.trim()??'';
}

export function CompletedReports({id='',copy,query='',patientNumber,revision,onCount,onQueryChange}:Props){
  const asha = workspace.role === 'asha';
  const [latestVisits,setLatestVisits] = useState<Record<string,string>>({});
  const [entries,setEntries]=useState<ReportEntry[]>([]),[report,setReport]=useState<SavedReport|null>(null);
  const [patientPhotos,setPatientPhotos]=useState<Record<string,string|null>>({});
  const [patient,setPatient]=useState<PatientDetails|null>(null),[officer,setOfficer]=useState<PrintableOfficer|null>(null);
  const [caseRecord,setCaseRecord]=useState<PrintableCaseRecord|null>(null);
  const [status,setStatus]=useState<'loading'|'loaded'|'error'>('loading'),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();setStatus('loading');setReport(null);setPatient(null);setOfficer(null);setCaseRecord(null);setPatientPhotos({});
    void(async()=>{
      try{
        const url=id?'/api/v1/reports/'+encodeURIComponent(id):'/api/v1/reports'+(patientNumber?'?patient='+encodeURIComponent(patientNumber):'');
        const response=await fetch(url,{signal:controller.signal,cache:'no-store'});if(!response.ok)throw new Error();
        const payload=await response.json() as {data:SavedReport|ReportEntry[]};if(controller.signal.aborted)return;
        if(!id){
          const all = payload.data as ReportEntry[];
          const listed = asha ? all.filter(item => item.caseType === 'antenatal') : all;
          setEntries(listed);setLatestVisits({});setStatus('loaded');
          const patientIds=[...new Set(listed.map(item=>item.patientId))];
          const photos=await Promise.all(patientIds.map(async patientId=>{
            try {
              const result=await fetch('/api/v1/patients/'+encodeURIComponent(patientId),{signal:controller.signal,cache:'no-store'});
              if(!result.ok)throw new Error();
              const record=(await result.json() as {data:PatientRecord}).data;
              return {patientId,photo:record.patient.profileImageUrl,cases:record.cases};
            } catch {return {patientId,photo:null,cases:[]};}
          }));
          if(!controller.signal.aborted){
            setPatientPhotos(Object.fromEntries(photos.map(row=>[row.patientId,row.photo])));
            if(asha)setLatestVisits(Object.fromEntries(photos.flatMap(row=>row.cases.flatMap(record=>{
              const visit=record.visits?.at(-1);
              return visit ? [[record.id,visit.arrivedAt]] : [];
            }))));
          }
          return;
        }
        const saved=payload.data as SavedReport;
        if(asha && saved.caseType !== 'antenatal')throw new Error();
        const maternal=saved.caseType==='antenatal';
        setReport(saved);
        if(!maternal)setStatus('loaded');
        const doctorName=reportDoctorName(saved.html);
        const [patientResult,officerResult,caseResult]=await Promise.allSettled([
          fetch('/api/v1/patients/'+encodeURIComponent(saved.patientId),{signal:controller.signal,cache:'no-store'}).then(async result=>{if(!result.ok)throw new Error();return (await result.json() as {data:PatientRecord}).data.patient;}),
          maternal ? Promise.resolve<PrintableOfficer[]>([]) : fetch('/api/v1/admin/officers',{signal:controller.signal,cache:'no-store'}).then(async result=>{if(!result.ok)throw new Error();return (await result.json() as {data:PrintableOfficer[]}).data;}),
          fetch('/api/v1/forms/'+encodeURIComponent(saved.caseId),{signal:controller.signal,cache:'no-store'}).then(async result=>{if(!result.ok)throw new Error();return (await result.json() as {data:CaseDetailPayload}).data;}),
        ]);
        if(controller.signal.aborted)return;
        if(patientResult.status==='fulfilled')setPatient(patientResult.value);
        const assignedOfficerName=caseResult.status==='fulfilled'?caseResult.value.record.officerName:'';
        const matched=officerResult.status==='fulfilled'?officerResult.value.find(person=>comparableName(person.displayName)===comparableName(assignedOfficerName||doctorName)):undefined;
        if(matched)setOfficer(matched);else if(assignedOfficerName)setOfficer({displayName:assignedOfficerName,profileImageUrl:comparableName(workspace.name)===comparableName(assignedOfficerName)?workspace.profileImageUrl:null,designation:copy['roleOfficer']??'Medical officer',registrationNumber:''});else if(comparableName(workspace.name)===comparableName(doctorName))setOfficer({displayName:workspace.name,profileImageUrl:workspace.profileImageUrl,designation:copy['roleOfficer']??'Medical officer',registrationNumber:''});
        if(maternal && caseResult.status==='rejected')throw new Error();
        if(caseResult.status==='fulfilled'){
          const visits=await Promise.allSettled((caseResult.value.record.visits??[]).map(visit=>fetch(`/api/v1/forms/${encodeURIComponent(saved.caseId)}/visits/${encodeURIComponent(visit.id)}`,{signal:controller.signal,cache:'no-store'}).then(async result=>{if(!result.ok)throw new Error();return (await result.json() as {data:VisitDetailPayload}).data as PrintableVisit;})));
          if(controller.signal.aborted)return;
          if(maternal && visits.some(result=>result.status==='rejected'))throw new Error();
          setCaseRecord({record:caseResult.value.record,fields:caseResult.value.fields,activity:caseResult.value.activity,visits:visits.flatMap(result=>result.status==='fulfilled'?[result.value]:[])});
          setStatus('loaded');
        }
      }catch{if(!controller.signal.aborted)setStatus('error');}
    })();
    return()=>controller.abort();
  },[id,patientNumber,revision,attempt,copy,asha]);
  const needle=query.trim().toLocaleLowerCase();
  const visible=entries.filter(item=>matchesDirectoryQuery(needle,[item.patientName,item.patientNumber,item.mlcNumber,item.caseType.replaceAll('_',' ')].join(' ')));
  useEffect(()=>{onCount?.(id?(report?1:0):visible.length);},[id,report,visible.length,onCount]);

  if(id)return <section className="reports-page report-detail-page" data-open-record={status==='loaded'&&report?.caseId===id?id:undefined} aria-label={copy['completedReports']}>
    <header className="report-detail-heading"><nav aria-label={copy['breadcrumbLabel']??'Breadcrumb'}><a href="#reports">{copy['dashboardNavReports']??'Reports'}</a><span aria-hidden="true">›</span><strong>{copy['reportDetails']??'Report details'}</strong></nav><h1>{copy['reportDetails']??'Report details'}</h1></header>
    {status==='loading'&&<p role="status">{copy['reportsLoading']}</p>}
    {status==='error'&&<p role="alert">{copy['reportsFailed']} <button type="button" onClick={()=>setAttempt(value=>value+1)}>{copy['reportsRetry']}</button></p>}
    {status==='loaded'&&report&&<ArchivedReport report={report} patient={patient} officer={officer} caseRecord={caseRecord} copy={copy}/>}
  </section>;

  return <section className="reports-page" ref={directoryRef({
    kind:'report',query,state:status==='loaded'?'ready':status==='error'?'error':'loading',search:value=>onQueryChange?.(value),
    rows:()=>visible.map(item=>({id:item.caseId,patientId:item.patientId,name:item.patientName,reference:item.mlcNumber,date:item.finalisedAt,
      details:[copy['library_'+item.caseType]??item.caseType,reportDate.format(new Date(item.finalisedAt)),item.patientNumber],
      open:()=>{window.location.hash='reports?id='+item.caseId;}})),
  })} aria-label={copy['completedReports']}>
    <header className="directory-heading reports-heading"><div><h1>{asha?'Antenatal reports':copy['dashboardNavReports']??'Reports'}</h1><p>{asha?'Review pregnancy records, antenatal visits and follow-up plans.':copy['reportsPageHint']??'Review finalised clinical records and prepare print-ready copies.'}</p></div></header>
    <nav className="directory-tabs" aria-label={copy['dashboardNavReports']??'Reports'}><button type="button" aria-current="page">{copy['completedReports']??'Completed reports'}</button></nav>
    <div className="reports-toolbar"><div className="pd-count" aria-live="polite"><span className="pd-count-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 3h8l4 4v14H7V3Zm8 0v5h4M10 13h6m-6 4h6"/></svg></span><strong>{status==='loading'?'…':visible.length}</strong>{copy['completedReports']??'Completed reports'}</div>
      <label className="pd-search reports-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg><input type="search" value={query} aria-label={copy['dashboardSearchLabel']} placeholder={copy['dashboardSearchPlaceholder']} onChange={event=>onQueryChange?.(event.target.value)}/></label></div>
    {status==='loading'&&<p className="reports-state" role="status">{copy['reportsLoading']}</p>}
    {status==='error'&&<p className="reports-state" role="alert">{copy['reportsFailed']} <button type="button" onClick={()=>setAttempt(value=>value+1)}>{copy['reportsRetry']}</button></p>}
    {status==='loaded'&&(visible.length?<div className="reports-table-wrap"><table className="pd-table reports-table">
      <thead><tr><th scope="col">{copy['dashboardPatient']??'Patient'}</th><th scope="col">{asha?'ANC reference':copy['caseMlrNumber']??'MLR number'}</th><th scope="col">{asha?'Latest visit':copy['caseType']??'Case type'}</th><th scope="col">{copy['reportFinalised']??'Finalised'}</th><th scope="col"><span className="sr-only">{copy['readFullReport']??'View report'}</span></th></tr></thead>
      <tbody>{visible.map(item=><tr key={item.caseId}>
        <th scope="row"><span className="report-patient-cell"><Avatar name={item.patientName} profileImageUrl={patientPhotos[item.patientId]}/><span><strong>{item.patientName}</strong><small>{item.patientNumber}</small></span></span></th>
        <td><strong className="report-reference">{item.mlcNumber}</strong></td>
        <td>{asha?(latestVisits[item.caseId]?reportDate.format(new Date(latestVisits[item.caseId]!)):'—'):copy['library_'+item.caseType]??item.caseType.replaceAll('_',' ')}</td>
        <td>{reportDate.format(new Date(item.finalisedAt))}</td>
        <td className="report-table-action"><a data-record-name={item.patientName} data-record-number={item.mlcNumber} href={'#reports?id='+item.caseId}>{copy['readFullReport']??'View report'}<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m7 4 6 6-6 6"/></svg></a></td>
      </tr>)}</tbody>
    </table></div>:<p className="reports-state">{copy['noCompletedReports']}</p>)}
  </section>;
}
