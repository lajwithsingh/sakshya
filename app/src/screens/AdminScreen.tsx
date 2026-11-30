import {directoryRef} from '../data/voiceDirectory.ts';
import { workspace, workspaceFetch as fetch } from '../data/workspace.ts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { patientLookupState, type PatientLookupState } from '../data/hospitalDashboard.ts';
import {Avatar} from '../components/ProfileMenu.tsx';

type Copy = Readonly<Record<string, string>>;
export type Patient = { readonly id: string; readonly patientNumber: string; readonly displayName: string; readonly profileImageUrl: string | null; readonly sex: string };
type Officer = { readonly id: string; email: string | null; displayName: string; profileImageUrl: string | null; registrationNumber: string; designation: string; active: boolean };
async function requestPage<T>(url: string, init?: RequestInit): Promise<{data:T; nextCursor?:string|null}> {
  const response = await fetch(url, { cache: 'no-store', ...init });
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: string; nextCursor?:string|null };
  if (!response.ok) throw new Error(response.status === 403 ? 'FORBIDDEN' : payload.error ?? 'UNAVAILABLE');
  if (payload.data === undefined) throw new Error('UNAVAILABLE');
  return {data:payload.data,nextCursor:payload.nextCursor ?? null};
}
async function request<T>(url:string,init?:RequestInit):Promise<T>{
  return (await requestPage<T>(url,init)).data;
}

function statusCopy(copy: Copy, state: PatientLookupState): string {
  return copy['patientLookup_' + state] ?? state;
}

