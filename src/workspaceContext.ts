/** Form sections in recording order; consent precedes every examination section (F38, ADR-040). */
export const formSections = ['registration','visit','history','consent','findings','evidence','doses','followup','review'] as const;
const registrationSections = ['identity','background','patient-review','patient-selection','case-information','overview','observations','injuries','treatment','evidence','doses','case-review'] as const;
export const destinations = ['assistant', 'forms', 'chats', 'patients', 'medical-officers', 'case-history', 'reports', 'rules'] as const;
export type Destination = typeof destinations[number] | 'case-detail' | 'staff';
export const ruleSets = ['injury_report', 'assault', 'burns', 'dog_bite', 'poisoning', 'road_traffic', 'sexual_violence', 'snakebite'] as const;

export interface WorkspaceContext {
  view: Destination;
  formId?: string;
  patientId?: string;
  formSection?: string;
  registrationPanel?: 'new-case'|'new-patient';
  registrationSection?: string;
  visibleFieldPaths?: string[];
  draftScope?: string;
  draftKind?: string;
  visibleCount?: number;
  filtered?: boolean;
  status?: string;
  ruleSet?: string;
  severity?: string;
  openRules?: string[];
  profile?: 'patient' | 'officer';
  selectedChat?: boolean;
  rows?: number[];
  items?: {status?:string; caseType?:string; activeCases?:number}[];
  blockers?: number;
}

export function readWorkspaceContext(raw: unknown): WorkspaceContext | null {
  if (!raw || typeof raw !== 'object') return null;
  const input = raw as Record<string, unknown>;
  if (input['view'] !== 'case-detail' && input['view'] !== 'staff' && !destinations.some(view => view === input['view'])) return null;
  const ctx: WorkspaceContext = { view: input['view'] as Destination };
  if(input['registrationPanel']==='new-case'||input['registrationPanel']==='new-patient')ctx.registrationPanel=input['registrationPanel'];
  if(registrationSections.some(section=>section===input['registrationSection']))ctx.registrationSection=String(input['registrationSection']);
  if(ctx.registrationSection && Array.isArray(input['visibleFieldPaths']))ctx.visibleFieldPaths=input['visibleFieldPaths'].slice(0,100).filter((path):path is string=>typeof path==='string' && path.length<=100 && /^[a-z_]+(?:\.[a-z_]+)*$/.test(path));
  if(ctx.registrationSection && typeof input['draftScope']==='string' && input['draftScope'].length<=320 && typeof input['draftKind']==='string' && ['assault','road_traffic','poisoning','burns','sexual_violence','antenatal'].includes(input['draftKind'])){
    ctx.draftScope=input['draftScope'];ctx.draftKind=input['draftKind'];
  }
  const count = input['visibleCount'];
  if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 && count <= 100000) ctx.visibleCount = count;
  if (typeof input['filtered'] === 'boolean') ctx.filtered = input['filtered'];
  if(ctx.view === 'forms') {
    if(typeof input['formId']==='string' && /^[a-f0-9-]{36}$/i.test(input['formId']))ctx.formId=input['formId'];
    if(typeof input['formSection']==='string' && (formSections as readonly string[]).includes(input['formSection']))ctx.formSection=input['formSection'];
  }
  if (ctx.view === 'case-detail') {
    if(typeof input['formId']==='string' && /^[a-f0-9-]{36}$/i.test(input['formId']))ctx.formId=input['formId'];
    const blockers = input['blockers'];
    if (typeof blockers === 'number' && Number.isSafeInteger(blockers) && blockers >= 0) ctx.blockers = blockers;
    const set = ruleSets.find(id => id === input['ruleSet']);
    if (set) ctx.ruleSet = set;
  }
  if (ctx.view === 'rules') {
    const set = ruleSets.find(id => id === input['ruleSet']);
    if (set) ctx.ruleSet = set;
    const severity = ['all','block','warn'].find(s => s === input['severity']);
    if (severity) ctx.severity = severity;
    if (Array.isArray(input['openRules'])) ctx.openRules = input['openRules'].filter((id): id is string => typeof id === 'string' && /^[A-Z0-9-]{1,40}$/.test(id)).slice(0, 24);
  }
  if (ctx.view === 'case-history') ctx.status = ['all','draft','review','ready'].find(s => s === input['status']) ?? 'all';
  if (ctx.view === 'patients' && input['profile'] === 'patient') {
    ctx.profile = 'patient';
    if(typeof input['patientId']==='string' && /^[a-f0-9-]{36}$/i.test(input['patientId']))ctx.patientId=input['patientId'];
  }
  // A patient selected on another screen (new-case or edit-patient form) lets Antara reference that patient too.
  if (!ctx.patientId && typeof input['patientId']==='string' && /^[a-f0-9-]{36}$/i.test(input['patientId'])) ctx.patientId=input['patientId'];
  if (ctx.view === 'medical-officers' && input['profile'] === 'officer') ctx.profile = 'officer';
  if (ctx.view === 'chats') ctx.selectedChat = input['selectedChat'] === true;
  if (Array.isArray(input['rows'])) ctx.rows = input['rows'].filter((i): i is number => Number.isInteger(i) && i >= 0 && i < 50).slice(0,50);
  if (Array.isArray(input['items']) && ['patients','case-history','medical-officers'].includes(ctx.view)) {
    ctx.items=[];
    for(const item of input['items'].slice(0,10000)){
      if(ctx.view==='medical-officers'){
        if(Number.isSafeInteger(item?.activeCases) && item.activeCases>=0)ctx.items.push({activeCases:item.activeCases});
      }else if(['draft','review','ready','closed'].includes(item?.status)){
        const validKind=['assault','burns','road_traffic','poisoning','sexual_violence','antenatal'].includes(item.caseType);
        ctx.items.push({status:item.status,...(validKind?{caseType:item.caseType}:{})});
      }
    }
  }
  return ctx;
}
