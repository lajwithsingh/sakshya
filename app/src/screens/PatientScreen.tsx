import { useEffect, useRef, useState, type ReactNode } from 'react';

import {
  buildDashboardView,
  type DashboardConnection,
} from '../dashboard/voiceDashboard.ts';
import { buildHospitalDashboard, loadRegister } from '../data/hospitalDashboard.ts';
import {AdminRoster} from './AdminRoster.tsx';
import {StaffAssistant} from './StaffAssistant.tsx';
import {roleLabels} from '../components/ProfileMenu.tsx';
import { draftPhrases } from '../speech/draftPhrases.ts';
import {VoiceCapturePanel,readCapture} from '../components/VoiceCapture.tsx';
import { VoiceSculpture } from '../components/VoiceSculpture.tsx';
import { microphoneEnvelope } from '../speech/microphoneEnvelope.ts';
import { ChatHistory } from './ChatHistory.tsx';
import { NewCaseFlow, CaseDrawer } from './RecordForms.tsx';
import { caseDrawerTarget, drawerHash } from '../data/drawer.ts';
import { PatientProfile } from './PatientProfile.tsx';
import { CaseDetails } from './CaseDetails.tsx';
import { CompletedReports } from './CompletedReports.tsx';
import { PatientDirectory } from './PatientDirectory.tsx';
import { PatientRegistrationDrawer } from './PatientRegistration.tsx';
import { SideDrawer } from '../components/SideDrawer.tsx';
import { AdminScreen, PatientRegistry } from './AdminScreen.tsx';
import { workspace as persona } from '../data/workspace.ts';
import { loadChats, saveChat, type SavedChat, type CallDiagnostic, type ConversationLine } from '../storage/chats.ts';
import { createChatSync, mergeChats } from '../storage/chatArchive.ts';
import { mergeTranscriptChunk } from '../storage/transcript.ts';
import type { WorkspaceContext, Destination } from '../../../src/workspaceContext.ts';
import {
  applyFinalVoiceConfirmation,
  applyWorkspaceToolResult,
  createVoiceWorkspaceState,
  startGeminiLive,
  type GeminiLiveSession,
  type GeminiLiveState,
} from '../speech/geminiLive.ts';

interface PatientScreenProps {
  readonly profileControl?:ReactNode;
  readonly defaultView: string;
  readonly caseDetail?: (onContext: (ctx: WorkspaceContext) => void) => ReactNode;
  readonly ruleLibrary: (onContext: (context: WorkspaceContext) => void, selection: { id: string; revision: number }) => ReactNode;
  readonly copy: Record<string, string>;
}


const connectionCopy: Record<DashboardConnection, string> = {
  offline: 'dashboardOffline',
  connecting: 'dashboardConnecting',
  live: 'dashboardLive',
  working: 'dashboardWorking',
};

type WorkspaceView = 'patients' | 'cases' | 'officers' | 'reports' | 'rules' | 'voice' | 'chats' | 'staff';
/** Sidebar sections, as in the clinic reference layout (F34). */
const navGroup: Readonly<Record<WorkspaceView, string>> = { voice:'navGroupClinic', patients:'navGroupClinic', cases:'navGroupClinic',
  reports:'navGroupRecords', rules:'navGroupRecords', chats:'navGroupRecords', officers:'navGroupHospital', staff:'navGroupHospital' };

const workspaceViews: readonly { readonly icon: WorkspaceView; readonly copyKey: string; readonly href: string }[] = [
  { icon: 'voice', copyKey: 'controllerName', href: '#assistant' },
  { icon: 'chats', copyKey: 'savedChats', href: '#chats' },
  { icon: 'patients', copyKey: 'dashboardNavPatients', href: '#patients' },
  { icon: 'cases', copyKey: 'dashboardNavCases', href: '#case-history' },
  { icon: 'officers', copyKey: 'dashboardNavOfficers', href: '#medical-officers' },
  { icon: 'reports', copyKey: 'dashboardNavReports', href: '#reports' },
  { icon: 'rules', copyKey: 'dashboardNavRules', href: '#rules' },
];

function formatCaseValue(value: unknown, path: string): string {
  if (typeof value === 'string' && path.endsWith('_at') && Number.isFinite(Date.parse(value))) {
    return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(value));
  }
  if (Array.isArray(value)) return value.map(v => formatCaseValue(v,path)).join(' · ');
  if (value && typeof value === 'object') return Object.entries(value).map(([key,v]) => key.replaceAll('_',' ') + ' ' + formatCaseValue(v,key)).join(', ');
  return String(value ?? '');
}

function DashboardNavIcon({ icon }: { readonly icon: WorkspaceView }) {
  if (icon === 'voice') return <span className="top-antara-blob antara-nav-blob" aria-hidden="true" />;
  const paths: Readonly<Record<Exclude<WorkspaceView, 'voice'>, string>> = {
    chats: 'M4 4h16v12H9l-5 4V4Zm4 5h8m-8 3h5',
    patients: 'M16 20v-1.5a4.5 4.5 0 0 0-9 0V20m4.5-9a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm5.5 1.5a3.5 3.5 0 0 1 3 3.46V20',
    cases: 'M8 6V4h8v2m-9 0h10a2 2 0 0 1 2 2v11H5V8a2 2 0 0 1 2-2Zm2 5h6m-3-3v6',
    officers: 'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM5 21v-2a7 7 0 0 1 14 0v2m-3-5h5m-2.5-2.5v5',
    reports: 'M6 3h9l4 4v14H6V3Zm8 0v5h5M9 13h7m-7 4h7',
    rules: 'M5 4h14v16H5V4Zm4 4h6m-6 4h6m-6 4h4',
    staff: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-6 10v-1a6 6 0 0 1 12 0v1m3-11v6m-3-3h6',
  };
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[icon]} />
    </svg>
  );
}

