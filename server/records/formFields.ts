import { guidanceForField } from './fieldGuidance.ts';
import jsonLogic from 'json-logic-js';
import { hospitalFields } from '../../src/engine/hospitalFields.ts';
import { type RuleFile } from '../../src/engine/rules.ts';
import { entityFor, groupFor, placementFor } from './sections.ts';
export { groupFor } from './sections.ts';

export const reassessmentPath='observations.reassessments';

export interface FormField {
  path:string; label:string; question:string; group:string;
  type:'text'|'time'|'number'|'choice'|'rows';
  options?:string[];
  columns?:string[];
  editable:boolean;
  guidance?:ReturnType<typeof guidanceForField>;
  ruleReferences?:{title:string;url:string;pinpoint?:string|undefined;verified:boolean}[];
  dictated?:{ value:unknown;quote?:string;order?:number };
  required?:boolean;
  when?:unknown;
  supplemental?:boolean;
  /** Which record the value is saved to: the patient, the case, or the visit being recorded (F38). */
  entity?:'patient'|'case'|'visit';
}

export interface EditableFieldCapability {
  readonly path:string;
  readonly type:FormField['type'];
  readonly group:string;
  readonly supplemental:boolean;
}

export function getFormFields(rules:RuleFile, details?:Readonly<Record<string,unknown>>):FormField[] {
  const fields = new Map<string,FormField>();
  for(const rule of rules.rules) {
    if(details && rule.when && !jsonLogic.apply(rule.when as never,details)) continue;
    for(const path of rule.require ?? []) {
      const field:FormField={path,label:rule.title,question:rule.gap_question?.['en'] ?? rule.message,group:groupFor(path),type:'text',editable:path!=='patient.patient_number'};
      field.required=rule.severity==='block';
      if(rule.when)field.when=rule.when;
      if(path.endsWith('_at'))field.type='time';
      if(path==='burns.tbsa_percent')field.type='number';
      if(path==='assault.subtype')Object.assign(field,{type:'choice',options:['general','blunt','firearm']});
      if(path==='maternal.dose_status')Object.assign(field,{type:'choice',options:['recorded','none','unknown']});
      if(path==='maternal.doses')Object.assign(field,{type:'rows',columns:['product','date','dose','source']});
      if(path==='wounds')Object.assign(field,{type:'rows',columns:['type','region','side','length_cm','width_cm','depth_cm','depth_desc','nature','weapon','age_desc']});
      fields.set(path,field);
    }
  }
  for (const field of hospitalFields(rules.form_id)) {
    const required=fields.get(field.path);
    if(required){required.group=field.group;continue;}
    fields.set(field.path, {
      ...field, question:'', type:field.path.endsWith('_at') ? 'time' : 'text', editable:true, supplemental:true,
      ...(field.path==='sexual_violence.report_purpose'?{type:'choice',options:['Clinical care','Section 184']}:{}),
      ...(field.path==='evidence_items.inventory'?{type:'rows',columns:['type','description','seal_reference','collected_at']}:{}),
      ...(field.path==='evidence_items.transfer'?{type:'rows',columns:['evidence_index','handed_to','receipt_reference','handed_at']}:{}),
    });
  }
  fields.set(reassessmentPath,{
    path:reassessmentPath,label:'Later assessments',question:'',group:'findings',
    type:'rows',columns:['assessed_at','field','reading'],editable:true,supplemental:true,
  });
  return [...fields.values()].map(field=>{
    const ruleReferences=rules.rules
      .filter(rule=>rule.require?.includes(field.path)||rule.require_any?.includes(field.path))
      .flatMap(rule=>rule.citations.map(ref=>({...rules.sources[ref.source]!,pinpoint:ref.pinpoint,verified:ref.verified})));
    return {...field,guidance:guidanceForField(field.path),ruleReferences,entity:entityFor(placementFor(field.path))};
  });
}

export function getEditableFieldCapabilities(rules:RuleFile, details?:Readonly<Record<string,unknown>>):EditableFieldCapability[] {
  return getFormFields(rules,details).filter(field=>field.editable).map(field=>({
    path:field.path,type:field.type,group:field.group,supplemental:field.supplemental===true,
  }));
}

export function validFormValue(field:FormField,value:unknown):boolean {
  if(value===null)return true;
  if(field.path==='encounter.companion_name' && typeof value==='string' &&
    /^(?:(?:the|a|her|his|their)\s+)?(?:neighbou?r|relative|friend|father|mother|husband|wife|brother|sister|guardian|padosi|pita|mata|pati|patni|पड़ोसी|पड़ोसी ने|पिता|माता|पति|पत्नी)[.!]?$/iu.test(value.trim()))return false;
  if(field.type==='number')return typeof value==='number' && Number.isFinite(value) && value>=0 && value<=100;
  if(field.type==='choice')return typeof value==='string' && !!field.options?.includes(value);
  if(field.type==='time')return typeof value==='string' && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value));
  if(field.type==='rows')return Array.isArray(value) && value.length<=100 && value.every(row=>{
    if(!row || typeof row!=='object' || Array.isArray(row)) return false;
    if(Object.keys(row).some(k=>!field.columns?.includes(k) && !(field.path==='wounds' && ['n','site_detail','bns116_clause','evidence'].includes(k)))) return false;
    if(field.path===reassessmentPath)return typeof row.assessed_at==='string' && Number.isFinite(Date.parse(row.assessed_at))
      && typeof row.field==='string' && row.field.length>0 && row.field.length<=160
      && typeof row.reading==='string' && row.reading.trim().length>0 && row.reading.length<=20000;
    if(field.path==='maternal.doses')return field.columns!.every(k=>typeof row[k]==='string' && row[k].trim()) &&
      /^\d{4}-\d\d-\d\d$/.test(row.date) && Number.isFinite(Date.parse(row.date)) && new Date(row.date).toISOString().slice(0,10)===row.date;
    if(field.path==='evidence_items.inventory')return typeof row.type==='string' && row.type.trim().length>=2 &&
      typeof row.collected_at==='string' && Number.isFinite(Date.parse(row.collected_at));
    if(field.path==='evidence_items.transfer')return Number.isInteger(Number(row.evidence_index)) && Number(row.evidence_index)>0 &&
      typeof row.handed_to==='string' && row.handed_to.trim().length>=2 && typeof row.handed_at==='string' && Number.isFinite(Date.parse(row.handed_at));
    return typeof row.type==='string' && !!row.type.trim() && typeof row.region==='string' && !!row.region.trim()
      && ['length_cm','width_cm','depth_cm'].every(k=>row[k]==null || (typeof row[k]==='number' && Number.isFinite(row[k]) && row[k]>=0));
  });
  return typeof value==='string' && value.trim().length>0 && value.length<=8000;
}
