import {directoryRef,matchesDirectoryQuery} from '../data/voiceDirectory.ts';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import '@fontsource-variable/manrope';

import en from '../../i18n/en.json';
import {Avatar} from '../components/ProfileMenu.tsx';
import {newStaffBody,type StaffKind} from '../data/drawer.ts';
import {workspace,workspaceFetch} from '../data/workspace.ts';
import './staffForm.css';

type Staff={id:string;displayName:string;profileImageUrl:string|null;designation:string;registrationNumber:string;council?:string|null;qualification?:string|null;active:boolean;kind:StaffKind};
export const staffKinds:StaffKind[]=['officers','admins','asha-workers'];
const titles:Record<StaffKind,string>={officers:en.dashboardMedicalOfficersTitle,admins:en.adminsTitle,'asha-workers':en.ashaWorkers};
const addTitles:Record<StaffKind,string>={officers:en.addOfficerTitle,admins:en.addAdminTitle,'asha-workers':en.addAshaTitle};
const hints:Record<StaffKind,string>={officers:en.staffRoleHint_officers,admins:en.staffRoleHint_admins,'asha-workers':en.staffRoleHint_asha};
export const roleName=(kind:StaffKind)=>kind==='officers'?en.roleOfficer:kind==='admins'?en.roleAdmin:en.roleAsha;
const isKind=(value:string|null):value is StaffKind=>staffKinds.includes(value as StaffKind);
function StaffTypeIcon({kind}:{readonly kind:StaffKind}){return <svg viewBox="0 0 24 24" aria-hidden="true">{kind==='officers'?<><path d="M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"/><path d="M5 21a7 7 0 0 1 14 0M18 8v4m-2-2h4"/></>:kind==='admins'?<><path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-5"/></>:<><path d="M4 20v-8l8-7 8 7v8M9 20v-5h6v5"/><path d="M7 9V5h3"/></>}</svg>}

/** Staff directory and its page-level create/edit workflow. */
export function AdminRoster({params,canManage,setPanel}:{params:URLSearchParams;canManage:boolean;setPanel:(next:Record<string,string>|null)=>void}){
  const initial=params.get('kind');
  const [filter,setFilter]=useState<StaffKind|'all'>(isKind(initial)&&!params.get('panel')?initial:'all');
  const [query,setQuery]=useState(params.get('q')??''),[staff,setStaff]=useState<Staff[]>([]);
  const [removing,setRemoving]=useState<Staff|null>(null);
  const [revision,refresh]=useState(0),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const panel=params.get('panel'),staffId=params.get('staff');
  const editing=canManage&&panel==='staff'&&staffId?staff.find(person=>person.id===staffId)??null:null;
  const viewing=panel==='staff-details'&&staffId?staff.find(person=>person.id===staffId)??null:null;
  useEffect(()=>{if(removing)dialog.current?.showModal();else dialog.current?.close();},[removing]);
  useEffect(()=>{
    const abort=new AbortController();setLoading(true);setError(false);
    void Promise.all(staffKinds.map(async kind=>{
      const response=await workspaceFetch('/api/v1/admin/'+kind,{signal:abort.signal,cache:'no-store'});if(!response.ok)throw new Error();
      const {data}=await response.json();return(data as Omit<Staff,'kind'>[]).map(person=>({...person,kind}));
    })).then(groups=>{if(!abort.signal.aborted)setStaff(groups.flat());}).catch(()=>{if(!abort.signal.aborted)setError(true);}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
    return()=>abort.abort();
  },[revision]);
  async function mutate(path:string,method:string,body?:object){
    setBusy(true);setError(false);
    try{const response=await workspaceFetch('/api/v1/admin/'+path,{method,...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});if(!response.ok)throw new Error();setRemoving(null);refresh(value=>value+1);return true;}
    catch{setError(true);return false;}finally{setBusy(false);}
  }
  const visible=staff.filter(person=>(filter==='all'||filter===person.kind)&&matchesDirectoryQuery(query,person.displayName,person.registrationNumber??''));

  if(canManage&&panel==='staff'){
    if(staffId&&loading)return <section className="case-details staff-form-page"><p className="staff-form-state" role="status">{en.reportsLoading}</p></section>;
    if(staffId&&!editing)return <section className="case-details staff-form-page"><header className="case-details-page-head"><nav><a href="#staff">{en.staffPageTitle}</a><span>›</span><span>{en.editStaff}</span></nav><h1>{en.editStaff}</h1></header><p className="staff-form-state" role="alert">{en.staffError} <button type="button" onClick={()=>setPanel(null)}>{en.staffBack}</button></p></section>;
    return <StaffFormPage key={staffId??'new'} editing={editing} initialKind={isKind(initial)?initial:'officers'} close={()=>editing?setPanel({panel:'staff-details',kind:editing.kind,staff:editing.id}):setPanel(null)} saved={kind=>{refresh(value=>value+1);setQuery('');setFilter(kind);editing?setPanel({panel:'staff-details',kind,staff:editing.id}):setPanel(null);}}/>;
  }
  if(panel==='staff-details'){
    if(loading)return <section className="case-details staff-form-page"><p className="staff-form-state" role="status">{en.reportsLoading}</p></section>;
    if(!viewing)return <section className="case-details staff-form-page"><header className="case-details-page-head"><nav><a href="#staff">{en.staffPageTitle}</a><span>›</span><span>Staff details</span></nav><h1>Staff details</h1></header><p className="staff-form-state" role="alert">{en.staffError} <button type="button" onClick={()=>setPanel(null)}>{en.staffBack}</button></p></section>;
    return <><StaffDetailsPage person={viewing} canManage={canManage} busy={busy} back={()=>setPanel(null)} edit={()=>setPanel({panel:'staff',kind:viewing.kind,staff:viewing.id})} toggle={()=>void mutate(viewing.kind+'/'+viewing.id+'/activation','POST',{active:!viewing.active})} remove={()=>setRemoving(viewing)}/><dialog className="profile-dialog" ref={dialog} aria-labelledby="profile-dialog-title" onCancel={event=>{event.preventDefault();if(!busy)setRemoving(null);}}>{removing&&<><h2 id="profile-dialog-title">{en.removeProfile}</h2><p><strong>{removing.displayName}</strong></p><p>{en.removeProfileHint}</p><div className="dialog-actions"><button disabled={busy} onClick={()=>setRemoving(null)}>{en.cancelStaff}</button><button disabled={busy} className="danger-action" onClick={()=>void mutate(removing.kind+'/'+removing.id,'DELETE').then(removed=>{if(removed)setPanel(null);})}>{en.removeProfile}</button></div>{error&&<p role="alert">{en.staffError}</p>}</>}</dialog></>;
  }

  return <section className="people-page staff-directory-page" data-testid="staff-directory" ref={directoryRef({
    kind:'staff',query,state:error?'error':loading?'loading':'ready',search:value=>{setFilter('all');setQuery(value);},
    rows:()=>visible.map(person=>({id:person.id,name:person.displayName,reference:person.registrationNumber??'',
      details:[roleName(person.kind),person.designation].filter(Boolean),open:()=>setPanel({panel:'staff-details',kind:person.kind,staff:person.id})})),
  })}>
    <header className="directory-heading"><div><h1>{canManage?en.staffPageTitle:en.userManagement}</h1><p>{canManage?en.staffPageHint:en.staffReadOnlyHint}</p></div>
      {canManage&&<button className="primary-action" onClick={()=>setPanel({panel:'staff',kind:filter==='all'?'officers':filter})}><span aria-hidden="true">＋</span>{en.addStaffTitle}</button>}</header>
    <nav className="directory-tabs" aria-label={en.profileRole}>{(['all',...staffKinds] as const).map(kind=><button type="button" key={kind} aria-current={filter===kind?'page':undefined} onClick={()=>setFilter(kind)}>{kind==='all'?en.allStaff:titles[kind]}</button>)}</nav>
    <div className="directory-tools"><label className="search-control"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg><input type="search" value={query} aria-label={en.findStaff} placeholder={en.findStaff} onChange={event=>setQuery(event.target.value)}/></label><span className="staff-result-count"><strong>{visible.length}</strong> {en.allStaff}</span></div>
    {error&&!removing&&<p role="alert">{en.staffError} <button onClick={()=>refresh(value=>value+1)}>{en.reportsRetry}</button></p>}
    {!loading&&!error&&!visible.length&&<p role="status">{en.noStaff}</p>}
    <div className="staff-table-wrap"><table className="staff-table">
      <thead><tr><th scope="col">{en.staffName}</th><th scope="col">{en.profileRole}</th><th scope="col">{en.officerRegistration}</th><th scope="col">{en.dashboardStatus}</th></tr></thead>
      <tbody>{visible.map(person=><tr className="staff-record-row" data-record-name={person.displayName} data-record-number={person.registrationNumber||undefined} key={person.kind+person.id} tabIndex={0} onClick={()=>setPanel({panel:'staff-details',kind:person.kind,staff:person.id})} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();setPanel({panel:'staff-details',kind:person.kind,staff:person.id});}}}>
        <th scope="row"><span className="staff-identity"><Avatar name={person.displayName} profileImageUrl={person.profileImageUrl}/><span className="staff-name-copy"><strong>{person.displayName}</strong><small>{person.designation}</small></span>{person.id===workspace.account&&<small className="staff-you">{en.staffYou}</small>}</span></th>
        <td>{roleName(person.kind)}</td><td>{person.kind==='officers'?<>{person.registrationNumber}{person.council&&<small className="staff-council">{person.council}</small>}</>:'—'}</td>
        <td><span className="staff-state" data-active={person.active}>{person.active?en.officerActive:en.officerInactive}</span></td>
      </tr>)}</tbody></table></div>
    <dialog className="profile-dialog" ref={dialog} aria-labelledby="profile-dialog-title" onCancel={event=>{event.preventDefault();if(!busy)setRemoving(null);}}>
      {removing&&<><h2 id="profile-dialog-title">{en.removeProfile}</h2><p><strong>{removing.displayName}</strong></p><p>{en.removeProfileHint}</p>
        <div className="dialog-actions"><button disabled={busy} onClick={()=>setRemoving(null)}>{en.cancelStaff}</button><button disabled={busy} className="danger-action" onClick={()=>void mutate(removing.kind+'/'+removing.id,'DELETE').then(removed=>{if(removed)setPanel(null);})}>{en.removeProfile}</button></div>{error&&<p role="alert">{en.staffError}</p>}</>}
    </dialog>
  </section>;
}

