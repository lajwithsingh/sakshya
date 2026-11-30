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

// Plausibility warnings (non-blocking). A value can be valid yet unlikely: the form shows the warning and Antara asks
// about it once, but the practitioner may confirm the value and continue. Ranges are deliberately wide.
const DAY=86_400_000;
const istTime=(raw:unknown)=>typeof raw==='string'
  ? Date.parse(/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d)?)?$/.test(raw)?(raw.includes('T')?raw:raw+'T00:00')+'+05:30':raw)
  : NaN;
const firstNumber=(value:unknown)=>typeof value==='number'?value:typeof value==='string'?Number(value.match(/-?\d+(?:\.\d+)?/)?.[0]??NaN):NaN;
const pressurePair=(value:unknown)=>typeof value==='string'?value.match(/(\d{2,3})\s*(?:\/|by|over)\s*(\d{2,3})/i):null;
const eventTimes:Readonly<Record<string,string>>={
  'assault.incident_at':'The injury time','road_traffic.accident_at':'The accident time',
  'poisoning.exposure_at':'The exposure time','burns.incident_at':'The burn time',
};
const vitalRanges:Readonly<Record<string,readonly [number,number,string]>>={
  'observations.pulse':[20,250,'Pulse'],'observations.respiration':[4,80,'Respiratory rate'],
  'maternal.haemoglobin':[3,20,'Haemoglobin (g/dL)'],'maternal.weight':[25,200,'Weight (kg)'],'maternal.height':[120,210,'Height (cm)'],
  'patient.age_at_visit':[0,120,'Age'],
};

export function fieldWarning(field:FormField,details:Readonly<Record<string,unknown>>,arrival?:string,now=Date.now()):string {
  const value=getPath(details,field.path);
  if(!isFilled(value) || !validFormValue(field,value))return '';
  const arrived=istTime(arrival??getPath(details,'encounter.arrived_at'));
  const reference=Number.isFinite(arrived)?arrived:now;
  if(field.type==='time'){
    const time=istTime(value);
    if(time>now+10*60_000)return 'This time is in the future. Check the date and time.';
    const event=eventTimes[field.path];
    if(event && time>arrived)return event+' is after the patient arrived. Check both times.';
    if(event && arrived-time>30*DAY)return event+' is more than 30 days before arrival. Check the date.';
    return '';
  }
  if(field.path==='maternal.lmp'){
    const time=istTime(value);
    if(time>reference)return 'The last menstrual period is after this visit. Check the date.';
    if(reference-time>300*DAY)return 'The last menstrual period is more than 10 months before this visit. Check the date.';
  }
  if(field.path==='maternal.edd'){
    const time=istTime(value);
    if(time-reference>300*DAY)return 'The expected delivery date is more than 10 months after this visit. Check the date.';
    if(reference-time>42*DAY)return 'The expected delivery date passed more than six weeks before this visit. Check the date.';
  }
  if(['observations.pulse','observations.respiration','observations.temperature'].includes(field.path) && pressurePair(value))
    return 'This looks like a blood pressure reading. Check that it is in the right field.';
  const range=vitalRanges[field.path];
  if(range){
    const n=firstNumber(value);
    if(Number.isFinite(n) && (n<range[0] || n>range[1]))return `${range[2]} of ${n} is outside the usual range (${range[0]}–${range[1]}). Check the value.`;
  }
  if(field.path==='observations.temperature'){
    const n=firstNumber(value);
    if(Number.isFinite(n) && !(n>=30 && n<=45) && !(n>=86 && n<=113))return `Temperature of ${n} is outside the usual range (30–45 °C or 86–113 °F). Check the value and unit.`;
  }
  if(field.path==='observations.blood_pressure' || field.path==='maternal.blood_pressure'){
    const pair=pressurePair(value);
    if(!pair)return Number.isFinite(firstNumber(value))?'Record blood pressure as systolic by diastolic, for example 120 by 80.':'';
    const systolic=Number(pair[1]),diastolic=Number(pair[2]);
    if(systolic<=diastolic)return `Blood pressure ${systolic}/${diastolic} has a systolic value that is not above the diastolic. Check the order.`;
    if(systolic<50 || systolic>260 || diastolic<20 || diastolic>160)return `Blood pressure ${systolic}/${diastolic} is outside the usual range. Check the value.`;
  }
  if(field.path==='wounds' && Array.isArray(value)){
    for(const [index,row] of value.entries()){
      const size=Math.max(Number(row?.length_cm)||0,Number(row?.width_cm)||0);
      if(size>60)return `Injury ${index+1} measures ${size} cm. Check the size and unit.`;
      if((Number(row?.depth_cm)||0)>20)return `Injury ${index+1} is ${row.depth_cm} cm deep. Check the depth and unit.`;
    }
  }
  if(field.path==='maternal.doses' && Array.isArray(value)){
    const future=value.findIndex(row=>istTime(row?.date)>now+DAY);
    if(future>=0)return `Dose ${future+1} has a date in the future. Check the date.`;
  }
  return '';
}

export function fieldIssues(fields:readonly FormField[],details:Readonly<Record<string,unknown>>,arrival?:string):string[]{
  return fields.flatMap(field=>{
    const problem=fieldProblem(field,details,arrival);
    return problem?[`${field.label} — ${problem}`]:[];
  });
}
