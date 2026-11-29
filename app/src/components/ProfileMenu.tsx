import {useEffect,useRef,useState} from 'react';
import en from '../../i18n/en.json';
import {workspace,workspaceFetch,type Persona} from '../data/workspace.ts';

export const roleLabels:Record<Persona,string>={admin:en.roleAdmin,'medical-officer':en.roleOfficer,asha:en.roleAsha};
export interface Profile { account:string; role:Persona; name:string; profileImageUrl?:string|null }
export function Avatar({name,profileImageUrl}:{name:string;profileImageUrl?:string|null|undefined}){
  const initials=name.replace(/^Dr\.?\s+/i,'').trim().split(/\s+/).slice(0,2).map(part=>part[0]).join('');
  return <span className="person-avatar" aria-hidden="true">{profileImageUrl
    ? <img src={profileImageUrl} alt="" referrerPolicy="no-referrer" /> : initials}</span>;
}
export function ProfileMenu({prototype,change}:{prototype:boolean;change:(profile:Profile)=>Promise<void>}){
  const [open,setOpen]=useState(false),[profiles,setProfiles]=useState<Profile[]>([]),[failed,setFailed]=useState(false);
  const root=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!open)return;
    const abort=new AbortController();
    setFailed(false);setProfiles([]);
    if(prototype)void workspaceFetch('/api/workspace/profiles',{signal:abort.signal,cache:'no-store'}).then(async response=>{
      if(!response.ok)throw new Error();
      const data=await response.json();
      if(!abort.signal.aborted)setProfiles(data.profiles);
    }).catch(()=>{if(!abort.signal.aborted)setFailed(true);});
    function outside(event:PointerEvent){if(!root.current?.contains(event.target as Node))setOpen(false);}
    function escape(event:KeyboardEvent){if(event.key==='Escape'){setOpen(false);button.current?.focus();}}
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return ()=>{abort.abort();document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[open,prototype]);
  const name=workspace.name||(workspace.role?roleLabels[workspace.role]:en.profileLabel);
  return <div className="profile-menu" ref={root}>
    <button type="button" className="profile-trigger" ref={button} aria-label={en.profileLabel+' · '+name}
      aria-expanded={open} aria-controls="profile-choices" onClick={()=>setOpen(!open)}><Avatar name={name} profileImageUrl={workspace.profileImageUrl}/><span className="profile-name" aria-hidden="true"><strong>{name}</strong>{workspace.role&&<small>{roleLabels[workspace.role]} · {en.workspaceLabel}</small>}</span><span aria-hidden="true">⌄</span></button>
    {open && <section id="profile-choices" className="profile-popover" aria-label={en.profileLabel}>
      <h2>{prototype?en.switchProfile:en.profileLabel}</h2>
      {prototype?profiles.map(p=><button key={p.account} type="button" aria-pressed={p.account===workspace.account} onClick={()=>{setOpen(false);if(p.account!==workspace.account)void change(p);}}>
        <Avatar name={p.name} profileImageUrl={p.profileImageUrl}/><span><strong>{p.name}</strong><small>{roleLabels[p.role]}</small></span>{p.account===workspace.account && <b aria-hidden="true">✓</b>}
      </button>):<p>{name} · {workspace.role&&roleLabels[workspace.role]}</p>}
      {prototype&&!profiles.length && <p role="status">{failed?en.workspaceServiceError:en.reportsLoading}</p>}
    </section>}
  </div>;
}
