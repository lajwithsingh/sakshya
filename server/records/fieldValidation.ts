import {getPath,isFilled} from '../../src/engine/rules.ts';
import {validFormValue,type FormField} from './formFields.ts';

export function fieldProblem(field:FormField,details:Readonly<Record<string,unknown>>,arrival?:string):string {
  const value=getPath(details,field.path);
  if(!isFilled(value))return field.required ? 'Required' : '';
  if(!validFormValue(field,value))return field.type==='rows'?'Complete each row and check its values.':'Check the value and format.';
  const timestamp=(raw:unknown)=>typeof raw==='string'
    ? Date.parse(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(raw)?raw+'+05:30':raw)
    : NaN;
  const time=timestamp(value);
  const exam=timestamp(getPath(details,'encounter.examined_at'));
  if(field.path==='encounter.examined_at' && time<timestamp(arrival??getPath(details,'encounter.arrived_at')))return 'Examination precedes arrival. Check both times.';
  if(field.path==='encounter.exam_completed_at' && time<exam)return 'Completion precedes the examination start.';
  if(field.path==='maternal.edd' && time<=timestamp(getPath(details,'maternal.lmp')))return 'Expected delivery must follow the recorded last menstrual period.';
  return '';
}

export function fieldIssues(fields:readonly FormField[],details:Readonly<Record<string,unknown>>,arrival?:string):string[]{
  return fields.flatMap(field=>{
    const problem=fieldProblem(field,details,arrival);
    return problem?[`${field.label} — ${problem}`]:[];
  });
}
