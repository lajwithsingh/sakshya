import {directoryRef,matchesDirectoryQuery} from '../data/voiceDirectory.ts';
import {useEffect,useRef,useState} from 'react';
import {Avatar} from '../components/ProfileMenu.tsx';
import {workspace,workspaceFetch} from '../data/workspace.ts';
import {type Patient} from './AdminScreen.tsx';
import './patientDirectory.css';

type Row=Patient & {dateOfBirth:string|null;sex:string};
type Encounter={patientId:string;caseType:string;updatedAt:string;status:string};
type Props={initialQuery?:string;onAdd:()=>void;copy:Readonly<Record<string,string>>;recent:readonly Encounter[];revision:number;historyReady:boolean;onSelect:(id:string)=>void;onCount:(count:number)=>void};
const dateFormat=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'UTC'});
const pageSize=10;
const iconPaths={
  people:'M16 20v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M20 20v-2a4 4 0 0 0-3-3.87 M13.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0 M17 3.6a3.5 3.5 0 0 1 0 6.8',
  search:'M15 15l5 5 M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0',
  filter:'M3 7h8m4 0h6M3 17h3m4 0h11 M15 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M10 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  list:'M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1',
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  plus:'M12 5v14M5 12h14',next:'m9 5 7 7-7 7',prev:'m15 5-7 7 7 7',sort:'m7 10 5-5 5 5m-10 4 5 5 5-5',
} as const;
function Icon({name}:{name:keyof typeof iconPaths}){
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={iconPaths[name]}/></svg>;
}
export function PatientDirectory({copy,recent,revision,historyReady,onSelect,onCount,onAdd,initialQuery=''}:Props){
  const [rows,setRows]=useState<Row[]>([]),[load,setLoad]=useState<'loading'|'ready'|'failed'>('loading'),[attempt,retry]=useState(0);
  const [query,setQuery]=useState(initialQuery),[openOnly,setOpenOnly]=useState(false),[sex,setSex]=useState('all'),[descending,setDescending]=useState(false);
  const [view,setView]=useState<'list'|'grid'>('list'),[page,setPage]=useState(0);
  const filters=useRef<HTMLDetailsElement>(null);
  const isAsha = workspace.role === 'asha';
  const sexOptions = ['female','male','intersex','not_recorded'].filter(value => !isAsha || value !== 'male');
  useEffect(()=>{
    const abort=new AbortController();setLoad('loading');
    void workspaceFetch('/api/v1/caseload',{signal:abort.signal,cache:'no-store'}).then(async response=>{
      if(!response.ok)throw new Error();
      const {data}=await response.json();
      if(!abort.signal.aborted){
        const patients:Row[] = data;
        setRows(isAsha ? patients.filter(patient => patient.sex !== 'male') : patients);
        setLoad('ready');
      }
    }).catch(()=>{if(!abort.signal.aborted)setLoad('failed');});
    return ()=>abort.abort();
  },[revision,attempt,isAsha]);
  const latest=new Map<string,Encounter>(),openRecords=new Set<string>();
  for(const record of recent){
    if(!latest.has(record.patientId))latest.set(record.patientId,record);
    if(['draft','review'].includes(record.status))openRecords.add(record.patientId);
  }
  const needle=query.trim().toLocaleLowerCase();
  const filtered=rows.filter(row=>matchesDirectoryQuery(needle,row.displayName,row.patientNumber) && (!openOnly||openRecords.has(row.id)) && (sex==='all'||sex===row.sex))
    .sort((a,b)=>(descending?-1:1)*a.displayName.localeCompare(b.displayName,'en-IN')||a.id.localeCompare(b.id));
  const total=filtered.length, pages=Math.ceil(total/pageSize),currentPage=Math.min(page,Math.max(0,pages-1));
  const visible=filtered.slice(currentPage*pageSize,(currentPage+1)*pageSize);
  useEffect(()=>{onCount(load==='ready'?visible.length:0);},[visible.length,load,onCount]);
  function identity(row:Row){
    const duplicate=rows.some(other=>other.id!==row.id&&other.displayName===row.displayName);
    return <span className="pd-identity" data-tone={row.displayName.charCodeAt(0)%5}><Avatar name={row.displayName} profileImageUrl={row.profileImageUrl}/><span>{row.displayName}{duplicate&&<small>{row.patientNumber}</small>}</span></span>;
  }
  function status(record?:Encounter){
    if(!historyReady||!record)return <span className="pd-quiet">—</span>;
    return <span className="pd-status" data-status={record.status}>{copy['dashboardStatus_'+record.status]??record.status}</span>;
  }
  return <section className="pd-panel" ref={directoryRef({
    kind:'patient',query,state:load==='failed'?'error':load,
    search:value=>{setOpenOnly(false);setSex('all');setPage(0);setQuery(value);},
    rows:()=>filtered.map(row=>({id:row.id,name:row.displayName,reference:row.patientNumber,
      details:[row.dateOfBirth??'',copy['patientSex_'+row.sex]??row.sex].filter(Boolean),open:()=>onSelect(row.id)})),
  })} data-testid="patient-registry" data-search-count={load==='ready'?total:undefined} aria-label={copy['myPatients']}>
    <header className="pd-head"><h1>{copy['myPatients']}</h1>
      <label className="pd-search"><Icon name="search"/><input type="search" aria-label={copy['patientLookupLabel']} placeholder={copy['patientLookupPlaceholder']} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/></label>
    </header>
    <div className="pd-tabs" role="group" aria-label={copy['pdRecordFilter']}>{[false,true].map(open=><button key={String(open)} type="button" aria-pressed={open===openOnly} disabled={open&&!historyReady} onClick={()=>{setOpenOnly(open);setPage(0);}}>{copy[open?'pdOpenRecords':'pdAllPatients']}</button>)}</div>
    <div className="pd-toolbar"><div className="pd-count" aria-live="polite"><span className="pd-count-icon"><Icon name="people"/></span><strong>{load==='ready'?total:'—'}</strong>{copy[total===1?'pdPatient':'pdPatients']}</div>
      <details className="pd-filters" ref={filters} onKeyDown={e=>{if(e.key==='Escape'&&filters.current){filters.current.open=false;filters.current.querySelector('summary')?.focus();}}}><summary><Icon name="filter"/>{copy['pdFilters']}{sex!=='all'&&<b>1</b>}</summary>
        <div><label>{copy['patientSex']}<select value={sex} onChange={e=>{setSex(e.target.value);setPage(0);if(filters.current)filters.current.open=false;}}><option value="all">{copy['pdAll']}</option>{sexOptions.map(k=><option key={k} value={k}>{copy['patientSex_'+k]}</option>)}</select></label></div></details>
      <div className="pd-views" role="group" aria-label={copy['pdLayout']}>{(['grid','list'] as const).map(v=><button type="button" key={v} aria-label={copy[v==='grid'?'pdGrid':'pdList']} title={copy[v==='grid'?'pdGrid':'pdList']} aria-pressed={view===v} onClick={()=>setView(v)}><Icon name={v}/></button>)}</div>
      <button type="button" className="pd-add" onClick={onAdd}><Icon name="plus"/>{copy['pdAdd']}</button>
    </div>
    {load==='failed'?<p role="alert">{copy['patientLookup_error']} <button onClick={()=>retry(n=>n+1)}>{copy['reportsRetry']}</button></p>:load==='loading'?<p role="status">{copy['pdLoading']}</p>:!total?<p className="pd-empty" role="status" data-state="idle">{copy[rows.length?'pdNoMatches':'pdNoPatients']}</p>:
    view==='list'?<div className="pd-scroll" role="region" aria-label={copy['pdList']} tabIndex={0}><table className="pd-table"><thead><tr>
      <th scope="col" aria-sort={descending?'descending':'ascending'}><button onClick={()=>{setDescending(!descending);setPage(0);}}>{copy['pdName']}<Icon name="sort"/></button></th>
      {[copy['pdBirth'],copy['patientSex'],copy['pdLatest'],copy['pdRecordDate'],copy['dashboardStatus']].map(label=><th scope="col" key={label}>{label}</th>)}
    </tr></thead><tbody>{visible.map(row=>{const record=latest.get(row.id);return <tr key={row.id} className="pd-patient-row" onClick={()=>onSelect(row.id)}>
      <th scope="row"><button type="button" className="pd-open" data-patient-number={row.patientNumber} data-patient-name={row.displayName} onClick={event=>{event.stopPropagation();onSelect(row.id);}}>{identity(row)}</button></th>
      <td>{row.dateOfBirth?dateFormat.format(new Date(row.dateOfBirth)):'—'}</td><td>{copy['patientSex_'+row.sex]??'—'}</td><td>{historyReady&&record?record.caseType:'—'}</td><td>{historyReady&&record?record.updatedAt:'—'}</td><td>{status(record)}</td>
    </tr>;})}</tbody></table></div>:
    <ul className="pd-cards">{visible.map(row=><li key={row.id}><button className="pd-card-open" data-patient-number={row.patientNumber} data-patient-name={row.displayName} onClick={()=>onSelect(row.id)}>{identity(row)}<span>{(historyReady&&latest.get(row.id)?.caseType)||copy['registeredPatient']}</span>{status(latest.get(row.id))}</button></li>)}</ul>}
    {load==='ready'&&pages>1&&<footer className="pd-pages"><span>{currentPage*pageSize+1}–{Math.min((currentPage+1)*pageSize,total)} / {total}</span><button disabled={currentPage===0} aria-label={copy['pdPrevious']} onClick={()=>setPage(currentPage-1)}><Icon name="prev"/></button><button disabled={currentPage+1>=pages} aria-label={copy['nextPatients']} onClick={()=>setPage(currentPage+1)}><Icon name="next"/></button></footer>}
  </section>;
}
