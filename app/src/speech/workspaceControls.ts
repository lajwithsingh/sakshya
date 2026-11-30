let enteringByVoice=false;
export function isAntaraEntry(){return enteringByVoice;}
function dispatchVoiceInput(element:HTMLElement,event:string){
  enteringByVoice=true;
  try{element.dispatchEvent(new Event(event,{bubbles:true}));}
  finally{enteringByVoice=false;}
}

import {readCapture,revealCapturedField} from '../components/VoiceCapture.tsx';
import type {DraftCapture} from '../components/VoiceDraft.tsx';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const selector = 'button,a[href^="#"],summary,input,textarea,select';

function isField(element: HTMLElement): element is Field {
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement;
}

function available(element: HTMLElement): boolean {
  return !!element.closest('#workspace-root') && !element.closest(
    '[hidden],[inert],[aria-hidden="true"],.profile-menu,.antara-side-panel,.call-studio'
  ) && !element.matches(':disabled,[readonly],[aria-disabled="true"],input[type="file"],input[type="hidden"],input[type="password"]')
    && element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
}

function label(element: HTMLElement): string {
  const fieldLabel = isField(element) ? element.labels?.[0]?.cloneNode(true) : null;
  if (fieldLabel instanceof HTMLElement) {
    fieldLabel.querySelectorAll('input,select,textarea').forEach(child=>child.remove());
  }
  const name = element.getAttribute('aria-label') || fieldLabel?.textContent || element.getAttribute('title')
    || element.getAttribute('placeholder') || element.innerText;
  return name.trim().replace(/\s+/g,' ').slice(0,180);
}