export function PatientRegistry({ copy, onSelect, revision, onCount, recent=[], initialQuery='', registrationOnly=false, allowCreate=true, patientFilter }: { readonly copy: Copy; readonly onSelect: (patientId: string) => void; revision: number; onCount:(count:number)=>void; initialQuery?:string; registrationOnly?:boolean; allowCreate?:boolean; patientFilter?:(patient:Patient)=>boolean; recent?:readonly {patientId:string;caseType:string;updatedAt:string;status:string}[] }) {
  const search = useRef<HTMLInputElement>(null);
  const [registering,setRegistering] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<Patient | null>(null);
  const [name, setName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [sex, setSex] = useState('');
  const [ageYears, setAgeYears] = useState('');
  const [ageIsEstimate, setAgeIsEstimate] = useState(true);
  const ageOrBirth = !!dateOfBirth || /^\d{1,3}$/.test(ageYears.trim()) && Number(ageYears) <= 130;
  const [confirmedNoMatch, setConfirmedNoMatch] = useState(false);
  const [settledQuery,setSettledQuery] = useState<string|null>(null);
  const [cursor,setCursor] = useState('');
  const [nextCursor,setNextCursor] = useState('');
  const length = query.trim().length;
  const waiting = (length===0 || length>=3) && settledQuery !== query.trim();
  const matches = patientFilter ? patients.filter(patientFilter) : patients;
  const state = patientLookupState(query, matches.length, loading || waiting, error, created !== null);
  useEffect(()=>{onCount(loading || error ? 0 : matches.length);},[matches.length,loading,error,onCount]);

  useEffect(() => {
    setCreated(null);
    setConfirmedNoMatch(false);
    setSettledQuery(null);
    const normalized = query.trim();
    if(registrationOnly && !normalized){setPatients([]);setLoading(false);setError('');setSettledQuery('');return;}
    if (normalized.length > 0 && normalized.length < 3) { setPatients([]); setLoading(false); setError(''); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true); setError('');
      const url = normalized ? '/api/v1/patients?q=' + encodeURIComponent(normalized) : '/api/v1/patient-directory';
      const page = cursor ? url+(normalized?'&':'?')+'cursor='+encodeURIComponent(cursor) : url;
      void requestPage<Patient[]>(page, { signal: controller.signal })
        .then(({data:rows,nextCursor}) => {
          if(controller.signal.aborted)return;
          setPatients(rows);setNextCursor(nextCursor ?? '');setSettledQuery(normalized);
          if(normalized && !rows.length)setName(normalized);
        })
        .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'UNAVAILABLE'); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, cursor, revision, registrationOnly]);

  async function createPatient(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!confirmedNoMatch || !sex || !ageOrBirth || state!=='empty' || name.trim()!==settledQuery) return;
    setLoading(true); setError('');
    try {
      const patient = await request<Patient>('/api/v1/patients', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({ displayName: name.trim(), profileImageUrl:null, dateOfBirth: dateOfBirth || null, sex,
          ...(!dateOfBirth && ageYears.trim() ? { ageYears: Number(ageYears), ageIsEstimate } : {}),
          phone:null,address:null,identificationMarks:[],alerts:[],registration:{source:'legacy'},
          background:{pastIllness:null,medications:null,allergies:null},
          summaryProvided: true, identityReadbackConfirmed: true, confirmedNoMatch: true }),
      });
      setCreated(patient); setPatients([patient]); onSelect(patient.id);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'UNAVAILABLE'); }
    finally { setLoading(false); }
  }

  const directRegistration = registrationOnly && allowCreate;

  return <section className="registry-panel" ref={directoryRef({
    kind:'patient',query,state:error?'error':loading||query.trim()!==settledQuery?'loading':'ready',more:!!nextCursor,
    search:value=>{setCursor('');setQuery(value);},
    rows:()=>matches.map(person=>({id:person.id,name:person.displayName,reference:person.patientNumber,
      details:[person.sex??''].filter(Boolean),open:()=>onSelect(person.id)})),
  })} data-testid={registrationOnly?'patient-registration':'patient-registry'}>
    {!registrationOnly && <header className="management-heading directory-heading"><div><h1>{copy['patientRegistryTitle']}</h1><p>{copy['patientRegistryHint']}</p></div>
      <button type="button" className="primary-action" onClick={()=>{setQuery('');setCursor('');setRegistering(true);search.current?.focus();}}><span aria-hidden="true">＋</span>{copy['patientCreateTitle']}</button></header>}
    {registering && !query && <p role="status">{copy['beginRegistration']}</p>}
    {!directRegistration && <label className={registrationOnly?'pd-search registry-compact-search':'management-search'}>{registrationOnly?<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></svg>:copy['patientLookupLabel']}
      <input ref={search} type="search" aria-label={copy['patientLookupLabel']} minLength={3} maxLength={80} value={query} onChange={event => {setCursor('');setQuery(event.target.value);}} placeholder={copy['patientLookupPlaceholder']} />
    </label>}
    <p className={state==='directory'?'sr-only':'registry-state'} data-state={state} aria-live="polite">{statusCopy(copy, state)}</p>
    {(state === 'directory' || state === 'one-match' || state === 'ambiguous' || state === 'success') && <ul className="registry-results patient-grid">
      {matches.map(patient => {const latest=recent.find(r=>r.patientId===patient.id);
        const ambiguous=matches.some(other=>other.id!==patient.id&&other.displayName===patient.displayName);
        return <li key={patient.id}><button type="button" data-patient-number={patient.patientNumber} data-patient-name={patient.displayName} onClick={() => onSelect(patient.id)}>
        <span className="patient-card-heading"><Avatar name={patient.displayName} profileImageUrl={patient.profileImageUrl}/><span><strong>{patient.displayName}</strong>
          <small>{ambiguous?patient.patientNumber:latest?.caseType??copy['registeredPatient']}</small></span></span>
        {latest&&<span className="patient-last-visit">{latest.updatedAt}</span>}
        <span className="patient-open">{copy['openPatient']}<span aria-hidden="true">↗</span></span>
      </button></li>;})}
    </ul>}
    {settledQuery===query.trim() && <div className="management-actions">
      {cursor && <button type="button" onClick={()=>setCursor('')}>{copy['firstPage']}</button>}
      {nextCursor && <button type="button" onClick={()=>setCursor(nextCursor)}>{copy['nextPatients']}</button>}
    </div>}
    {(directRegistration || state === 'empty') && allowCreate && <form className="management-form" onSubmit={event => void createPatient(event)}>
      <h3>{copy['patientCreateTitle']}</h3>
      <label>{copy['formPatient']}<input ref={directRegistration?search:undefined} required readOnly={!directRegistration} minLength={3} maxLength={80}
        data-voice-entry="literal" value={directRegistration?query:name} placeholder={directRegistration?copy['patientLookupPlaceholder']:undefined}
        onChange={directRegistration?event=>{setCursor('');setName(event.target.value);setQuery(event.target.value);}:undefined} /></label>
      <label>{copy['patientSex']}<select required value={sex} onChange={event => setSex(event.target.value)}>
        <option value="">{copy['formSelect']}</option>
        {['female', 'male', 'intersex'].map(value => <option key={value} value={value}>{copy['patientSex_' + value]}</option>)}
      </select></label>
      <fieldset className="age-or-birth"><legend>{copy['patientAgeOrBirth']}</legend>
        <label>{copy['patientDateOfBirth']}<input type="date" value={dateOfBirth} onChange={event => setDateOfBirth(event.target.value)} /></label>
        <label>{copy['patientAgeYears']}<input type="number" inputMode="numeric" min={0} max={130} step={1} value={ageYears} disabled={!!dateOfBirth} onChange={event => setAgeYears(event.target.value)} /></label>
        <label className="management-confirm"><input type="checkbox" checked={ageIsEstimate} disabled={!!dateOfBirth || !ageYears} onChange={event => setAgeIsEstimate(event.target.checked)} />{copy['patientAgeEstimate']}</label>
        {!ageOrBirth && <small>{copy['patientAgeOrBirthHint']}</small>}
      </fieldset>
      <label className="management-confirm"><input type="checkbox" checked={confirmedNoMatch} onChange={event => setConfirmedNoMatch(event.target.checked)} />{copy['patientNoMatchConfirm']}</label>
      <button className="form-primary" disabled={loading || state!=='empty' || name.trim()!==settledQuery || !confirmedNoMatch || !sex || !ageOrBirth}>{copy['patientCreateAction']}</button>
    </form>}
  </section>;
}

