import en from '../../i18n/en.json';
import {visitTabs} from '../data/visitTabs.ts';
import {literalWords,statedLiteral} from '../../../src/voiceLiteral.ts';
import {navigationName,navigationRequested} from './workspaceCommand.ts';

type Link=HTMLAnchorElement;
const historyNames=['Visit history','Visits','Case visits','History of visits'];
const sectionAliases:Record<string,string[]>={
  '#reports':['Reports','Antenatal reports','Medical reports','Completed reports'],
  '#case-history':['Cases','Case register'], '#assistant':['Antara','Assistant'],
  '#patients':['Patients','Patient list'], '#staff':['Staff','Staff list'],
};
function rendered(element:HTMLElement){
  return !element.closest('[hidden],[inert],[aria-hidden="true"]') && element.getClientRects().length>0 && getComputedStyle(element).visibility==='visible';
}
function pageLinks(){return Array.from(document.querySelectorAll<Link>('#workspace-links a[href^="#"]'));}
function titles(element:HTMLElement){
  const name=element.getAttribute('aria-label')||element.textContent?.trim()||'';
  if(element instanceof HTMLAnchorElement)return [name,...(sectionAliases[element.hash]??[])];
  const group=element.closest('[role="tablist"]')?.getAttribute('aria-label');
  const scope=element.closest('.case-visit-tabs')?'Visit':element.closest('.case-details-tabs')?'Case':undefined;
  const parts=name.split(/\s+and\s+/iu);
  return [name,...parts,...(scope?[scope+' '+name]:[]),...(group?[group+' '+name]:[]),...(element.id==='case-tab-button-visits'?historyNames:[])];
}
function visitSectionNames(){return visitTabs.map(key=>en[('caseVisitTab_'+key) as keyof typeof en]);}
function tabs(){
  return Array.from(document.querySelectorAll<HTMLElement>('#workspace-root [role="tab"]')).filter(rendered);
}
function isEnabled(element:HTMLElement){return !element.matches(':disabled,[aria-disabled="true"]');}
export function waitFor<T>(read:()=>T|undefined){
  return new Promise<T|undefined>(resolve=>{
    const observer=new MutationObserver(check);
    const timer=window.setTimeout(()=>finish(read()),3000);
    function finish(value:T|undefined){observer.disconnect();clearTimeout(timer);resolve(value);}
    function check(){const value=read();if(value!==undefined)finish(value);}
    observer.observe(document.getElementById('workspace-root')??document.body,{childList:true,subtree:true,attributes:true});
    check();
  });
}
export async function openPage(link:Link){
  if(!rendered(link)){
    const menu=document.querySelector<HTMLElement>('[aria-controls="workspace-links"][aria-expanded="false"]');
    if(!menu||!rendered(menu))return false;
    menu.click();
    if(!await waitFor(()=>rendered(link)||undefined))return false;
  }
  const destination=link.hash;
  link.click();
  return !!await waitFor(()=>location.hash===destination && pageLinks().some(current=>
    current.hash===destination && current.getAttribute('aria-current')==='page')||undefined);
}
async function openTab(tab:HTMLElement){
  if(!isEnabled(tab))return {ok:false,code:'CONTROL_DISABLED'};
  tab.click();
  const opened=await waitFor(()=>tab.getAttribute('aria-selected')==='true'||undefined);
  return {ok:!!opened,code:opened?'DESTINATION_OPEN':'PAGE_UNAVAILABLE',output:{destination:titles(tab)[0]}};
}
const caseRows='.patient-case-table a[data-record-number],.case-register-table a[data-record-number]';
function recordLinks(){return Array.from(document.querySelectorAll<Link>(caseRows)).filter(rendered);}
function matchesCase(links:Link[],words:string){
  const number=links.filter(link=>statedLiteral(link.dataset['recordNumber']??'',words));
  return number.length?number:links.filter(link=>statedLiteral(link.dataset['recordName']??'',words));
}
export function createWorkspaceNavigator(){
  let pending:{hash:string;at:number}|undefined;
  const clear=()=>{pending=undefined;};
  async function visitHistory(caseWords:string){
    const params=new URLSearchParams(location.hash.split('?')[1]);
    const details=params.has('id')&&!params.has('panel');
    const casePage=location.hash.startsWith('#case-history?') && details;
    if(casePage&&!caseWords&&!document.querySelector('#case-tab-button-visits')){
      const loaded=await waitFor(()=>document.querySelector<HTMLElement>('#case-tab-button-visits')??undefined);
      if(!loaded)return {ok:false,code:'PAGE_UNAVAILABLE'};
    }
    const inCase=tabs().find(tab=>tab.id==='case-tab-button-visits');
    if(inCase&&!caseWords)return openTab(inCase);
    const localVisits=tabs().find(tab=>navigationName(titles(tab)[0]??'')==='visit');
    if(localVisits&&!caseWords)return openTab(localVisits);
    const cases=pageLinks().find(link=>link.hash==='#case-history');
    if(!cases)return {ok:false,code:'DESTINATION_UNAVAILABLE'};
    const currentPatient=location.hash.startsWith('#patients?') && details;
    const patientTab=currentPatient?await waitFor(()=>document.getElementById('patient-tab-button-cases')??undefined):undefined;
    if(currentPatient&&!patientTab)return {ok:false,code:'PAGE_UNAVAILABLE'};
    if(patientTab&&rendered(patientTab)){
      const opened=await openTab(patientTab);if(!opened.ok)return opened;
    }else{
      if(!await openPage(cases))return {ok:false,code:'PAGE_UNAVAILABLE'};
      // For ASHA workers the case register itself is labelled Visit history.
      if(navigationName(cases.textContent??'')==='visit history'&&!caseWords)
        return {ok:true,code:'DESTINATION_OPEN',output:{destination:'Visit history'}};
    }
    if(!patientTab){
      const state=await waitFor(()=>{
        const state=document.querySelector<HTMLElement>('#history-panel:not([hidden])')?.dataset['loadState'];
        return state==='ready'||state==='error'?state:undefined;
      });
      if(state!=='ready')return {ok:false,code:'PAGE_UNAVAILABLE'};
    }
    const rows=recordLinks();
    const matches=caseWords?matchesCase(rows,caseWords):patientTab&&rows.length===1?rows:[];
    if(matches.length===1){
      matches[0]!.click();
      const tab=await waitFor(()=>tabs().find(item=>item.id==='case-tab-button-visits'));
      return tab?openTab(tab):{ok:false,code:'PAGE_UNAVAILABLE'};
    }
    if(!rows.length)return {ok:false,code:'NO_VISIBLE_CASES'};
    pending={hash:location.hash,at:Date.now()};
    return {ok:false,code:'CHOOSE_CASE',output:{next_action:'Ask which listed case to open. On their answer call navigate_workspace with destination Visit history and quote the selected name or case number.'}};
  }
  async function navigate(destination:string,turn:string){
    if(document.querySelector('#workspace-root dialog:modal'))return {ok:false,code:'DIALOG_OPEN',output:{next_action:'Inspect the dialog controls. Wait for the practitioner to choose an action.'}};
    if(!pageLinks().length && !await waitFor(()=>pageLinks()[0]))return {ok:false,code:'PAGE_UNAVAILABLE'};
    const name=navigationName(destination);
    const [command,...subject]=turn.split(/\s+(?:for|of)\s+/iu);
    const visit=historyNames.some(title=>navigationName(title)===name);
    const ashaRegister=pageLinks().find(link=>link.hash==='#case-history' && navigationName(link.textContent??'')==='visit history');
    if(ashaRegister && visit && navigationRequested(turn,['Visit history']) && !/\b(?:case|tab)\b/iu.test(turn)){
      clear();
      const opened=await openPage(ashaRegister);
      return {ok:opened,code:opened?'DESTINATION_OPEN':'PAGE_UNAVAILABLE',output:{destination:'Visit history'}};
    }
    if(visit&&pending?.hash===location.hash && Date.now()-pending.at<90000){
      const words=literalWords(turn);
      const rows=recordLinks();
      const ordinals=['first','second','third','fourth','fifth'];
      const ordinal=rows.find((_,index)=>[ordinals[index],String(index+1)].filter(Boolean).some(number=>
        navigationRequested(turn,[String(number),number+' one',number+' case','case '+number,'number '+number])));
      if(ordinal){clear();return visitHistory(ordinal.dataset['recordNumber']!);}
      const chosen=matchesCase(rows,turn).some(link=>[link.dataset['recordNumber'],link.dataset['recordName']].some(value=>value&&
        (words===literalWords(value)||navigationRequested(turn,[value,'case '+value,'patient '+value]))));
      if(chosen){clear();return visitHistory(turn);}
    }
    clear();
    if(visit&&navigationRequested(command??turn,historyNames)){
      const owner=subject.join(' for ').trim();
      const current=/^(?:(?:this|the current|the selected) (?:patient|case|record)|me)[.!?]*$/iu.test(owner);
      if(owner&&!current)return {ok:false,code:'NAMED_RECORD_LOOKUP',output:{next_action:'Call find_workspace_record using record_type case, the stated patient name or case reference, and the original visit-history command.'}};
      return visitHistory('');
    }
    // The visit sub-tabs mount after the selected visit loads. Use the same tab
    // catalog as the case screen and let the rendered parent enforce form validation.
    const nested=visitSectionNames().find(title=>[title,...title.split(/\s+and\s+/iu)].some(part=>navigationName(part)===name || navigationName('visit '+part)===name));
    if(nested && navigationRequested(turn,[destination,nested,'visit '+nested]) && !tabs().some(tab=>tab.closest('.case-visit-tabs')&&titles(tab).includes(nested))){
      const parent=tabs().find(tab=>navigationName(titles(tab)[0]??'')==='visit');
      if(parent){
        const opened=await openTab(parent);
        if(!opened.ok)return opened;
        const child=await waitFor(()=>tabs().find(tab=>tab.closest('.case-visit-tabs') && titles(tab).includes(nested)));
        if(child)return openTab(child);
        return {ok:false,code:'SECTION_UNAVAILABLE',output:{next_action:'Report that the requested visit section is unavailable for this record.'}};
      }
    }
    const destinations=[...pageLinks(),...tabs()];
    let candidates=destinations.filter(element=>titles(element).some(title=>navigationName(title)===name) && navigationRequested(turn,titles(element)));
    if(candidates.length>1 && /\b(?:tab|page|directory)\b/iu.test(turn)){
      const wantsTab=/\btab\b/iu.test(turn);
      candidates=candidates.filter(element=>(element.getAttribute('role')==='tab')===wantsTab);
    }
    if(candidates.length!==1)return {ok:false,code:candidates.length?'AMBIGUOUS_DESTINATION':'INSPECT_CONTROLS',output:{next_action:'Inspect visible controls. Use their section and label to identify the one requested.'}};
    const target=candidates[0]!;
    if(target instanceof HTMLAnchorElement){
      const opened=await openPage(target);
      return {ok:opened,code:opened?'DESTINATION_OPEN':'PAGE_UNAVAILABLE',output:{destination:titles(target)[0]}};
    }
    return openTab(target);
  }
  return {navigate,clear};
}
