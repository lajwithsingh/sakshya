import {CaptureMarker,capturedValue,type CaptureItem} from './VoiceCapture.tsx';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {getPath} from '../../../src/engine/rules.ts';
import {setPath} from '../../../server/records/sections.ts';
import {fieldProblem,fieldWarning} from '../../../server/records/fieldValidation.ts';
import {reassessmentPath,type FormField} from '../../../server/records/formFields.ts';
import type {FieldReview} from '../data/fieldReview.ts';

type DraftResult={ok:boolean;code:string;output?:Record<string,unknown>};
export type DraftCapture={path:string;value:unknown;scope:string;quote:string;result?:DraftResult};
export function VoiceDraft({kind,scope,fields,details,change,review,arrival,patient,visit,reveal}:{
  patient:string;visit:string;reveal:(path:string)=>void;
  kind:string;scope:string;fields:readonly FormField[];details:Readonly<Record<string,unknown>>;
  change:(field:FormField,value:unknown)=>void;review:FieldReview;arrival?:string;
}){
  const ref=useRef<HTMLSpanElement>(null);
  const [nonce]=useState(()=>crypto.randomUUID());
  // While Antara asks about an unlikely value, keep that field on screen instead of moving to the next question.
  const [heldPath,setHeldPath]=useState('');
  const token=nonce+'/'+scope;
  useLayoutEffect(()=>{
    const element=ref.current;
    if(!element)return;
    function capture(event:Event){
      const data=(event as CustomEvent<DraftCapture>).detail;
      if(!data || data.scope!==token)return;
      const field=fields.find(f=>f.path===data.path && f.editable && f.path!==reassessmentPath);
      if(!field){data.result={ok:false,code:'FIELD_UNAVAILABLE'};return;}
      if(review.entryFor(field)?.pending){data.result={ok:false,code:'RESOLVE_FIELD_CONFLICT'};return;}
      const proposed=structuredClone(details) as Record<string,unknown>;
      setPath(proposed,field.path,data.value);
      if(fieldProblem(field,proposed,arrival)){data.result={ok:false,code:'INVALID_FIELD_VALUE'};return;}
      const next=review.change(field,getPath(details,field.path),data.value,true,data.quote);
      change(field,next);
      if(next!==data.value)reveal(field.path);
      const warning=next===data.value?fieldWarning(field,proposed,arrival):'';
      if(warning){setHeldPath(field.path);reveal(field.path);}else if(next===data.value)setHeldPath('');
      data.result={ok:true,code:next===data.value?'DRAFT_FIELD_ENTERED':'RESOLVE_FIELD_CONFLICT',...(warning?{output:{plausibility_warning:warning}}:{})};
    }
    element.addEventListener('antara-draft-entry',capture);
    return ()=>element.removeEventListener('antara-draft-entry',capture);
  });
  const items:CaptureItem[]=[];
  let next=fields.find(field=>review.entryFor(field)?.pending);
  let question=next?'Which reading belongs to this assessment for '+next.label+'?':'';
  if(!next){
    next=fields.find(field=>field.editable && field.path!==reassessmentPath && !!fieldProblem(field,details,arrival));
    if(next)question=next.question||('What should I record for '+next.label+'?');
  }
  for(const field of fields){
    const entry=review.draftEntry(field.path);
    if(!entry&&!field.dictated)continue;
    items.push({path:field.path,label:field.label,value:capturedValue(field,getPath(details,field.path)),
      quote:entry?.quote??field.dictated?.quote??'',order:entry?.order??field.dictated?.order??0,
      state:entry?.pending?'Needs clarification':entry?'confirmed' in entry?'Corrected in draft':'In draft':'Saved'});
  }
  items.sort((a,b)=>b.order-a.order);
  // Once Antara has filled anything, keep the screen on the tab of the next required question,
  // so the practitioner always sees the section she is asking about.
  const nextPath=next?.path??'';
  const voiceActive=items.some(item=>item.state!=='Saved');
  useEffect(()=>{if(nextPath && voiceActive && !heldPath)reveal(nextPath);},[nextPath,voiceActive,heldPath]);
  return <><span hidden ref={ref} data-draft-scope={token} data-case-kind={kind}/>
    <CaptureMarker summary={{scope:token,patient,visit,mode:'draft',items,question,nextPath:next?.path??''}} reveal={reveal}/></>;

}
