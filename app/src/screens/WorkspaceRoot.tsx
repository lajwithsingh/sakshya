import {useEffect,useState} from 'react';
import {App} from '../App.tsx';
import {workspace,workspaceFetch,readWorkspaceResponse,pickStartProfile,WorkspaceError,type WorkspaceProblem,type Persona} from '../data/workspace.ts';
import {ProfileMenu,type Profile} from '../components/ProfileMenu.tsx';
import en from '../../i18n/en.json';

const storage='antara.prototype.session';
async function selectRole(role:Persona,account?:string){
  const response=await workspaceFetch('/api/workspace',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role,account})});
  const data=await readWorkspaceResponse(response);
  if (!data.session || data.role !== role || !data.prototype) throw new WorkspaceError('workspaceServiceError');
  workspace.role=role;workspace.account=data.account??'';workspace.session=data.session;workspace.name=data.name??'';
  workspace.profileImageUrl=data.profileImageUrl??null;sessionStorage.setItem(storage,data.session);
}
export function WorkspaceRoot(){
  const [ready,setReady]=useState(false),[prototype,setPrototype]=useState(false),[error,setError]=useState<WorkspaceProblem|null>(null);
  function showFailure(reason:unknown) {
    if (reason instanceof WorkspaceError && reason.showSelector) setPrototype(true);
    setError(reason instanceof WorkspaceError ? reason.problem : 'workspaceServiceError');
  }
  useEffect(()=>{
    let active=true;
    async function boot(){
      workspace.session=sessionStorage.getItem(storage)??'';
      const response=await workspaceFetch('/api/workspace',{cache:'no-store'});
      const status=await readWorkspaceResponse(response);
      if(!active)return;
      if(status.prototype){
        setPrototype(true);
        if(!status.role){
          const listed=await workspaceFetch('/api/workspace/profiles',{cache:'no-store'});
          if(!listed.ok)throw new WorkspaceError('workspaceServiceError');
          const first=pickStartProfile(((await listed.json()).profiles??[]) as Profile[]);
          if(!first)throw new WorkspaceError('workspaceNoStaff');
          await selectRole(first.role,first.account);
        }
        else {workspace.role=status.role;workspace.name=status.name??'';workspace.profileImageUrl=status.profileImageUrl??null;workspace.account=status.account??'';}
      } else if (status.role) {
        workspace.role=status.role;workspace.session='';workspace.name=status.name??'';workspace.profileImageUrl=status.profileImageUrl??null;workspace.account=status.account??'';
      }
      if(active)setReady(true);
    }
    void boot().catch(reason=>{if(active)showFailure(reason);});
    return ()=>{active=false;};
  },[]);
  async function change({role,account}:Profile){
    setReady(false);setError(null);
    try{await selectRole(role,account);history.replaceState(null,'','/'+(role==='admin'?'#user-management':'#patients'));location.reload();}
    catch(reason){showFailure(reason);}
  }
  const profileControl=<ProfileMenu prototype={prototype} change={change}/>;
  return <div className={workspace.role||prototype?'hospital-workspace':undefined}>
    {error && <p className="role-error" role="alert">{en[error]} <button onClick={()=>location.reload()}>{en.reportsRetry}</button></p>}
    {ready && <App profileControl={workspace.role?profileControl:null}/>}
    {error && prototype && profileControl}
  </div>;
}