const blankOfficer = { email: '', displayName: '', registrationNumber: '', designation: '' };

export function AdminScreen({ copy, onOfficers }: { readonly copy: Copy; onOfficers:(ids:string[])=>void }) {
  const [officers, setOfficers] = useState<Officer[]>([]);
  const [officerDraft, setOfficerDraft] = useState(blankOfficer);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [canManage, setCanManage] = useState(workspace.role === 'medical-officer');
  const [revision, setRevision] = useState(0);
  useEffect(()=>{onOfficers(officers.map(person=>person.id));},[officers,onOfficers]);

  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError('');
    void request<Officer[]>('/api/v1/admin/officers', { signal: controller.signal })
      .then(rows => setOfficers(rows))
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'UNAVAILABLE'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);

  async function mutate<T>(url: string, method: 'POST' | 'PATCH', body: unknown): Promise<T | null> {
    setBusy(true); setError('');
    try {
      const value = await request<T>(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      setCanManage(true); return value;
    } catch (reason) {
      const code = reason instanceof Error ? reason.message : 'UNAVAILABLE';
      if (code === 'FORBIDDEN') setCanManage(false);
      setError(code); return null;
    } finally { setBusy(false); }
  }

  async function createOfficer(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const created = await mutate<Officer>('/api/v1/admin/officers', 'POST', { ...officerDraft, email: officerDraft.email || null });
    if (created) { setOfficerDraft(blankOfficer); setOfficers(rows => [...rows, created]); }
  }

  async function updateOfficer(officer: Officer): Promise<void> {
    const updated = await mutate<Officer>('/api/v1/admin/officers/' + officer.id, 'PATCH', {
      email: officer.email, displayName: officer.displayName, registrationNumber: officer.registrationNumber, designation: officer.designation,
    });
    if (updated) setOfficers(rows => rows.map(row => row.id === updated.id ? updated : row));
  }

  async function toggleOfficer(officer: Officer): Promise<void> {
    const updated = await mutate<Officer>('/api/v1/admin/officers/' + officer.id + '/activation', 'POST', { active: !officer.active });
    if (updated) setOfficers(rows => rows.map(row => row.id === updated.id ? updated : row));
  }

  return <section className="management-workspace" data-testid="admin-workspace" aria-busy={loading}>
    <p className="management-access" aria-live="polite">{copy[canManage ? 'adminOnlyHint' : 'officerReadOnlyHint']}</p>
    {error && <p role="alert">{copy['managementError_' + error] ?? copy['formError_UNAVAILABLE']} <button type="button" onClick={() => setRevision(value => value + 1)}>{copy['reportsRetry']}</button></p>}
    <section className="officer-management"><header className="management-heading"><div><h2>{copy['dashboardMedicalOfficersTitle']}</h2><p>{copy['officerDirectoryHint']}</p></div><span className="count-badge">{officers.length}</span></header>
      <div className="officer-management-list">{officers.map((officer, index) => <article className="officer-management-row" key={officer.id}>
        <div className="officer-status"><Avatar name={officer.displayName} profileImageUrl={officer.profileImageUrl}/><strong>{officer.displayName}</strong><span className="status-chip" data-active={officer.active}><span aria-hidden="true">{officer.active ? '✓' : '—'}</span>{copy[officer.active ? 'officerActive' : 'officerInactive']}</span></div>
        <small>{officer.registrationNumber} · {officer.email ?? copy['officerNoEmail']}</small>
        <a href={'#case-history?officer='+officer.id}>{copy['assignedCases']} · {officer.displayName}</a>
        <label>{copy['officerDesignation']}<input disabled={busy || !canManage} value={officer.designation} onChange={event => setOfficers(rows => rows.map((row, position) => position === index ? { ...row, designation: event.target.value } : row))} /></label>
        <div className="management-actions"><button type="button" disabled={busy || !canManage} onClick={() => void updateOfficer(officer)}>{copy['officerSave']}</button>
          <button type="button" disabled={busy || !canManage} onClick={() => void toggleOfficer(officer)}>{copy[officer.active ? 'officerDeactivate' : 'officerActivate']}</button></div>
      </article>)}</div>
      {!loading && officers.length === 0 && <p role="status">{copy['officerDirectoryEmpty']}</p>}
      {canManage && <details className="officer-create"><summary>{copy['officerCreateTitle']}</summary>
        <form className="management-form" onSubmit={event => void createOfficer(event)}><fieldset disabled={busy || !canManage}><legend className="sr-only">{copy['officerCreateTitle']}</legend>
          <label>{copy['officerName']}<input required minLength={2} maxLength={200} data-voice-entry="literal" value={officerDraft.displayName} onChange={event => setOfficerDraft({ ...officerDraft, displayName: event.target.value })} /></label>
          <label>{copy['officerRegistration']}<input required minLength={2} maxLength={80} data-voice-entry="literal" value={officerDraft.registrationNumber} onChange={event => setOfficerDraft({ ...officerDraft, registrationNumber: event.target.value })} /></label>
          <label>{copy['officerDesignation']}<input required minLength={2} maxLength={120} data-voice-entry="literal" value={officerDraft.designation} onChange={event => setOfficerDraft({ ...officerDraft, designation: event.target.value })} /></label>
          <label>{copy['officerEmail']}<input required type="email" maxLength={255} value={officerDraft.email} onChange={event => setOfficerDraft({ ...officerDraft, email: event.target.value })} /></label>
        </fieldset><button className="form-primary" disabled={busy || !canManage}>{copy['officerCreateAction']}</button></form>
      </details>}
    </section>
  </section>;
}
