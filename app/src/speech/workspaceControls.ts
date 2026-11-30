let enteringByVoice=false;
export function isAntaraEntry(){return enteringByVoice;}
function dispatchVoiceInput(element:HTMLElement,event:string){
  enteringByVoice=true;
  try{element.dispatchEvent(new Event(event,{bubbles:true}));}
  finally{enteringByVoice=false;}
}

import {isLiteralRecordField,literalWords,statedLiteral} from '../../../src/voiceLiteral.ts';
import {createRecordLookup,currentReportCommand} from './recordLookup.ts';
import {createWorkspaceNavigator} from './workspaceNavigation.ts';
import {explicitSave,lookupCommand,navigationRequested,requestedControl,selectionCommand} from './workspaceCommand.ts';
import {readCapture} from '../components/VoiceCapture.tsx';
import type {DraftCapture} from '../components/VoiceDraft.tsx';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const selector = 'tr[tabindex="0"],button,a[href],summary,input,textarea,select,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="switch"],[role="option"]';

function isField(element: HTMLElement): element is Field {
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement;
}

function available(element: HTMLElement): boolean {
  const modal=document.querySelector('#workspace-root dialog:modal');
  if(modal&&!modal.contains(element))return false;
  return !!element.closest('#workspace-root') && !element.closest(
    '[hidden],[inert],[aria-hidden="true"]'
  ) && !element.matches(':disabled,[readonly],[aria-disabled="true"],input[type="file"],input[type="hidden"],input[type="password"]')
    && element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
}

function afterRender(){
  return new Promise<void>(resolve=>{const timer=window.setTimeout(resolve,80);requestAnimationFrame(()=>{clearTimeout(timer);resolve();});});
}
function menuDestinations(element:HTMLElement):string[]{
  if(element.getAttribute('aria-controls')!=='workspace-links' || element.getAttribute('aria-expanded')!=='false')return [];
  return Array.from(document.querySelectorAll('#workspace-links a'),link=>link.textContent?.trim()??'').filter(Boolean);
}
function rowContext(element:HTMLElement){return element.closest('tr')?.innerText.trim().replace(/\s+/g,' ').slice(0,240);}
function label(element: HTMLElement): string {
  const fieldLabel = isField(element) ? element.labels?.[0]?.cloneNode(true) : null;
  if (fieldLabel instanceof HTMLElement) {
    fieldLabel.querySelectorAll('input,select,textarea').forEach(child=>child.remove());
  }
  const rowLabel=isField(element)?element.closest('dd')?.previousElementSibling?.textContent:null;
  const labelledBy=element.getAttribute('aria-labelledby')?.split(/\s+/).map(id=>document.getElementById(id)?.textContent??'').join(' ').trim();
  const name = element.getAttribute('aria-label') || labelledBy || fieldLabel?.textContent?.trim() || rowLabel || element.getAttribute('title')
    || element.getAttribute('placeholder') || element.innerText;
  return name.trim().replace(/\s+/g,' ').slice(0,180);
}

