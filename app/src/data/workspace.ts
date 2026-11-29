export type Persona='admin'|'medical-officer'|'asha';
export type WorkspaceProblem = 'workspaceUnavailable'|'workspaceServiceError'|'workspaceAccessDenied'|'workspaceSignInRequired'|'workspaceNoStaff';
export class WorkspaceError extends Error {
  readonly problem: WorkspaceProblem;
  readonly showSelector: boolean;
  constructor(problem: WorkspaceProblem, showSelector = false) {
    super(problem);
    this.problem = problem;
    this.showSelector = showSelector;
  }
}

export async function readWorkspaceResponse(response: Response) {
  const data = await response.json().catch(() => null);
  if (response.status === 401) throw new WorkspaceError('workspaceSignInRequired');
  if (response.status === 403) {
    throw new WorkspaceError(data?.error === 'Inactive account' ? 'workspaceUnavailable' : 'workspaceAccessDenied');
  }
  if (!response.ok || typeof data?.prototype !== 'boolean') throw new WorkspaceError('workspaceServiceError');
  if (data.active === false) throw new WorkspaceError('workspaceUnavailable', data.prototype);
  if (data.role !== undefined && !['admin','medical-officer','asha'].includes(data.role)) throw new WorkspaceError('workspaceAccessDenied');
  return data as {prototype:boolean; role?:Persona; name?:string; profileImageUrl?:string|null; account?:string; session?:string};
}
export const workspace:{role:Persona|null;session:string;name:string;profileImageUrl:string|null;account:string}={role:null,session:'',name:'',profileImageUrl:null,account:''};
export const localKey=(key:string)=>workspace.role?['antara',workspace.role,workspace.account,key].join('.'):key;
export function workspaceFetch(url:string,init:RequestInit={}){
  const headers=new Headers(init.headers);
  if(workspace.session){headers.set('x-prototype-session',workspace.session);headers.set('authorization','Bearer '+workspace.session);}
  return globalThis.fetch(url,{...init,headers});
}

/** The prototype opens with an existing account: a medical officer first, then an admin, then an ASHA worker (F35). */
export function pickStartProfile<T extends {role:Persona}>(profiles:readonly T[]):T|null{
  for(const role of ['medical-officer','admin','asha'] as const){const found=profiles.find(p=>p.role===role);if(found)return found;}
  return null;
}