function StaffDetailsPage({person,canManage,busy,back,edit,toggle,remove}:{readonly person:Staff;readonly canManage:boolean;readonly busy:boolean;readonly back:()=>void;readonly edit:()=>void;readonly toggle:()=>void;readonly remove:()=>void}){
  return <article className="case-details staff-details-page" data-open-record={person.id}>
    <header className="case-details-page-head"><nav aria-label="Breadcrumb"><button type="button" onClick={back}>{en.staffPageTitle}</button><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5"/></svg><span aria-current="page">Staff details</span></nav><h1>Staff details</h1></header>
    <nav className="case-details-tabs" aria-label="Staff profile sections"><span aria-current="page">Staff information</span></nav>
    <header className="case-details-hero"><div className="case-details-patient"><Avatar name={person.displayName} profileImageUrl={person.profileImageUrl}/><div><h2>{person.displayName}</h2><p><strong>{roleName(person.kind)}</strong><i aria-hidden="true"/>{person.designation}</p></div></div>{canManage&&<div className="case-details-actions"><span className="staff-state" data-active={person.active}>{person.active?en.officerActive:en.officerInactive}</span><button className="case-details-edit" type="button" data-record-edit onClick={edit}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.8 3.7 16.3 7.2M4 16l3.2-.7 8.4-8.4a1.25 1.25 0 0 0 0-1.8l-.7-.7a1.25 1.25 0 0 0-1.8 0l-8.4 8.4L4 16Z"/></svg>{en.editStaff}</button></div>}</header>
    <section className="case-details-panel staff-details-panel"><section className="staff-details-card"><header><span className="metric-icon" data-kind={person.kind}><StaffTypeIcon kind={person.kind}/></span><h2>Professional information</h2></header><dl className="case-details-fields"><div><dt>{en.staffName}</dt><dd>{person.displayName}</dd></div><div><dt>{en.profileRole}</dt><dd>{roleName(person.kind)}</dd></div><div><dt>{en.officerDesignation}</dt><dd>{person.designation}</dd></div><div><dt>{en.dashboardStatus}</dt><dd><span className="staff-state" data-active={person.active}>{person.active?en.officerActive:en.officerInactive}</span></dd></div>{person.kind==='officers'&&<><div><dt>{en.officerRegistration}</dt><dd>{person.registrationNumber||'—'}</dd></div><div><dt>{en.officerCouncil}</dt><dd>{person.council||'—'}</dd></div><div><dt>{en.officerQualification}</dt><dd>{person.qualification||'—'}</dd></div></>}</dl></section></section>
    {canManage&&person.id!==workspace.account&&<footer className="staff-details-management"><button type="button" disabled={busy} onClick={toggle}>{person.active?en.officerDeactivate:en.officerActivate}</button><button type="button" className="danger-action" disabled={busy} onClick={remove}>{en.removeProfile}</button></footer>}
  </article>;
}

function StaffFormPage({editing,initialKind,close,saved}:{readonly editing:Staff|null;readonly initialKind:StaffKind;readonly close:()=>void;readonly saved:(kind:StaffKind)=>void}){
  const [kind,setKind]=useState<StaffKind>(editing?.kind??initialKind),[step,setStep]=useState(0);
  const [fields,setFields]=useState({displayName:editing?.displayName??'',email:'',designation:editing?.designation??roleName(initialKind),registrationNumber:editing?.registrationNumber??'',council:editing?.council??'',qualification:editing?.qualification??''});
  const [busy,setBusy]=useState(false),[error,setError]=useState(false);
  const tabs=[en.staffStepRole,en.staffStepInfo,en.staffStepReview],modeTitle=editing?en.editStaff:addTitles[kind];
  const infoValid=fields.displayName.trim().length>=2&&fields.designation.trim().length>=2&&(editing!==null||fields.email.includes('@'))&&(kind!=='officers'||(fields.registrationNumber.trim().length>=2&&fields.council.trim().length>=2));
  function chooseKind(next:StaffKind){if(editing)return;setKind(next);setFields(current=>({...current,designation:roleName(next),registrationNumber:next==='officers'?current.registrationNumber:'',council:next==='officers'?current.council:'',qualification:next==='officers'?current.qualification:''}));}
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(step<2){if(event.currentTarget.reportValidity())setStep(current=>current+1);return;}
    if(!infoValid)return;setBusy(true);setError(false);
    const body=editing?{displayName:fields.displayName.trim(),designation:fields.designation.trim(),...(kind==='officers'?{registrationNumber:fields.registrationNumber.trim(),council:fields.council.trim(),...(fields.qualification.trim()?{qualification:fields.qualification.trim()}:{})}:{})}:newStaffBody(kind,fields.designation.trim(),fields);
    try{const response=await workspaceFetch('/api/v1/admin/'+kind+(editing?'/'+editing.id:''),{method:editing?'PATCH':'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});if(!response.ok)throw new Error();saved(kind);}catch{setError(true);}finally{setBusy(false);}
  }
  return <form data-edit-record={editing?.id} className="case-details case-details-form staff-form-page" onSubmit={event=>void submit(event)}>
    <header className="case-details-page-head"><nav aria-label="Breadcrumb"><a href="#staff">{en.staffPageTitle}</a><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5"/></svg><span aria-current="page">{modeTitle}</span></nav><h1>{en.staffName}</h1></header>
    <nav className="case-details-tabs" role="tablist" aria-label={en.staffPageTitle}>{tabs.map((label,index)=><button key={label} type="button" role="tab" aria-selected={step===index} onClick={()=>setStep(index)}>{label}</button>)}</nav>
    <header className="case-details-hero staff-form-hero"><div className="case-details-patient"><Avatar name={fields.displayName||en.addStaffTitle} profileImageUrl={editing?.profileImageUrl}/><div><h2>{fields.displayName||en.addStaffTitle}</h2><p><strong>{roleName(kind)}</strong><i aria-hidden="true"/>{fields.designation||roleName(kind)}</p></div></div><div className="case-details-mode"><span>{editing?(en.editStaff):(en.addStaffTitle)}</span><strong>{modeTitle}</strong></div></header>
    <section className="case-details-panel staff-form-panel" role="tabpanel">
      {step===0&&<section className="staff-form-section"><header><span>{en.profileRole}</span><h2>{editing?roleName(kind):en.staffStepRole}</h2><p>{hints[kind]}</p></header>
        {editing?<dl className="case-overview-grid"><div><dt>{en.profileRole}</dt><dd>{roleName(kind)}</dd></div><div><dt>{en.dashboardStatus}</dt><dd><span className="staff-state" data-active={editing.active}>{editing.active?en.officerActive:en.officerInactive}</span></dd></div><div><dt>{en.staffName}</dt><dd>{editing.displayName}</dd></div></dl>
          :<fieldset className="staff-role-grid"><legend className="sr-only">{en.profileRole}</legend>{staffKinds.map(option=><label key={option} data-selected={kind===option}><input type="radio" name="staff-kind" value={option} checked={kind===option} onChange={()=>chooseKind(option)}/><span className="metric-icon" data-kind={option}><StaffTypeIcon kind={option}/></span><span><strong>{roleName(option)}</strong><small>{hints[option]}</small></span></label>)}</fieldset>}
      </section>}
      {step===1&&<section className="staff-form-section"><header><span>{en.staffStepInfo}</span><h2>{en.staffName}</h2><p>{hints[kind]}</p></header><dl className="staff-form-fields">
        <div><dt>{en.staffName}</dt><dd><input autoFocus required minLength={2} maxLength={200} data-voice-entry="literal" value={fields.displayName} onChange={event=>setFields({...fields,displayName:event.target.value})}/></dd></div>
        {!editing&&<div><dt>{en.officerEmail}</dt><dd><input type="email" required maxLength={255} value={fields.email} onChange={event=>setFields({...fields,email:event.target.value})}/></dd></div>}
        <div><dt>{en.profileRole}</dt><dd><input required minLength={2} maxLength={120} data-voice-entry="literal" value={fields.designation} onChange={event=>setFields({...fields,designation:event.target.value})}/></dd></div>
        {kind==='officers'&&<><div><dt>{en.officerRegistration}</dt><dd><input required minLength={2} maxLength={80} data-voice-entry="literal" value={fields.registrationNumber} onChange={event=>setFields({...fields,registrationNumber:event.target.value})}/></dd></div><div><dt>{en.officerCouncil}</dt><dd><input required minLength={2} maxLength={120} data-voice-entry="literal" value={fields.council} onChange={event=>setFields({...fields,council:event.target.value})} placeholder={en.officerCouncilHint}/></dd></div><div><dt>{en.officerQualification}</dt><dd><input minLength={2} maxLength={120} data-voice-entry="literal" value={fields.qualification} onChange={event=>setFields({...fields,qualification:event.target.value})} placeholder={en.officerQualificationHint}/></dd></div></>}
      </dl></section>}
      {step===2&&<section className="staff-form-section staff-review"><header><span>{en.staffStepReview}</span><h2>{modeTitle}</h2><p>{editing?'Review the updated staff details before saving.':'Review the profile before adding this staff member.'}</p></header><section className="case-review-summary"><div><strong>{roleName(kind)}</strong><span>{en.profileRole}</span></div><div><strong>{fields.displayName||'—'}</strong><span>{en.staffName}</span></div><div><strong>{editing?.active===false?en.officerInactive:en.officerActive}</strong><span>{en.dashboardStatus}</span></div></section><dl className="case-details-fields"><div><dt>{en.profileRole}</dt><dd>{fields.designation}</dd></div>{!editing&&<div><dt>{en.officerEmail}</dt><dd>{fields.email||'—'}</dd></div>}{kind==='officers'&&<><div><dt>{en.officerRegistration}</dt><dd>{fields.registrationNumber||'—'}</dd></div><div><dt>{en.officerCouncil}</dt><dd>{fields.council||'—'}</dd></div><div><dt>{en.officerQualification}</dt><dd>{fields.qualification||'—'}</dd></div></>}</dl></section>}
      {error&&<p className="wizard-error" role="alert">{en.staffError}</p>}
    </section>
    <footer className="detail-form-actions"><button type="button" className="detail-form-cancel" onClick={close}>{en.cancelStaff}</button>{step>0&&<button type="button" disabled={busy} onClick={()=>setStep(current=>current-1)}>{en.staffBack}</button>}<button type="submit" data-voice-action={step===2?'save':'advance'} className="form-primary" disabled={busy||(step===2&&!infoValid)}>{step===2?en.saveProfile:en.staffNextStep}</button></footer>
  </form>;
}