/** References belong to one inspection and cannot be replayed on a different form. */
export function createWorkspaceControls() {
  const targets = new Map<string,{element:HTMLElement;name:string;hash:string;row:string|undefined;stage:string|undefined}>();
  const navigator=createWorkspaceNavigator();
  const records=createRecordLookup();
  let revision = 0;
  let actionTurn=-1;
  const usedActions=new Set<string>();
  return async (name:string,args:Readonly<Record<string,unknown>>) => {
    const antenatalForm=document.querySelector<HTMLFormElement>('#workspace-root form[data-antenatal-stage]');
    const stage=Array.from(document.querySelectorAll('#workspace-root [role="tab"][aria-selected="true"]')).map(tab=>tab.textContent).join('|')+'|'+(antenatalForm?.dataset['antenatalStage']??'');
    const draft=document.querySelector<HTMLElement>('#workspace-root [data-draft-scope]');
    const editor=draft?.closest('form,article,section.form-editor');
    const visiblePaths=new Set(Array.from(editor?.querySelectorAll<HTMLElement>('[data-clinical-path]')??[])
      .filter(group=>Array.from(group.querySelectorAll<HTMLElement>('input,textarea,select,button')).some(available))
      .map(group=>group.dataset['clinicalPath']));
    if((name==='navigate_workspace'||name==='activate_workspace_control') && currentReportCommand(String(args['spoken_turn']??''))){
      targets.clear();navigator.clear();
      return records.find({...args,record_type:'report'});
    }
    if(name==='find_workspace_record'||name==='choose_workspace_record'){
      targets.clear();navigator.clear();
      return name==='find_workspace_record'?records.find(args):records.choose(args);
    }
    if(name!=='inspect_workspace_controls')records.clear();
    if(name==='navigate_workspace'){
      const result=await navigator.navigate(String(args['destination']??''),String(args['spoken_turn']??''));
      targets.clear();
      return result;
    }
    if(name==='capture_draft_reading'){
      if(!draft || args['scope']!==draft.dataset['draftScope'] || args['case_type']!==draft.dataset['caseKind'])return {ok:false,code:'INSPECT_AGAIN'};
      if(!visiblePaths.has(String(args['field_path'])))return {ok:false,code:'FIELD_NOT_ON_PAGE'};
      const detail:DraftCapture={scope:String(args['scope']),path:String(args['field_path']),value:args['value'],quote:String(args['evidence_quote']??'')};
      draft.dispatchEvent(new CustomEvent('antara-draft-entry',{detail}));
      return detail.result??{ok:false,code:'PAGE_UNAVAILABLE'};
    }
    if(name==='inspect_workspace_controls'){
      const firstPage=!args['offset'];
      if(firstPage){targets.clear();revision++;}
      const root=document.getElementById('workspace-root');
      if(!root)return {ok:false,code:'PAGE_UNAVAILABLE'};
      const all = Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(available);
      const offset = typeof args['offset']==='number' && Number.isSafeInteger(args['offset']) ? Math.max(0,args['offset']) : 0;
      const controls = all.slice(offset,offset+40).map((element,index)=>{
        const ref = revision+'-'+(offset+index);
        const name = label(element);
        const row=rowContext(element);
        const group=element.closest('.assistant-composer')?'Antara message':element.closest('[role="tablist"],[role="group"],nav,fieldset')?.getAttribute('aria-label');
        const role=element.getAttribute('role');
        targets.set(ref,{element,name,hash:location.hash,row,stage});
        const path=element.closest<HTMLElement>('[data-clinical-path]')?.dataset['clinicalPath']??'';
        const literal=element.dataset['voiceEntry']==='literal' || isLiteralRecordField(path) || (isField(element) && element.type==='search');
        const destinations=menuDestinations(element);
        return {ref,label:name,...(group?{group}:{}),...(role?{role}:{}),...(destinations.length?{destinations}:{}),...(literal?{entry_mode:'literal'}:{}),...(element.dataset['voiceSearch']?{search_directory:element.dataset['voiceSearch']}:{}),kind:isField(element)?element.type:element.tagName.toLowerCase(),
          row,...(element.dataset['recordName']?{record_name:element.dataset['recordName'],record_number:element.dataset['recordNumber']}:{}),...(element.dataset['patientNumber']?{patient_number:element.dataset['patientNumber'],patient_name:element.dataset['patientName']}:{}),field_path:element.closest<HTMLElement>('[data-clinical-path]')?.dataset['clinicalPath'],
          selected:element.getAttribute('aria-selected')??element.getAttribute('aria-pressed')??element.getAttribute('aria-current'),
          ...(isField(element)?{required:element.required,filled:element instanceof HTMLInputElement && ['checkbox','radio'].includes(element.type)?element.checked:!!element.value,current_value:element.value.slice(0,300)}:{}),
          ...(element instanceof HTMLSelectElement?{options:Array.from(element.options).map(option=>option.label).slice(0,80)}:{}),
          ...(element instanceof HTMLInputElement && ['checkbox','radio'].includes(element.type)?{checked:element.checked}:{})};
      });
      const messages=Array.from(root.querySelectorAll<HTMLElement>('[role="alert"],[role="status"],.registry-state[aria-live]'))
        .filter(node=>!node.closest('[hidden],[aria-hidden="true"],.call-studio')&&node.getClientRects().length)
        .map(node=>node.innerText.trim().slice(0,250)).filter(Boolean).slice(0,5);
      const capture=readCapture();
      const handoff=capture?{scope:capture.scope,patient:capture.patient,visit:capture.visit,mode:capture.mode,
        warnings:capture.warnings??[],
        recent_fields:capture.items.slice(0,8).map(({path,value,state})=>({path,value,state}))}:null;
      return {ok:true,code:'CONTROLS',output:{controls,messages,handoff,...(root.querySelector('[data-search-count]')?{matching_patients:Number(root.querySelector<HTMLElement>('[data-search-count]')!.dataset['searchCount'])}:{}),...(antenatalForm?{antenatal_section:antenatalForm.dataset['antenatalStage'],review_key:antenatalForm?.dataset['reviewKey']??null}:{}),...(draft?{draft_scope:draft.dataset['draftScope'],case_type:draft.dataset['caseKind'],visible_fields:(JSON.parse(draft.dataset['voiceFields']??'[]') as {path:string}[]).filter(f=>visiblePaths.has(f.path))}:{}),next_offset:offset+40<all.length?offset+40:null}};
    }
    const target = targets.get(String(args['ref']));
    if(!target || target.hash!==location.hash || target.stage!==stage || !available(target.element) || target.name!==label(target.element))
      return {ok:false,code:'INSPECT_AGAIN'};
    const element = target.element;
    if(target.row!==rowContext(element))return {ok:false,code:'INSPECT_AGAIN'};
    if(name==='activate_workspace_control'){
      navigator.clear();
      if(element.closest('.field-conflict') && args['decision_verified']!==true)return {ok:false,code:'ASK_FOR_RESOLUTION'};
      const turn=String(args['spoken_turn']??''),quote=String(args['spoken_quote']??'');
      if(!quote || typeof args['turn_id']!=='number')return {ok:false,code:'WAIT_FOR_COMMAND'};
      if(isField(element) && !(element instanceof HTMLInputElement && ['checkbox','radio','submit','button'].includes(element.type))){
        if(!requestedControl(turn,quote,target.name))return {ok:false,code:'USE_FILL_CONTROL'};
        element.focus();
        return {ok:document.activeElement===element,code:'FIELD_FOCUSED'};
      }
      const choice=element instanceof HTMLInputElement && ['checkbox','radio'].includes(element.type);
      const confirmation=choice && !!element.closest('.wizard-confirm,.case-form-confirm');
      const committing=element.dataset['voiceAction']==='save' ||
        ((element instanceof HTMLButtonElement || element instanceof HTMLInputElement) && element.dataset['voiceAction']!=='advance' &&
        ((element.type==='submit' && !!element.form && !element.form.matches('.assistant-composer,.studio-composer,[role="search"]')) || /^(?:save|submit|finali[sz]e)\b/i.test(target.name)));
      const conflict=!!element.closest('.field-conflict');
      let requested=requestedControl(turn,quote,target.name,target.row,choice);
      const navNames=[target.name,...(element.id==='case-tab-button-visits'?['Visit history']:[])];
      if(element.closest('#workspace-links')||element.getAttribute('role')==='tab')
        requested ||= navigationRequested(turn,navNames);
      if(element.closest('#profile-choices')){
        const person=element.querySelector('strong')?.textContent;
        requested=!!person && /(?:switch|select|choose|use|change|चुन|बदल)/iu.test(turn) && navigationRequested(turn,[person,person+' profile','profile to '+person]);
      }
      if(element.closest('.case-visit-items') && element.classList.contains('case-visit-item')){
        const visitLabel=element.querySelector('span')?.textContent??'';
        requested=navigationRequested(turn,[visitLabel,target.name]);
      }
      if(!requested)requested=menuDestinations(element).some(destination=>requestedControl(turn,quote,destination));
      if(element.dataset['patientNumber'] || element.dataset['recordName']){
        const scope=element.closest('table,.registry-results,.pd-cards')??document.getElementById('workspace-root')!;
        const candidates=Array.from(scope.querySelectorAll<HTMLElement>('[data-patient-number],[data-record-name]')).filter(available);
        const byNumber=candidates.filter(button=>statedLiteral(button.dataset['patientNumber']??button.dataset['recordNumber']??'',quote));
        const byName=candidates.filter(button=>statedLiteral(button.dataset['patientName']??button.dataset['recordName']??'',quote));
        const matches=byNumber.length?byNumber:byName;
        if(matches.length>1)return {ok:false,code:'AMBIGUOUS_RECORD',output:{next_action:'Several visible records match the spoken name. Ask which listed record number or identifying detail the practitioner meant.'}};
        requested=selectionCommand(turn) && selectionCommand(quote) &&
          (matches.length===1 && matches[0]===element || !matches.length && candidates.length===1 && /\b(?:this|that|the match|this one|her|him)\b|इसे|इसी/iu.test(quote));
      }
      if(choice && !confirmation && element instanceof HTMLInputElement && element.type==='radio')requested ||= requestedControl(turn,quote,element.value,'',true);
      if(confirmation || committing)requested=explicitSave(turn) && explicitSave(quote);
      if(element.dataset['voiceAction']==='finalise'){
        const asksToFinalise=(text:string)=>explicitSave(text) && /\bfinali[sz]e\b|फाइनलाइ[जज़]/iu.test(text);
        requested=asksToFinalise(turn)&&asksToFinalise(quote);
      }
      if(conflict)requested=args['decision_verified']===true && (requested || element.dataset['resolutionNumber']!==undefined &&
        Array.isArray(args['decision_numbers']) && args['decision_numbers'].includes(Number(element.dataset['resolutionNumber'])));
      if(element.closest('.call-studio,.antara-side-panel') && element.matches('.voice-blob-trigger') && element.getAttribute('aria-pressed')!=='false')
        return {ok:false,code:'USE_END_CALL'};
      if(!requested)return {ok:false,code:'WAIT_FOR_COMMAND',output:{next_action:'The spoken words do not identify this control. Inspect available controls and try the requested destination if it is present. Otherwise briefly identify the specific destination or action you could not match.'}};
      if(actionTurn!==args['turn_id']){actionTurn=args['turn_id'];usedActions.clear();}
      const action=[confirmation?'confirm':'activate',target.hash,target.stage,target.name,target.row].join('|');
      if(usedActions.has(action))return {ok:false,code:'COMMAND_ALREADY_APPLIED'};
      const chosen=element.dataset['resolutionNumber'];
      const stated=args['decision_numbers'];
      if(chosen!==undefined && Array.isArray(stated) && stated.length && !stated.includes(Number(chosen)))
        return {ok:false,code:'DECISION_VALUE_MISMATCH'};
      if(choice && element instanceof HTMLInputElement){
        const checked=element.type==='radio'||!(/\b(?:uncheck|untick|clear|deselect)\b/iu.test(quote));
        if(element.checked===checked)return {ok:true,code:'ALREADY_SELECTED'};
      }
      usedActions.add(action);
      if(!choice)targets.clear();
      const saveForm=element.closest('form');
      if(saveForm && ((saveForm.id==='new-case-form' || saveForm.id==='patient-registration-form') && element.dataset['voiceAction']==='save' || saveForm.id==='case-finalisation-form' && element.dataset['voiceAction']==='finalise')){
        return new Promise<{ok:boolean;code:string}>(resolve=>{
          const finish=(ok:boolean,code:string)=>{
            clearTimeout(timer);
            saveForm.removeEventListener('antara-save-result',saved);
            resolve({ok,code});
          };
          const saved=(event:Event)=>{const ok=(event as CustomEvent<boolean>).detail===true;finish(ok,ok?'RECORD_SAVED':'SAVE_FAILED');};
          const timer=window.setTimeout(()=>finish(false,'SAVE_UNCONFIRMED'),15000);
          saveForm.addEventListener('antara-save-result',saved);
          element.click();
        });
      }
      element.click();
      await afterRender();
      return {ok:true,code:'CONTROL_ACTIVATED'};
    }
    const value=args['value'];
    if(name!=='fill_workspace_control'||!isField(element)||typeof value!=='string'||value.length>16000)
      return {ok:false,code:'INVALID_INPUT'};
    if(draft && element.closest('[data-clinical-path]'))return {ok:false,code:'USE_CAPTURE_DRAFT_READING'};
    if(element instanceof HTMLSelectElement){
      const option=Array.from(element.options).find(item=>!item.disabled&&(literalWords(item.label)===literalWords(value)||item.value===value));
      if(!option)return {ok:false,code:'UNKNOWN_OPTION'};
      element.value=option.value;
      dispatchVoiceInput(element,'change');
    }else{
      if(element instanceof HTMLInputElement && !['text','tel','email','search','number','date','time','datetime-local','url'].includes(element.type))
        return {ok:false,code:'UNSUPPORTED_INPUT'};
      const quote=String(args['spoken_quote']??'');
      const literal=(v:string)=>v.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]/gu,'');
      if(value && (element.dataset['voiceEntry']==='literal' || ['text','search','url','email','tel'].includes(element.type)) && args['translated']!==true &&
        !literal(quote).includes(literal(value)))return {ok:false,code:'EVIDENCE_MISMATCH'};
      if(!value && !/\b(?:clear|remove|erase|empty|hatao)\b|हटाओ|खाली/iu.test(quote))return {ok:false,code:'CURRENT_WORDS_REQUIRED'};
      if(element.type==='number' && value!=='' && !(Array.isArray(args['decision_numbers']) && args['decision_numbers'].includes(Number(value))))return {ok:false,code:'EVIDENCE_MISMATCH'};
      const probe=element.cloneNode(false) as HTMLInputElement|HTMLTextAreaElement;
      probe.value=value;
      if(probe.value!==value || !probe.validity.valid || (probe.maxLength>=0 && value.length>probe.maxLength))return {ok:false,code:'CHECK_FIELD_VALUE'};
      // Use the native setter so React observes the same input event as it would for typing.
      const prototype=element instanceof HTMLInputElement?HTMLInputElement.prototype:HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(prototype,'value')?.set?.call(element,value);
      dispatchVoiceInput(element,'input');
      if(element.value!==value || !element.validity.valid)return {ok:false,code:'CHECK_FIELD_VALUE'};
    }
    if(element.dataset['voiceSearch']==='patients' && lookupCommand(String(args['spoken_turn']??''))){
      element.form?.requestSubmit();
    }
    await afterRender();
    const results=element.type==='search'?element.closest('.registry-panel')?.querySelector<HTMLElement>('.registry-state'):null;
    if(results?.dataset['state']==='loading'){
      await new Promise<void>(resolve=>{
        const done=()=>{observer.disconnect();clearTimeout(timer);resolve();};
        const observer=new MutationObserver(()=>{if(results.dataset['state']!=='loading')done();});
        const timer=setTimeout(done,2500);
        observer.observe(results,{attributes:true,attributeFilter:['data-state']});
      });
    }
    return {ok:true,code:'FIELD_ENTERED',...(results?{output:{lookup_status:results.dataset['state']}}:{})};
  };
}