function SakshyaWordmark({label}:{readonly label:string}) {
  return <span className="sakshya-wordmark" aria-label={label}><span aria-hidden="true">sak</span><span className="sakshya-accent" aria-hidden="true">shya</span></span>;
}

export function PatientScreen({ copy, ruleLibrary, caseDetail, defaultView, profileControl }: PatientScreenProps) {
  const [workspace, setWorkspace] = useState(createVoiceWorkspaceState);
  const [antaraOpen,setAntaraOpen]=useState(false);
  const priorCallScope=useRef('');
  const [voiceState, setVoiceState] = useState<GeminiLiveState>('closed');
  const [conversation, setConversation] = useState<ConversationLine[]>([]);
  const micWave = useRef<SVGPathElement>(null);
  const drawerMicWave = useRef<SVGPathElement>(null);
  const [muted, setMuted] = useState(false);
  const [interim, setInterim] = useState('');
  const [preview,setPreview] = useState('');
  const [draftAfter, setDraftAfter] = useState(0);
  const [clarification, setClarification] = useState('');
  const [typedText, setTypedText] = useState('');
  const [patientSearch, setPatientSearch] = useState('');
  const [hospitalDashboardData,setDirectory]=useState(()=>buildHospitalDashboard([],copy));
  const [patientCount,setPatientCount] = useState(0);
  const [officerIds,setOfficerIds] = useState<string[]>([]);
  const [historyReady,setHistoryReady]=useState(false);
  const [directoryError,setDirectoryError]=useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorVisible,setErrorVisible]=useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const sessionRef = useRef<GeminiLiveSession | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [ruleContext, setRuleContext] = useState<WorkspaceContext>({ view: 'rules' });
  const [ruleSelection, setRuleSelection] = useState({ id: '', revision: 0 });
  const [caseContext, setCaseContext] = useState<WorkspaceContext>({ view: 'case-detail' });
  const [formSection,setFormSection]=useState('registration');
  const [formRevision,setFormRevision]=useState(0);
  const admin=persona.role==='admin';
  const officerRole=persona.role==='medical-officer';
  const links: readonly { readonly icon: WorkspaceView; readonly copyKey: string; readonly href: string }[] = admin ? [workspaceViews[0]!,{icon:'officers' as const,href:'#user-management',copyKey:'userManagement'}] :
    persona.role ? [...workspaceViews.filter(v=>['patients','cases','voice','reports'].includes(v.icon)),...(officerRole?[{icon:'staff' as const,href:'#staff',copyKey:'staffPageTitle'}]:[])]
    : caseDetail ? [...workspaceViews, { icon: 'cases' as const, href: '#case-detail', copyKey: 'currentCase' }] : workspaceViews;
  const [chats, setChats] = useState<SavedChat[]>(() => { try { return persona.role?[]:loadChats(localStorage); } catch { return []; } });
  const [selectedChat, selectChat] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const [archiveFailed, setArchiveFailed] = useState(false);
  const sync = useRef<ReturnType<typeof createChatSync> | null>(null);
  const [diagnostics,setDiagnostics] = useState<CallDiagnostic[]>([]);
  const [reportCount, setReportCount] = useState(0);
  const [reportRevision, setReportRevision] = useState(0);
  const activeChat = useRef<{ id: string; startedAt: number } | null>(null);
  const contextRef = useRef<WorkspaceContext>({ view: 'assistant' });
  const [route, setRoute] = useState(window.location.hash || defaultView);
  const [section,queryString] = route.split('?');
  const params = new URLSearchParams(queryString);
  const recordId = params.get('id') || '';
  const caseRecordId = section === '#case-history' ? recordId : '';
  const officerFilter = params.get('officer');
  const panel = params.get('panel');
  const drawerCase = panel === 'case' ? params.get('case') ?? '' : '';
  const editPatient = panel === 'edit-patient' ? params.get('patient') ?? '' : '';
  const setPanel = (next: Record<string,string> | null) => { window.location.hash = drawerHash(window.location.hash || defaultView, next, defaultView); };
  const panelHref = (next: Record<string,string>, page?: string) => drawerHash(page ?? (window.location.hash || defaultView), next, defaultView);
  useEffect(()=>{
    if(admin || !['#patients','#medical-officers','#case-history'].includes(section ?? '')) return;
    const controller = new AbortController();
    setDirectoryError(false);setHistoryReady(false);
    void loadRegister(controller.signal,officerFilter).then(rows=>{
      if(!controller.signal.aborted){setDirectory(buildHospitalDashboard(rows,copy));setHistoryReady(true);}
    }).catch(()=>{if(!controller.signal.aborted){setDirectoryError(true);setDirectory(buildHospitalDashboard([],copy));}});
    return ()=>controller.abort();
  },[section,officerFilter,formRevision,reportRevision,copy]);
  const captionScope=useRef('');
  useEffect(()=>{
    function captureChanged(){
      const scope=readCapture()?.scope;
      if(!scope)return;
      if(captionScope.current && captionScope.current!==scope){
        setConversation([]);setInterim('');setPreview('');turnBoundary.current=true;
      }
      captionScope.current=scope;
    }
    document.addEventListener('antara-capture-changed',captureChanged);
    return ()=>document.removeEventListener('antara-capture-changed',captureChanged);
  },[]);
  const nextLineId = useRef(0);
  const turnBoundary = useRef(true);
  const starting = useRef(false);
  useEffect(() => {
    const onHashChange = () => { setRoute(window.location.hash || defaultView); setMenuOpen(false); setPatientSearch(''); };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [defaultView]);

  useEffect(() => {
    if (persona.role || (!conversation.length && !diagnostics.length) || !activeChat.current) return;
    const chat = { ...activeChat.current, caseType: workspace.caseType, lines: conversation, diagnostics };
    sync.current?.enqueue(chat);
    setChats(current => [chat, ...current.filter(c => c.id !== chat.id)].sort((a,b) => b.startedAt - a.startedAt));
    try { saveChat(localStorage, chat); setSaveFailed(false); } catch { setSaveFailed(true); }
  }, [conversation, workspace.caseType, diagnostics]);

  useEffect(() => {
    if(persona.role)return;
    const archive = createChatSync(setArchiveFailed);
    sync.current = archive;
    const restore = () => void archive.restore(data => setChats(current=>mergeChats(current,data)));
    restore();
    window.addEventListener('online',restore);
    window.addEventListener('focus',restore);
    return () => {
      window.removeEventListener('online',restore);
      window.removeEventListener('focus',restore);
      archive.stop(); sync.current=null;
    };
  }, []);

  useEffect(() => {
    if(persona.role)return;
    const refresh = () => { try { const local=loadChats(localStorage); setChats(current=>mergeChats(current,local)); } catch { setSaveFailed(true); } };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  useEffect(() => () => { void sessionRef.current?.stop(); }, []);

  useEffect(()=>{
    if(!error){setErrorVisible(false);return;}
    const show=requestAnimationFrame(()=>setErrorVisible(true));
    const hide=window.setTimeout(()=>setErrorVisible(false),4200);
    const clear=window.setTimeout(()=>setError(null),4400);
    return()=>{cancelAnimationFrame(show);window.clearTimeout(hide);window.clearTimeout(clear);};
  },[error]);

  function addLine(speaker: ConversationLine['speaker'], text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    const line = { id: ++nextLineId.current, speaker, text: trimmed, at: Date.now() };
    const merge = !turnBoundary.current && speaker !== 'system';
    turnBoundary.current = false;
    setConversation(current => {
      const last = current.at(-1);
      if (!merge || last?.speaker !== speaker) return [...current, line];
      return [...current.slice(0, -1), { ...last, updatedAt: line.at, text: mergeTranscriptChunk(last.text, trimmed) }];
    });
  }

  async function startCall(initialText?: string): Promise<void> {
    if (starting.current) return;
    starting.current = true;
    setMuted(Boolean(initialText));
    setError(null);
    setWorkspace(createVoiceWorkspaceState());
    setClarification('');
    setDraftAfter(nextLineId.current);
    activeChat.current = { id: crypto.randomUUID(), startedAt: Date.now() };
    const scope=readCapture()?.scope??'';
    if(!scope||scope!==priorCallScope.current)setConversation([]);
    priorCallScope.current=scope;
    setDiagnostics([]);
    setInterim('');
    setPreview('');
    turnBoundary.current = true;
    if (initialText) addLine('doctor', initialText);
    let sawSpeechPreview = false;
    try {
      sessionRef.current = await startGeminiLive({
        getContext: () => contextRef.current,
        ...(initialText ? { initialText } : {}),
        onTurnEnd: () => { turnBoundary.current = true; },
        onCaption: text => {
          setPreview(text);
          if (!sawSpeechPreview) setDiagnostics(d=>[...d,{event:'speech',at:Date.now()}]);
          sawSpeechPreview = true;
        },
        onReplyStart: () => setDiagnostics(d=>[...d,{event:'reply',at:Date.now()}]),
        onCaptionFinal: text => setDiagnostics(d=>[...d,{event:'caption_final',at:Date.now(),text}]),
        onReplyCheck: () => setDiagnostics(d=>[...d,{event:'resume',at:Date.now()}]),
        onMicrophoneSamples: samples => {
          const paths = [micWave.current, drawerMicWave.current]
            .filter((path): path is SVGPathElement => Boolean(path && !path.closest('[hidden]')));
          if (!paths.length) return;
          const levels = microphoneEnvelope(samples);
          const average = levels.reduce((sum,value)=>sum+value,0)/levels.length;
          const wave = levels.map((level, i) => {
            const angle = 2*Math.PI*i/levels.length;
            const radius = 82 + 10*average + 8*level;
            return (i?'L':'M')+(100+radius*Math.cos(angle)).toFixed(2)+' '+(100+radius*Math.sin(angle)).toFixed(2);
          }).join(' ')+' Z';
          const hasSignal = levels.some(level => level > 0.035);
          paths.forEach(path => {
            path.setAttribute('d', wave);
            path.ownerSVGElement?.toggleAttribute('data-signal', hasSignal);
          });
        },
        onTranscript: (text, final) => {
          if (!final) {
            setInterim(text);
            return;
          }
          setInterim('');
          addLine('doctor', text);
          if (/\b(confirm|confirmed|finalise|finalize|haan|theek hai)\b/i.test(text)) {
            setWorkspace((current) => applyFinalVoiceConfirmation(current, true));
          }
        },
        onAssistantTranscript: (text) => { sawSpeechPreview=false; setPreview(''); setInterim(''); addLine('assistant', text); },
        onEndRequested: () => { void stopCall(); },
        onIdleCheck: () => { setDiagnostics(d=>[...d,{event:'idle',at:Date.now()}]); addLine('system', copy['callQuietCheck'] ?? ''); },
        onToolResult: (result) => {
          setDiagnostics(d=>[...d,{event:'tool',at:Date.now(),tool:result.name,code:result.code}]);
          if (result.ok && ['get_patient_summary', 'get_case', 'create_case', 'save_reviewed_brief', 'generate_fixed_report'].includes(result.name)) {
            setDraftAfter(nextLineId.current);
          }
          if(result.ok && typeof result.output['recordId']==='string' && readCapture()?.mode!=='draft'){
            const opened=result.output['recordId'];
            setFormRevision(v=>v+1);
            if(result.output['ready_for_review']===true)setFormSection('review');
            if(['save_reviewed_brief','confirm_case_field','get_case','create_case'].includes(result.name)){
              const gaps=result.output['remaining_gaps'];
              const group=Array.isArray(gaps)?gaps[0]?.section:undefined;
              const visitTabs:Readonly<Record<string,string>>={visit:'overview',findings:'observations',evidence:'evidence',doses:'doses',followup:'treatment'};
              const visitTab=typeof group==='string'?visitTabs[group]:undefined;
              const tab=result.output['ready_for_review']===true?'review':visitTab?'visits':group?'information':'overview';
              const destination=new URLSearchParams({id:opened,tab});
              if(visitTab)destination.set('visitTab',visitTab);
              setAntaraOpen(true);
              window.location.hash='case-history?'+destination.toString();
            }else{
              const target=caseDrawerTarget(window.location.hash||defaultView,opened,defaultView);
              if(target)window.location.hash=target;
            }
          }
          if(result.ok && result.name==='register_patient' && typeof result.output['patientId']==='string'){
            setFormRevision(v=>v+1);setAntaraOpen(true);window.location.hash='patients?id='+result.output['patientId'];
          }
          if(result.ok && result.name==='open_new_case_form' && result.code==='NAVIGATING'){
            const patient=result.output['patient_id'],kind=result.output['case_type'];
            if(typeof patient==='string'&&typeof kind==='string'){setAntaraOpen(true);window.location.hash='case-history?'+new URLSearchParams({panel:'new-case',patient,kind}).toString();}
          }
          if(result.ok && result.name==='generate_fixed_report')setFormRevision(v=>v+1);
          // Show the finished report straight away.
          if(result.ok && result.name==='generate_fixed_report' && typeof result.output['reportCaseId']==='string'){setAntaraOpen(true);window.location.hash='reports?id='+result.output['reportCaseId'];}
          if (result.ok && result.name === 'generate_fixed_report') setReportRevision(n => n + 1);
          if (result.ok && result.name === 'open_workspace_view' && result.code === 'NAVIGATING') {
            const requestedView = result.output['view'] === 'forms' ? 'case-history' : result.output['view'];
            const item = workspaceViews.find(item => item.href.slice(1) === requestedView);
            const ruleSet = result.output['rule_set'];
            if (item?.icon === 'rules' && typeof ruleSet === 'string') setRuleSelection(previous => ({ id: ruleSet, revision: previous.revision + 1 }));
            const status = result.output['case_status'];
            if (item?.icon === 'cases' && typeof status === 'string') { setPatientSearch(''); setStatusFilter(status); }
            if(typeof result.output['form_section']==='string')setFormSection(result.output['form_section']);
            if (item) window.location.hash = item.href;
          }
          setWorkspace((current) => applyWorkspaceToolResult(current, result));
          if (result.code === 'ASK_OFFICER') {
            const field = result.output['field'];
            const key = field === 'encounter.arrived_at' ? 'clarifyArrival' : field === 'encounter.examined_at' ? 'clarifyExam' : 'clarifyDetail';
            setClarification(copy[key] ?? '');
          } else if (result.ok && ['create_case','get_case','confirm_case_field','save_reviewed_brief','get_patient_summary'].includes(result.name)) {
            setClarification('');
          }
          const recovering = ['TIME_UNCLEAR','ARRIVAL_UNCLEAR','ARRIVAL_EVIDENCE_UNCLEAR','EVIDENCE_MISMATCH','CLARIFY_ASSESSMENT','RESOLVE_FIELD_CONFLICT','STALE_REQUEST','ASK_OFFICER'].includes(result.code);
          if (!result.ok && !recovering) {
            const reason = copy['toolError_' + result.code] ?? copy['toolErrorFallback'];
            const message = reason ?? copy['liveUnavailable'] ?? '';
            setError(message);
            addLine('system', message);
          } else setError(null);

        },
        onState: state => {
          setVoiceState(state);
          if(state==='closed')priorCallScope.current=readCapture()?.scope??'';
          if (state === 'closed') setDiagnostics(d=>[...d,{event:'closed',at:Date.now()}]);
        },
        onError: code => {
          setDiagnostics(d=>[...d,{event:'error',at:Date.now(),code}]);
          setError(copy[`liveError_${code}`] ?? copy['liveUnavailable'] ?? '');
        },
      });
    } catch { setError(copy['liveError_connection_failed'] ?? ''); setVoiceState('closed'); }
    finally { starting.current = false; }
  }

  async function stopCall(): Promise<void> {
    const session = sessionRef.current;
    sessionRef.current = null;
    await session?.stop();
  }

  async function sendTypedFallback(): Promise<void> {
    const text = typedText.trim();
    if (!text || starting.current || voiceState === 'connecting') return;
    if (voiceState === 'closed') {
      setTypedText('');
      await startCall(text);
      return;
    }
    sessionRef.current?.sendText(text);
    addLine('doctor', text);
    if (/\b(confirm|confirmed|finalise|finalize|haan|theek hai)\b/i.test(text)) {
      setWorkspace((current) => applyFinalVoiceConfirmation(current, true));
    }
    setTypedText('');
  }

  const callActive = voiceState !== 'closed';
  const dashboard = buildDashboardView(workspace, voiceState);
  const contextValue = workspace.patientConfirmed
    ? copy['callPatientConfirmed']
    : copy['callNoPatient'];
  const normalizedSearch = patientSearch.trim().toLocaleLowerCase();

  const selected = links.find((item) => item.href === section) ?? workspaceViews[0]!;
  const inCaseDetail = !!caseDetail && section === '#case-detail';
  const history = hospitalDashboardData.caseHistory.filter((item) =>
    (selected.icon !== 'reports' || item.status === 'ready') &&
    (selected.icon !== 'cases' || statusFilter === 'all' || item.status === statusFilter) &&
    (!officerFilter || item.officerId === officerFilter) &&
    [item.caseRef,item.patientRef,item.patientName,item.officer,item.caseType].some(value=>value.toLocaleLowerCase().includes(normalizedSearch))
  );

  const context: WorkspaceContext = { view: selected.href.slice(1) as Destination };
  if (selected.icon === 'rules') Object.assign(context, ruleContext);
  if (selected.icon === 'patients') {
    context.visibleCount = recordId ? 1 : patientCount;
    if(recordId){context.profile='patient';context.patientId=recordId;}
  }
  if (selected.icon === 'officers') {
    context.items=officerIds.map(id=>({activeCases:hospitalDashboardData.medicalOfficers.find(o=>o.officerRef===id)?.activeCases ?? 0}));
  }
  if (selected.icon === 'cases' && caseRecordId) Object.assign(context,{view:'case-detail',formId:caseRecordId});
  if (selected.icon === 'cases' && !caseRecordId) context.items = history.map(c=>({status:c.status,caseType:c.kind}));
  if(context.items)context.visibleCount=context.items.length;
  if (selected.icon === 'reports') context.visibleCount = reportCount;
  if (context.rows) context.visibleCount = context.rows.length;
  if (['patients','cases','reports'].includes(selected.icon)) context.filtered = !!normalizedSearch;
  if (selected.icon === 'cases') context.status = statusFilter;
  if (selected.icon === 'chats') { context.visibleCount = chats.length; context.selectedChat = !!selectedChat; }
  if (inCaseDetail) Object.assign(context, caseContext, { rows: [] });
  if (drawerCase) Object.assign(context, { view: 'forms', formId: drawerCase, formSection });
  const screenPatient = panel === 'new-case' || panel === 'edit-patient' ? params.get('patient') : null;
  if (screenPatient && !context.patientId) context.patientId = screenPatient;
  const onAntaraPage = selected.icon === 'voice';
  useEffect(() => { if (onAntaraPage) setAntaraOpen(false); }, [onAntaraPage]);
  const contextKey = JSON.stringify(context);
  useEffect(() => {
    const snapshot: WorkspaceContext = JSON.parse(contextKey);
    contextRef.current = snapshot;
    sessionRef.current?.updateContext(snapshot);
  }, [contextKey]);
  const currentLine = conversation.at(-1);
  const spokenLine = conversation.findLast(line => line.speaker !== 'system');
  const caption = preview || (interim
    ? [!turnBoundary.current && currentLine?.speaker === 'doctor' ? currentLine.text : '', interim].filter(Boolean).join(' ')
    : spokenLine?.text);
  const lastOfficer = conversation.findLast(line => line.speaker === 'doctor' && line.id > draftAfter);
  const draftText = interim && currentLine?.speaker !== 'doctor' ? interim : (lastOfficer?.text ?? '') + ' ' + interim;
  const phrases = callActive ? draftPhrases(draftText) : [];
  const muteControl = callActive && <button className="mic-toggle" type="button" aria-pressed={muted} onClick={async () => {
    if (await sessionRef.current?.setMuted(!muted)) setMuted(!muted);
  }}>{copy[muted ? 'unmuteMic' : 'muteMic']}</button>;

  const closeDrawer = () => setPanel(null);
  const patientParam = params.get('patient');
  const returnToCase = params.get('return') === 'new-case';
  const recordWorkflow = admin ? null : panel === 'new-case' ? <NewCaseFlow key={(patientParam ?? 'new')+'/'+(params.get('kind') ?? '')} copy={copy} page onClose={closeDrawer} {...(params.get('kind') ? { initialKind: params.get('kind')! } : {})}
      {...(patientParam ? { patientId: patientParam } : {})}
      onAddPatient={()=>setPanel({panel:'new-patient',return:'new-case'})}
      onCreated={id => { setFormSection('registration'); setFormRevision(v => v + 1); window.location.hash='case-history?id='+id; }} />
    : drawerCase ? <CaseDrawer key={drawerCase} id={drawerCase} isNew={params.has('fresh')} section={formSection} choose={setFormSection} revision={formRevision} copy={copy}
      page onClose={closeDrawer} onFinal={() => setReportRevision(v => v + 1)} onFollowup={id => setPanel({ panel: 'new-case', patient: id })} />
    : (panel === 'new-patient' || editPatient) ? <PatientRegistrationDrawer copy={copy} page onClose={closeDrawer}
      {...(editPatient?{patientId:editPatient}:{})}
      onRegistered={id => { setFormRevision(v => v + 1); if(returnToCase)setPanel({panel:'new-case',patient:id});else window.location.hash='patients?id='+id; }} />
    : null;
  const drawer = !admin&&!onAntaraPage&&(antaraOpen||panel==='antara')?<SideDrawer title={copy['controllerName']??'Antara'} subtitle={copy['askAntaraShort']??'Clinical voice assistant'} closeLabel={copy['drawerClose']??'Close'} onClose={()=>{setAntaraOpen(false);if(panel==='antara')closeDrawer();}}>
    <section className="antara-side-panel" data-active={callActive}>
      <button type="button" className="antara-side-blob sculpture-plinth voice-blob-trigger" data-state={voiceState} aria-label={copy[callActive?'callEnd':'callStart']} aria-pressed={callActive} disabled={voiceState==='connecting'} onClick={()=>void(callActive?stopCall():startCall())}>
        <span className="voice-blob" data-state={voiceState} aria-hidden="true"><VoiceSculpture/></span>
        {callActive&&!muted&&<svg className="mic-wave antara-side-wave" viewBox="0 0 200 200" aria-hidden="true"><circle className="mic-baseline" cx="100" cy="100" r="94"/><path ref={drawerMicWave} className="mic-samples"/></svg>}
      </button>
      <div className="antara-side-copy">
        <p className="studio-title">{callActive ? copy[muted && dashboard.connection === 'live' ? 'micOff' : connectionCopy[dashboard.connection]] : copy['dashboardVoiceTitle']}</p>
        {callActive ? <section className="current-turn" aria-live="polite">
          {caption && <small>{copy['callSpeaker_' + (preview || interim ? 'doctor' : spokenLine?.speaker)]}</small>}
          <div className="caption-tail"><p dir="auto">{caption}</p></div>
        </section> : <p className="studio-hint">{copy['conversationHint']}</p>}
      </div>
      <VoiceCapturePanel/>
      <form className="assistant-composer antara-side-composer" onSubmit={event=>{event.preventDefault();void sendTypedFallback();}}><input aria-label={copy['askAboutPage']} placeholder={copy['askAntara']} value={typedText} onChange={event=>setTypedText(event.target.value)}/><button className="primary-action" disabled={!typedText.trim()||voiceState==='connecting'}>{copy['chatSend']}</button></form>
      {callActive&&<div className="studio-actions antara-side-actions">{muteControl}<button type="button" className="end-call" onClick={()=>void stopCall()}>{copy['callEnd']}</button></div>}
    </section>
  </SideDrawer>:null;
  const groups = [...new Set(links.map(item => navGroup[item.icon]))];

  return (
    <main className="clinical-dashboard-shell" id="workspace-root" data-testid="hospital-dashboard" data-phase={workspace.phase} onClick={event=>{const target=event.target as HTMLElement;if(target.closest('a,button,input,select,textarea,label'))return;const link=target.closest('tr')?.querySelector<HTMLAnchorElement>('a[href^="#patients?id="],a[href^="#case-history?id="]');if(link)window.location.hash=link.hash;}}>
      <aside className="clinical-sidebar" data-testid="clinical-sidebar" data-open={menuOpen}>
        <a className="dashboard-brand" href="#assistant"><SakshyaWordmark label={copy['appName']??'Sakshya'}/></a>
        <button className="mobile-nav-toggle" type="button" aria-expanded={menuOpen} aria-controls="workspace-links" onClick={() => setMenuOpen(!menuOpen)}>{copy[menuOpen ? 'closeNavigation' : 'openMenu']}</button>
        <nav className="workspace-nav" id="workspace-links" aria-label={copy['dashboardNavigation']}>{groups.map(group => <div className="nav-group" key={group}>
          {persona.role && <p className="nav-caption" id={'nav-'+group}>{copy[group]}</p>}
          <ul aria-labelledby={persona.role ? 'nav-'+group : undefined}>{links.filter(item => navGroup[item.icon] === group).map(item => <li key={item.href}>
          <a href={item.href} className={selected.href === item.href ? 'is-active' : undefined} aria-current={selected.href === item.href ? 'page' : undefined} onClick={() => setMenuOpen(false)}>
            <DashboardNavIcon icon={item.icon} /><span>{copy[item.copyKey]??(item.icon==='voice'?'Antara':'')}</span></a>
        </li>)}</ul></div>)}</nav>
        {persona.role&&<div className="sidebar-identity"><span className="role-glyph" aria-hidden="true">◎</span><div><strong>{roleLabels[persona.role]}</strong><small>{copy['workspaceLabel']}</small></div></div>}
      </aside>
      <section className="dashboard-stage" data-drawer={!!drawer}>
        <header className="dashboard-topbar">
          {persona.role?<div className="toolbar-trail">{copy['hospitalWorkspace']}<span aria-hidden="true">›</span><strong>{copy[selected.copyKey]??(selected.icon==='voice'?'Antara':'')}</strong></div>:<a className="antara-brand" href="#assistant"><SakshyaWordmark label={copy['appName']??'Sakshya'}/></a>}
          <div className="dashboard-topbar-spacer" />
          {persona.role && !admin && <form className="top-search" role="search" onSubmit={e => { e.preventDefault(); const q = new FormData(e.currentTarget).get('q'); window.location.hash = 'patients?q=' + encodeURIComponent(String(q ?? '').trim()); }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>
            <input name="q" type="search" aria-label={copy['topSearchLabel']} placeholder={copy['topSearchPlaceholder']} /></form>}
          {!admin&&selected.icon!=='voice'&&<button type="button" className="top-antara" data-active={callActive} aria-label={copy['askAntaraShort']??'Ask Antara'} aria-expanded={antaraOpen||panel==='antara'} onClick={()=>setAntaraOpen(open=>!open)}><span className="top-antara-blob" aria-hidden="true"/><span>{copy['askAntaraShort']??'Ask Antara'}</span></button>}
          {profileControl}
        </header>

        <div className="dashboard-content">
          {recordWorkflow??(admin ? (selected.icon==='officers'?<AdminRoster key={section} params={params} canManage={false} setPanel={setPanel}/>:<StaffAssistant/>):<>
          {selected.icon === 'staff' && <AdminRoster key={section} params={params} canManage={officerRole} setPanel={setPanel}/>}
          {selected.icon !== 'voice' && selected.icon !== 'staff' && selected.icon !== 'cases' && selected.icon !== 'reports' && (selected.icon!=='patients'||(!recordId&&!persona.role)) && <header className="dashboard-header"><h1>{copy[selected.copyKey]}</h1></header>}
          {directoryError && ['#patients','#medical-officers','#case-history'].includes(section ?? '') && <p role="alert">{copy['formError_UNAVAILABLE']} <button onClick={()=>setFormRevision(n=>n+1)}>{copy['reportsRetry']}</button></p>}
          {saveFailed && <p role="status">{copy['chatSaveFailed']}</p>}
          {archiveFailed && selected.icon === 'chats' && <p role="status">{copy['chatArchiveUnavailable']}</p>}
          {error&&<div className="workspace-toast" data-visible={errorVisible} role="alert">
            <span className="workspace-toast-icon" aria-hidden="true">!</span><p>{error}</p>
            <button type="button" aria-label={copy['toastDismiss']??'Dismiss'} onClick={()=>{setErrorVisible(false);window.setTimeout(()=>setError(null),180);}}>×</button>
          </div>}

          <section className="hospital-dashboard-grid" data-view={selected.icon}>
            <article className="hospital-card voice-assistant-panel" hidden={selected.icon !== 'voice'} data-testid="live-conversation" aria-labelledby="conversation-title">
              <h1 className="sr-only" id="conversation-title">{copy['controllerName']}</h1>
              <div className="voice-session-grid" data-engaged={callActive}>
                <div className="call-studio" data-testid="voice-control">
                  <button type="button" className="sculpture-plinth voice-blob-trigger" data-testid="start-call"
                    aria-label={copy[callActive ? 'callEnd' : 'callStart']} aria-pressed={callActive}
                    disabled={voiceState==='connecting'} onClick={() => void (callActive ? stopCall() : startCall())}>
                    <span className="voice-blob" data-testid="voice-blob" data-state={voiceState} aria-hidden="true"><VoiceSculpture /></span>
                    {callActive && !muted && <svg className="mic-wave" viewBox="0 0 200 200" aria-hidden="true">
                      <circle className="mic-baseline" cx="100" cy="100" r="94" />
                      <path ref={micWave} className="mic-samples" />
                    </svg>}
                  </button>
                  <p className="studio-title">{callActive ? copy[muted && dashboard.connection === 'live' ? 'micOff' : connectionCopy[dashboard.connection]] : copy['dashboardVoiceTitle']}</p>
                  {callActive ? <>
                    <section className="current-turn" data-testid="ongoing-transcript" aria-live="polite">
                      {caption && <small>{copy['callSpeaker_' + (preview || interim ? 'doctor' : spokenLine?.speaker)]}</small>}
                      <div className="caption-tail"><p dir="auto">{caption}</p></div>
                    </section>
                  </> : <p className="studio-hint">{copy['conversationHint']}</p>}
                  {persona.role&&<form className="assistant-composer" onSubmit={e=>{e.preventDefault();void sendTypedFallback();}}>
                    <input aria-label={copy['askAboutPage']} placeholder={copy['askAntara']} value={typedText} onChange={e=>setTypedText(e.target.value)}/>
                    <button className="primary-action" disabled={!typedText.trim() || voiceState==='connecting'}>{copy['chatSend']}</button></form>}
                  {(callActive||!persona.role)&&<div className="studio-actions">
                    {callActive ? muteControl : <a className="studio-chats" href="#chats" onClick={() => selectChat('')}>
                      <DashboardNavIcon icon="chats" />{copy['savedChats']}</a>}
                  </div>}
                </div>
              </div>
              <div className="voice-session-facts" hidden={!callActive || workspace.phase === 'ready'}>
                <section data-testid="patient-context"><small>{copy['callPatientContext']}</small><strong>{contextValue}</strong></section>
                <section data-testid="missing-status"><small>{copy['callCompleteness']}</small><strong>{workspace.missingCount ?? '—'} {copy['dashboardOpen']}</strong></section>
                <section data-testid="agent-activity"><small>{copy['dashboardVerifiedUpdates']}</small><strong>{workspace.committedUpdates}</strong></section>
              </div>

            </article>

            <section className="hospital-card patient-directory-card" id="patients-panel" hidden={selected.icon !== 'patients'} data-testid="patient-directory">
              <div className="record-details">{selected.icon === 'patients' && (recordId
                ? <PatientProfile key={recordId} id={recordId} revision={formRevision} copy={copy} onEdit={()=>setPanel({panel:'edit-patient',patient:recordId})}/>
                : persona.role ? <PatientDirectory key={params.get('q') ?? ''} initialQuery={params.get('q') ?? ''} onAdd={() => setPanel({ panel: 'new-patient' })} copy={copy} recent={hospitalDashboardData.caseHistory} historyReady={historyReady} revision={formRevision} onCount={setPatientCount} onSelect={id=>{window.location.hash='patients?id='+id;}}/>
                : <PatientRegistry copy={copy} recent={hospitalDashboardData.caseHistory} revision={formRevision} onCount={setPatientCount} onSelect={id=>{window.location.hash='patients?id='+id;}} />)}</div>
            </section>

            <section className="hospital-card officer-directory-card" id="officers-panel" hidden={selected.icon !== 'officers'} data-testid="medical-officer-directory">
              {!persona.role && <AdminScreen copy={copy} onOfficers={setOfficerIds} />}
            </section>

              {callActive && (drawerCase || inCaseDetail) && (phrases.length > 0 || workspace.facts.length > 0 || workspace.nextQuestion || clarification) &&
                <section className="live-case-sheet" aria-label={copy['liveCaseSheet']}>
                  <h2>{copy['liveCaseSheet']}</h2>
                  {phrases.length > 0 && <div><h3>{copy['draftListening']}</h3><dl>
                    {phrases.map((phrase, index) => <div key={index}><dt>{copy[phrase.label]}</dt><dd>{phrase.text}</dd></div>)}
                  </dl></div>}
                  {workspace.facts.length > 0 && <div><h3>{copy['savedCaseFacts']}</h3><dl>
                    {workspace.facts.map(fact => <div key={fact.path}><dt>{fact.label}</dt><dd>{formatCaseValue(fact.value, fact.path)}</dd></div>)}
                  </dl></div>}
                  {(clarification || workspace.nextQuestion) && <p className="live-case-question" role="status"><strong>{copy['nextCaseQuestion']}</strong>{clarification || workspace.nextQuestion}</p>}
                </section>}
            {inCaseDetail && caseDetail(setCaseContext)}
            {selected.icon === 'reports' && <CompletedReports id={recordId} copy={copy} revision={reportRevision} query={patientSearch} onQueryChange={setPatientSearch} onCount={setReportCount} />}
            {selected.icon==='cases'&&caseRecordId&&<CaseDetails key={[caseRecordId,formRevision,params.get('tab'),params.get('visitTab')].join('-')} id={caseRecordId} copy={copy} onEdit={()=>setPanel({panel:'case',case:caseRecordId})}/>}
            <section className="hospital-card case-history-card pd-panel case-register" id="history-panel" hidden={inCaseDetail || !!caseRecordId || selected.icon !== 'cases'} data-testid="case-history">
              <header className="pd-head"><h1>{officerFilter ? copy['assignedCases'] : copy['dashboardNavCases']}{officerFilter && ' · '+(hospitalDashboardData.medicalOfficers.find(person=>person.officerRef===officerFilter)?.displayName ?? copy['dashboardNavOfficers'])}</h1>
                <label className="pd-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></svg><input type="search" aria-label={copy['dashboardSearchLabel']} placeholder={copy['dashboardSearchPlaceholder']} value={patientSearch} onChange={e=>setPatientSearch(e.target.value)}/></label>
              </header>
              <div className="pd-tabs" role="group" aria-label={copy['dashboardStatus']}>{['all','draft','review','ready'].map(status=><button type="button" key={status} aria-pressed={statusFilter===status} onClick={()=>setStatusFilter(status)}>{copy[status==='all'?'dashboardAll':'dashboardStatus_'+status]}</button>)}</div>
              <div className="pd-toolbar"><div className="pd-count" aria-live="polite"><span className="pd-count-icon"><DashboardNavIcon icon="cases"/></span><strong>{history.length}</strong>{copy['dashboardNavCases']}</div>
                {officerFilter&&!persona.role&&<a href="#medical-officers">← {copy['dashboardNavOfficers']}</a>}
                <a className="pd-add" href={panelHref({panel:'new-case'},'#case-history')}>+ {copy['patientNewCase']??'New case'}</a>
              </div>
              <div className="pd-scroll"><table className="pd-table case-register-table"><thead><tr><th>{copy['dashboardCaseId']}</th><th>{copy['dashboardPatient']}</th><th>{copy['dashboardCaseType']}</th><th>{copy['formArrivalTime']}</th><th>{copy['responsibleOfficer']}</th><th>{copy['dashboardStatus']}</th></tr></thead><tbody>{history.map(item=><tr key={item.caseRef}>
                <td data-label={copy['dashboardCaseId']}><a href={'#case-history?id='+item.id}>{item.caseRef}</a></td>
                <td data-label={copy['dashboardPatient']}><a href={'#patients?id='+item.patientId}>{item.patientName}</a><small className="case-register-patient-number">{item.patientRef}</small></td>
                <td data-label={copy['dashboardCaseType']}>{item.caseType}</td><td data-label={copy['formArrivalTime']}>{item.updatedAt}</td>
                <td data-label={copy['responsibleOfficer']}><a href={'#case-history?officer='+item.officerId}>{item.officer}</a></td>
                <td data-label={copy['dashboardStatus']}><span className="pd-status" data-status={item.status}>{copy['dashboardStatus_'+item.status]}</span></td>
              </tr>)}</tbody></table>{history.length===0&&<p className="pd-empty">{copy['dashboardNoCases']}</p>}</div>
            </section>
            {selected.icon === 'chats' && <ChatHistory chats={chats} selectedId={selectedChat} select={selectChat} copy={copy} />}
            {selected.icon === 'rules' && <section id="library-panel" className="hospital-card">{ruleLibrary(setRuleContext, ruleSelection)}</section>}
          </section>

          {workspace.phase === 'final_review' ? (
            <section className="call-final-review" aria-live="polite">
              <p className="eyebrow">{copy['reviewTitle']}</p>
              <h2>{copy['callFinalReviewReady']}</h2>
              <p>{workspace.finalConfirmationPending ? copy['callFinalReviewPending'] : copy['callFinalReviewInstruction']}</p>
            </section>
          ) : null}

          {workspace.reportReady ? (
            <section className="call-report-ready" data-testid="voice-report">
              <p className="eyebrow">{copy['reportTitle']}</p>
              <h2>{copy['callReportReady']}</h2>
              <p>{copy['callReportFixed']}</p>
              {workspace.reportHtml ? (
                <iframe className="voice-report-frame" title={copy['callReportFrameTitle']} srcDoc={workspace.reportHtml} />
              ) : null}
            </section>
          ) : null}

          </>)}
        </div>
        {drawer}
      </section>
    </main>
  );
}