/** References belong to one inspection and cannot be replayed on a different form. */
export function createWorkspaceControls() {
  const targets = new Map<string,{element:HTMLElement;name:string;hash:string;row:string|undefined}>();
  let revision = 0;
  return (name:string,args:Readonly<Record<string,unknown>>) => {
    const draft=document.querySelector<HTMLElement>('#workspace-root [data-draft-scope]');
    if(name==='reveal_captured_field'){
      const scope=String(args['scope']),path=String(args['field_path']);
      const capture=readCapture();
      if(!capture||capture.scope!==scope||!(capture.nextPath===path||capture.items.some(i=>i.path===path)))return {ok:false,code:'INSPECT_AGAIN'};
      const item=capture.items.find(i=>i.path===path);
      return {ok:revealCapturedField(scope,path),code:'FIELD_REVEALED',output:item?{
        field_path:path,displayed_value:item.value,state:item.state,original_words:item.quote||null,
      }:{field_path:path,next_question:capture.question}};
    }
    if(name==='capture_draft_reading'){
      if(!draft || args['scope']!==draft.dataset['draftScope'] || args['case_type']!==draft.dataset['caseKind'])return {ok:false,code:'INSPECT_AGAIN'};
      const detail:DraftCapture={scope:String(args['scope']),path:String(args['field_path']),value:args['value'],quote:String(args['evidence_quote']??'')};
      draft.dispatchEvent(new CustomEvent('antara-draft-entry',{detail}));
      return detail.result??{ok:false,code:'PAGE_UNAVAILABLE'};
    }
    if(name==='inspect_workspace_controls'){
      targets.clear();
      revision++;
      const root=document.getElementById('workspace-root');
      if(!root)return {ok:false,code:'PAGE_UNAVAILABLE'};
      const all = Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(available);
      const offset = typeof args['offset']==='number' && Number.isSafeInteger(args['offset']) ? Math.max(0,args['offset']) : 0;
      const controls = all.slice(offset,offset+40).map((element,index)=>{
        const ref = revision+'-'+(offset+index);
        const name = label(element);
        const row=element.closest('tr')?.querySelector('th,td')?.textContent?.trim().slice(0,100);
        targets.set(ref,{element,name,hash:location.hash,row});
        return {ref,label:name,kind:isField(element)?element.type:element.tagName.toLowerCase(),
          row,
          selected:element.getAttribute('aria-selected')??element.getAttribute('aria-pressed')??element.getAttribute('aria-current'),
          ...(isField(element)?{required:element.required,filled:!!element.value}:{}),
          ...(element instanceof HTMLSelectElement?{options:Array.from(element.options).map(option=>option.label).slice(0,80)}:{}),
          ...(element instanceof HTMLInputElement && ['checkbox','radio'].includes(element.type)?{checked:element.checked}:{})};
      });
      const messages=Array.from(root.querySelectorAll<HTMLElement>('[role="alert"],[role="status"]'))
        .filter(node=>!node.closest('[hidden],[aria-hidden="true"],.call-studio')&&node.getClientRects().length)
        .map(node=>node.innerText.trim().slice(0,250)).filter(Boolean).slice(0,5);
      const capture=readCapture();
      const handoff=capture?{scope:capture.scope,patient:capture.patient,visit:capture.visit,mode:capture.mode,
        next_question:capture.question,next_field:capture.nextPath,warnings:capture.warnings??[],
        recent_fields:capture.items.slice(0,8).map(({path,value,state})=>({path,value,state}))}:null;
      return {ok:true,code:'CONTROLS',output:{controls,messages,handoff,...(draft?{draft_scope:draft.dataset['draftScope'],case_type:draft.dataset['caseKind']}:{}),next_offset:offset+40<all.length?offset+40:null}};
    }
    const target = targets.get(String(args['ref']));
    if(!target || target.hash!==location.hash || !available(target.element) || target.name!==label(target.element))
      return {ok:false,code:'INSPECT_AGAIN'};
    const element = target.element;
    if(target.row!==element.closest('tr')?.querySelector('th,td')?.textContent?.trim().slice(0,100))return {ok:false,code:'INSPECT_AGAIN'};
    if(name==='activate_workspace_control'){
      if(isField(element) && !(element instanceof HTMLInputElement && ['checkbox','radio','submit','button'].includes(element.type)))
        return {ok:false,code:'USE_FILL_CONTROL'};
      if(element.closest('.field-conflict') && args['decision_verified']!==true)return {ok:false,code:'ASK_FOR_RESOLUTION'};
      // Confirmation tick-boxes and save / create / register / finalise buttons are the practitioner's decision.
      const confirmation=element instanceof HTMLInputElement && element.type==='checkbox' && !!element.closest('.wizard-confirm,.case-form-confirm');
      const committing=(element instanceof HTMLButtonElement || element instanceof HTMLInputElement) && (element.type==='submit' || /\b(?:save|create|register|submit|finali[sz]e|start draft)\b/i.test(element.textContent||element.value||''));
      if((confirmation||committing) && args['save_requested']!==true)
        return {ok:false,code:'ASK_TO_SAVE',output:{next_action:'Do not press this yourself. Ask the practitioner whether to save; press it only after they ask to save, create, register or finalise.'}};
      const chosen=element.dataset['resolutionNumber'];
      const stated=args['decision_numbers'];
      if(chosen!==undefined && Array.isArray(stated) && stated.length && !stated.includes(Number(chosen)))
        return {ok:false,code:'DECISION_VALUE_MISMATCH'};
      targets.clear();
      element.click();
      return {ok:true,code:'CONTROL_ACTIVATED'};
    }
    const value=args['value'];
    if(name!=='fill_workspace_control'||!isField(element)||typeof value!=='string'||value.length>16000)
      return {ok:false,code:'INVALID_INPUT'};
    if(draft && element.closest('[data-clinical-path]'))return {ok:false,code:'USE_CAPTURE_DRAFT_READING'};
    if(element instanceof HTMLSelectElement){
      const option=Array.from(element.options).find(item=>!item.disabled&&(item.label===value||item.value===value));
      if(!option)return {ok:false,code:'UNKNOWN_OPTION'};
      element.value=option.value;
      dispatchVoiceInput(element,'change');
    }else{
      if(element instanceof HTMLInputElement && !['text','tel','email','search','number','date','time','datetime-local','url'].includes(element.type))
        return {ok:false,code:'UNSUPPORTED_INPUT'};
      // Use the native setter so React observes the same input event as it would for typing.
      const prototype=element instanceof HTMLInputElement?HTMLInputElement.prototype:HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(prototype,'value')?.set?.call(element,value);
      dispatchVoiceInput(element,'input');
      if(element.value!==value || !element.validity.valid)return {ok:false,code:'CHECK_FIELD_VALUE'};
    }
    return {ok:true,code:'FIELD_ENTERED'};
  };
}
