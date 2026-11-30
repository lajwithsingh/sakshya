import {useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {FormField} from '../../../server/records/formFields.ts';

export type CaptureItem={path:string;label:string;value:string;quote:string;order:number;state:'Saved'|'In draft'|'Needs clarification'|'Corrected in draft'};
export type CaptureSummary={scope:string;patient:string;visit:string;items:CaptureItem[];question:string;nextPath:string;mode:'draft'|'record';
  /** Valid but unlikely values on the form, the same ones shown as amber notes. */
  warnings?:{path:string;label:string;message:string}[]};
const selector='[data-voice-capture]';
const changed='antara-capture-changed';

function rawSnapshot(){return document.querySelector<HTMLElement>(selector)?.dataset['voiceCapture']??'';}
function subscribe(listener:()=>void){document.addEventListener(changed,listener);return ()=>document.removeEventListener(changed,listener);}
export function readCapture():CaptureSummary|null{
  const raw=rawSnapshot();
  return raw?JSON.parse(raw) as CaptureSummary:null;
}

export function capturedValue(field:FormField,value:unknown):string{
  if(field.type==='time'&&typeof value==='string'&&Number.isFinite(Date.parse(value))){
    const instant=/Z$|[+-]\d\d:\d\d$/.test(value)?value:value+'+05:30';
    return new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(new Date(instant));
  }
  if(Array.isArray(value))return value.map(row=>Object.entries(row??{}).map(([key,v])=>key.replaceAll('_',' ')+' '+String(v??'')).join(', ')).join(' · ');
  return String(value??'—')+(field.path==='burns.tbsa_percent'&&value!=null?'%':'');
}

export function CaptureMarker({summary,reveal}:{summary:CaptureSummary;reveal:(path:string)=>void}){
  const node=useRef<HTMLSpanElement>(null);
  const serialized=JSON.stringify(summary);
  useLayoutEffect(()=>{
    document.dispatchEvent(new Event(changed));
    return ()=>queueMicrotask(()=>document.dispatchEvent(new Event(changed)));
  },[serialized]);
  useLayoutEffect(()=>{
    const marker=node.current;
    if(!marker)return;
    function show(event:Event){
      const path=(event as CustomEvent<string>).detail;
      reveal(path);
      requestAnimationFrame(()=>{
        if(!marker?.isConnected)return;
        const field=marker.closest('article.case-details,form.case-details-form,section.form-editor')?.querySelector<HTMLElement>('[data-clinical-path="'+CSS.escape(path)+'"]');
        if(!field)return;
        (field.querySelector<HTMLElement>('input,select,textarea,button')??field).focus({preventScroll:true});
        field.scrollIntoView({block:'nearest'});
      });
    }
    marker.addEventListener('antara-reveal-field',show);
    return ()=>marker.removeEventListener('antara-reveal-field',show);
  });
  return <span hidden ref={node} data-voice-capture={serialized}/>;
}

export function revealCapturedField(scope:string,path:string){
  const marker=document.querySelector<HTMLElement>(selector);
  if(!marker||readCapture()?.scope!==scope)return false;
  marker.dispatchEvent(new CustomEvent('antara-reveal-field',{detail:path}));
  return true;
}

export function VoiceCapturePanel(){
  const raw=useSyncExternalStore(subscribe,rawSnapshot,()=> '');
  const [selected,setSelected]=useState({scope:'',path:''});
  const [expanded,setExpanded]=useState('');
  if(!raw)return null;
  const summary:CaptureSummary=JSON.parse(raw);
  const {scope,patient,visit,items,question,nextPath}=summary;
  const visible=expanded===scope?items:items.slice(0,4);
  return <section className="voice-capture-panel" aria-label="Clinical capture">
    <header><strong>{patient}</strong><span>{visit}</span></header>
    {visible.length>0&&<><h4>Captured fields</h4><ul>{visible.map(item=>{
      const open=selected.scope===scope&&selected.path===item.path;
      return <li key={item.path}><button type="button" aria-expanded={open} onClick={()=>{
        setSelected({scope,path:open?'':item.path});
        if(!open)revealCapturedField(scope,item.path);
      }}><span>{item.label}</span><strong>{item.value}</strong><small>{item.state}</small></button>
      {open&&(item.quote?<blockquote dir="auto">{item.state==='Corrected in draft'&&<small>Earlier dictation · </small>}{item.quote}</blockquote>:<small>Original words unavailable for this entry.</small>)}</li>;
    })}</ul>{items.length>4&&<button type="button" onClick={()=>setExpanded(expanded===scope?'':scope)}>{expanded===scope?'Show fewer':'Show all '+items.length+' fields'}</button>}</>}
    {question&&<div className="voice-capture-next"><small>Next question</small>{nextPath?<button type="button" onClick={()=>revealCapturedField(scope,nextPath)}>{question}</button>:<p>{question}</p>}</div>}
  </section>;
}
