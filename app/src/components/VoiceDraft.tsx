import {CaptureMarker,capturedValue,type CaptureItem} from './VoiceCapture.tsx';
import {useLayoutEffect,useRef,useState} from 'react';
import {getPath} from '../../../src/engine/rules.ts';
import {setPath} from '../../../server/records/sections.ts';
import {fieldProblem,fieldWarning} from '../../../server/records/fieldValidation.ts';
import {reassessmentPath,type FormField} from '../../../server/records/formFields.ts';
import type {FieldReview} from '../data/fieldReview.ts';

type DraftResult={ok:boolean;code:string;output?:Record<string,unknown>};
export type DraftCapture={path:string;value:unknown;scope:string;quote:string;result?:DraftResult};
export function VoiceDraft({kind,scope,section,fields,details,change,review,arrival,patient,visit,reveal,sectionFields}:{
  section:string;
  sectionFields?:readonly FormField[];
  patient:string;visit:string;reveal:(path:string)=>void;
  kind:string;scope:string;fields:readonly FormField[];details:Readonly<Record<string,unknown>>;
  change:(field:FormField,value:unknown)=>void;review:FieldReview;arrival?:string;
}){
  const ref=useRef<HTMLSpanElement>(null);
  const [nonce]=useState(()=>crypto.randomUUID());
  const questions=sectionFields??fields;
  const recordScope=nonce+'/'+scope;
  const token=recordScope+'/'+section;
  useLayoutEffect(()=>{
    const element=ref.current;
    if(!element)return;
    function capture(event:Event){
      const data=(event as CustomEvent<DraftCapture>).detail;
      if(!data || data.scope!==token)return;
      const field=questions.find(f=>f.path===data.path && f.editable && f.path!==reassessmentPath);
      if(!field){data.result={ok:false,code:'FIELD_UNAVAILABLE'};return;}
      if(review.entryFor(field)?.pending){data.result={ok:false,code:'RESOLVE_FIELD_CONFLICT'};return;}
      // Rows dictated one at a time add to the list; a row for the same site (or dose) replaces that row.
      const existing=getPath(details,field.path);
      const rowKey=(row:unknown)=>{
        const r=(row??{}) as Record<string,unknown>;
        return field.path==='wounds'?[r['region'],r['side']].map(v=>String(v??'').trim().toLowerCase()).join('|')
          :field.path==='maternal.doses'?[r['product'],r['date']].map(v=>String(v??'').trim().toLowerCase()).join('|'):'';
      };
      if((field.path==='wounds'||field.path==='maternal.doses') && Array.isArray(existing) && existing.length && Array.isArray(data.value)){
        const merged=[...existing];
        for(const row of data.value){
          const at=merged.findIndex(old=>rowKey(old)===rowKey(row));
          if(at>=0)merged[at]=row;else merged.push(row);
        }
        data.value=merged;
      }
      const proposed=structuredClone(details) as Record<string,unknown>;
      setPath(proposed,field.path,data.value);
      if(fieldProblem(field,proposed,arrival)){data.result={ok:false,code:'INVALID_FIELD_VALUE'};return;}
      const next=review.change(field,getPath(details,field.path),data.value,true,data.quote);
      change(field,next);
      const warning=next===data.value?fieldWarning(field,proposed,arrival):'';
      data.result={ok:true,code:next===data.value?'DRAFT_FIELD_ENTERED':'RESOLVE_FIELD_CONFLICT',output:{field:field.label,...(warning?{plausibility_warning:warning}:{})}};
    }
    element.addEventListener('antara-draft-entry',capture);
    return ()=>element.removeEventListener('antara-draft-entry',capture);
  });
  const items:CaptureItem[]=[];
  const next=questions.find(field=>review.entryFor(field)?.pending);
  const question=next?'Which reading belongs to this assessment for '+next.label+'?':'';
  for(const field of questions){
    const entry=review.draftEntry(field.path);
    if(!entry&&!field.dictated)continue;
    items.push({path:field.path,label:field.label,value:capturedValue(field,getPath(details,field.path)),
      quote:entry?.quote??field.dictated?.quote??'',order:entry?.order??field.dictated?.order??0,
      state:entry?.pending?'Needs clarification':entry?'confirmed' in entry?'Corrected in draft':'In draft':'Saved'});
  }
  items.sort((a,b)=>b.order-a.order);
  const warnings=questions.filter(field=>field.editable).map(field=>({path:field.path,label:field.label,message:fieldWarning(field,details,arrival)})).filter(item=>item.message);
  return <><span hidden ref={ref} data-draft-scope={token} data-case-kind={kind} data-voice-fields={JSON.stringify(questions.filter(f=>f.editable && f.path!==reassessmentPath).map(({path,label,type,options,columns})=>({path,label,type,options,columns})))}/>
    <CaptureMarker summary={{scope:recordScope,patient,visit,mode:'draft',items,question,nextPath:next?.path??'',warnings}} reveal={reveal}/></>;

}
