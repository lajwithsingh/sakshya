import { useEffect, useState } from 'react';
import type { FormField } from '../../../server/records/formFields.ts';
import { canonicalize } from '../../../src/engine/canonicalize.ts';
import { isAntaraEntry } from '../speech/workspaceControls.ts';
import { localKey } from './workspace.ts';

type Entry = { order?:number; quote?:string; spoken:unknown; pending:boolean; recorded?:unknown; entered?:unknown; confirmed?:unknown };
type Entries = Record<string,Entry>;
export const readingText=(value:unknown)=>value==null?'(blank)':typeof value==='object'?JSON.stringify(value):String(value);

function same(field:FormField,left:unknown,right:unknown){
  if(field.type==='time' && typeof left==='string' && typeof right==='string'){
    const instant=(s:string)=>Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(s)?s:s+'+05:30');
    if(Number.isFinite(instant(left)) && instant(left)===instant(right))return true;
  }
  if(typeof left==='string' && typeof right==='string')return left.trim().normalize()===right.trim().normalize();
  return canonicalize(left??null)===canonicalize(right??null);
}

export function useFieldReview(scope:string,persist=false){
  const key=localKey('case-field-review-'+scope);
  function restore():Entries{
    if(persist){
      try{return JSON.parse(sessionStorage.getItem(key)??'{}')??{};}catch{/* Draft storage may be unavailable. */}
    }
    return {};
  }
  const [state,setState]=useState<{scope:string;entries:Entries}>(()=>({scope,entries:restore()}));
  const entries:Entries=state.scope===scope?state.entries:{};
  if(state.scope!==scope)setState({scope,entries:restore()});
  useEffect(()=>{
    if(!persist||state.scope!==scope)return;
    try{
      if(Object.keys(state.entries).length)sessionStorage.setItem(key,JSON.stringify(state.entries));
      else sessionStorage.removeItem(key);
    }catch{/* In-memory review remains available. */}
  },[state,persist,key,scope]);
  const put=(path:string,entry:Entry)=>setState(old=>({scope,entries:{...(old.scope===scope?old.entries:{}),[path]:entry}}));
  const entryFor=(field:FormField)=>entries[field.path]??(field.dictated?{spoken:field.dictated.value,pending:false}:undefined);
  return {
    clear(){setState({scope,entries:{}});},
    entryFor,
    draftEntry:(path:string)=>entries[path],
    quotes:()=>Object.fromEntries(Object.entries(entries).filter(([,e])=>!!e.quote).map(([path,e])=>[path,e.quote!])),
    change(field:FormField,previous:unknown,value:unknown,voice=isAntaraEntry(),quote=''){
      const current=entryFor(field);
      if(voice && !current?.pending){
        // A spoken correction of a value Antara captured from speech replaces it; a spoken value that
        // differs from a typed value still needs the practitioner to choose (e.g. 20% dictated vs 40% typed).
        const previousWasSpoken=!!current && same(field,'confirmed' in current?current.confirmed:current.spoken,previous);
        const conflicting=!previousWasSpoken && previous!=null && previous!=='' && !same(field,previous,value);
        put(field.path,{spoken:value,quote,order:Date.now(),recorded:field.dictated?.value,pending:conflicting,...(conflicting?{entered:previous,confirmed:previous}:{})});
        // Keep the existing entry visible until the practitioner reconciles the dictated value.
        return conflicting?previous:value;
      }
      if(current){
        const accepted='confirmed' in current?current.confirmed:current.spoken;
        put(field.path,{...current,entered:value,pending:current.pending||!same(field,accepted,value)});
      }
      return value;
    },
    resolve(field:FormField,value:unknown){
      const current=entryFor(field);
      if(current)put(field.path,{...current,recorded:field.dictated?.value,pending:false,order:Date.now(),confirmed:value});
    },
    issues(fields:readonly FormField[]){
      return fields.filter(f=>entries[f.path]?.pending).map(f=>f.label+' — confirm which reading belongs to this assessment.');
    },
    get blocked(){return Object.values(entries).some(entry=>entry.pending);},
    receipt(path:string){
      const entry=entries[path];
      return entry && !entry.pending && 'confirmed' in entry ? {spoken:entry.spoken,entered:entry.entered,original:entry.recorded??entry.spoken,confirmed:entry.confirmed}:undefined;
    },
    resolutions(){
      return Object.fromEntries(Object.entries(entries).filter(([,entry])=>!entry.pending && 'confirmed' in entry)
        .map(([path,entry])=>[path,{spoken:entry.spoken,entered:entry.entered,confirmed:entry.confirmed}]));
    },
    dictatedValues(){
      return Object.fromEntries(Object.entries(entries).filter(([,e])=>!e.pending &&
        (!('confirmed' in e)||canonicalize(e.confirmed??null)===canonicalize(e.spoken??null))).map(([path,e])=>[path,e.spoken]));
    },
  };
}
export type FieldReview=ReturnType<typeof useFieldReview>;
