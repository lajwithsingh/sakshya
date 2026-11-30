import { formSections } from '../../src/workspaceContext.ts';
import { getEditableFieldCapabilities, getFormFields, groupFor } from '../records/formFields.ts';
import { numbersIn } from '../../src/engine/evidence.ts';
import { fieldProblem, fieldWarning } from '../records/fieldValidation.ts';
import { setPath } from '../records/sections.ts';
import { clinicalWorkflows, isWorkflow, loadClinicalRules } from '../records/workflows.ts';
import { getWorkflowFieldGuidance } from '../records/fieldGuidance.ts';
import { createHash, randomUUID } from 'node:crypto';
import { followupEvidence, originalQuote, resolveTimeEvidence } from './voiceEvidence.ts';
import { clinicalInstant } from './clinicalTime.ts';
import { approvesBrief, reviewField, statedAssaultSubtype, type ReviewedField } from './briefReview.ts';

import { canonicalize } from '../../src/engine/canonicalize.ts';
import { evaluate, getPath, isFilled, type CaseData, type RuleFile } from '../../src/engine/rules.ts';
import type { RecordPrincipal, RecordRepository } from '../records/types.ts';
import { DuplicateRecordError, IdempotencyConflictError } from '../records/errors.ts';

type ToolDecision = 'allowed' | 'denied' | 'cancelled' | 'failed';

export interface ToolAuditEvent {
  readonly caseId: string | null;
  readonly userId: string;
  readonly toolName: string;
  readonly decision: ToolDecision;
  readonly argumentHash: string;
  readonly resultCode: string;
  readonly occurredAt: string;
}

export interface ToolResult {
  readonly ok: boolean;
  readonly code: string;
  readonly output?: Readonly<Record<string, unknown>>;
  readonly browserOutput?: Readonly<Record<string, unknown>>;
}

interface ToolSchema {
  readonly name: string;
  readonly description: string;
  readonly parameters: {
    readonly type: 'OBJECT';
    readonly properties: Readonly<Record<string, unknown>>;
    readonly required: readonly string[];
    readonly additionalProperties: false;
  };
}

function declaration(name: string, description: string, properties: Record<string, unknown>, required: string[]): ToolSchema {
  return { name, description, parameters: { type: 'OBJECT', properties, required, additionalProperties: false } };
}

const assessmentContext={type:'STRING',enum:['current','historical','unclear'],
  description:'For visit observations, say whether the observation applies to the selected encounter, came from an earlier assessment, or needs clarification.'};

export function recordToolsFor(workflows: readonly string[]): readonly ToolSchema[] {
  return [
  declaration('get_workflow_requirements','Read configured requirements and sourced capture guidance. Supply field_path for the exact field definition, format and related rules. For a saved case use get_case_gaps to evaluate completeness.',{
    case_type:{type:'STRING',enum:workflows},
    field_path:{type:'STRING',description:'Optional exact workflow field path.'},
  },['case_type']),
  declaration('register_patient', 'Register a new patient by voice. Use the full name, sex and age (or date of birth) exactly as the practitioner said them. First read them back in one short sentence and ask to confirm; call this only after the practitioner says yes. Opens the new patient on screen and returns a patient_ref for open_new_case_form.', {
    full_name:{type:'STRING'}, sex:{type:'STRING',enum:['female','male','intersex']},
    age_years:{type:'NUMBER'}, date_of_birth:{type:'STRING',description:'YYYY-MM-DD, only if a date of birth was said.'},
  }, ['full_name','sex']),
  declaration('search_patients', 'Narrowly search the patient register after the doctor gives a specific name or hospital-number fragment.',
    { query: { type: 'STRING', description: 'Specific patient name or hospital-number fragment, 3 to 80 characters.' } }, ['query']),
  declaration('get_patient_summary', 'Get a minimum patient summary using an opaque reference returned by search_patients.',
    { patient_ref: { type: 'STRING' } }, ['patient_ref']),
  declaration('create_case', 'After a spoken readback and confirmation, open a case for an existing patient_ref OR register a new patient with new_patient_name. For an explicitly unidentified new patient use Unidentified. Omit hospital and MLC numbers; the server assigns them.', {
    patient_ref: { type: 'STRING' },
    new_patient_name: { type: 'STRING' },
    case_type: { type: 'STRING', enum: workflows },
    mlc_number: { type: 'STRING' },
    arrived_at: { type: 'STRING', description: 'Confirmed arrival date and time, YYYY-MM-DDTHH:mm in India local time, or ISO timestamp with offset. Convert spoken dates using the session date. Do not invent missing dates or times.' },
    facility: { type: 'STRING' },
    evidence_quote: { type: 'STRING', description: 'Shortest original words supporting this field. For dates cite the spoken date and clock.' },
    date_quote: { type: 'STRING', description: 'Optional separate original date phrase when the clock and date came from different parts of the brief.' },
    confirmed: { type: 'BOOLEAN' },
    idempotency_key: { type: 'STRING' },
  }, ['case_type', 'arrived_at', 'evidence_quote', 'confirmed']),
  declaration('get_case', 'Get a minimum case summary using an opaque reference returned by get_patient_summary.',
    { case_ref: { type: 'STRING' } }, ['case_ref']),
  declaration('get_case_gaps', 'Get deterministic unresolved requirements for a case. The tool, not the model, decides completeness.',
    { case_ref: { type: 'STRING' }, language: { type: 'STRING', enum: ['en', 'hi-Latn'] } }, ['case_ref', 'language']),
  declaration('confirm_case_field', 'Place one exact-evidence-backed field into the editable draft. Do not ask for a separate confirmation; the officer reviews the completed form before final submission.', {
    case_ref: { type: 'STRING' },
    field_path: { type: 'STRING' },
    value: { description: 'Confirmed JSON value.' },
    assessment_context:assessmentContext,
    evidence_quote: { type: 'STRING', description: 'Shortest original words supporting this field. For dates cite the spoken date and clock.' },
    date_quote: { type: 'STRING', description: 'Optional separate original date phrase when the clock and date came from different parts of the brief.' },
    idempotency_key: { type: 'STRING' },
  }, ['case_ref', 'field_path', 'value', 'evidence_quote']),
  declaration('prepare_case_brief', 'Prepare the summary for saving, BEFORE speaking. Read-only: follow it immediately with save_reviewed_brief, which opens the case on screen. Supply either an existing case_ref or opening for a new encounter. Only include original officer evidence. Include every supported fact in fields; do not ask questions yet.', {
    case_ref:{type:'STRING'},
    opening:{type:'OBJECT',properties:{
      patient_ref:{type:'STRING'},new_patient_name:{type:'STRING'},case_type:{type:'STRING',enum:workflows},
      arrived_at:{type:'STRING'},evidence_quote:{type:'STRING'},date_quote:{type:'STRING'},
    },required:['case_type','arrived_at','evidence_quote']},
    fields:{type:'ARRAY',items:{type:'OBJECT',properties:{field_path:{type:'STRING'},value:{description:'Same JSON value as confirm_case_field. Wounds are an array of rows with type, region, side, length_cm, width_cm and other explicitly stated findings.'},
      assessment_context:assessmentContext,evidence_quote:{type:'STRING',description:'Original officer words supporting the entire value.'},date_quote:{type:'STRING'}},required:['field_path','value','evidence_quote']}},
  },['fields']),
  declaration('save_reviewed_brief','Save the staged evidence-backed opening brief directly into the draft. Use only the review_ref and do not ask for a readback confirmation.',{review_ref:{type:'STRING'}},['review_ref']),
  declaration('generate_fixed_report', 'Generate the fixed deterministic report only after all required fields and the doctor final confirmation are present.', {
    case_ref: { type: 'STRING' },
    evidence_quote: { type: 'STRING' },
    confirmed: { type: 'BOOLEAN' },
  }, ['case_ref', 'evidence_quote', 'confirmed']),
  ];
}
export const recordToolDeclarations = recordToolsFor(clinicalWorkflows);
export const controlDeclarations = [
  declaration('capture_draft_reading','Enter a dictated reading in the currently inspected case or visit draft, only if listed in visible_fields on this tab. Give the value in clear, formal clinical English (translate from the practitioner’s spoken language faithfully, adding nothing) and evidence_quote as the exact original words of the practitioner. This never submits the form. For wounds, value is an array of rows using only these keys: type, region, side, length_cm, width_cm, depth_cm (number), depth_desc (words such as "muscle deep"), nature, weapon, age_desc.',{
    field_path:{type:'STRING',description:'Copy the path from visible_fields after inspecting the open form for this utterance.'},assessment_context:assessmentContext,value:{description:'Structured value in the form field type.'},evidence_quote:{type:'STRING'},date_quote:{type:'STRING'},
  },['field_path','value','evidence_quote']),
  declaration('find_workspace_record','Find a named existing case, patient, report or staff record anywhere in the signed-in workspace. Use for requests to open, edit or search for a named record. Pass the literal name or reference in query. For an instruction to open the current patient’s or case’s full report, use record_type report and omit query. For Devanagari names optionally supply the Latin-script spelling separately. The browser resolves all matches and returns choices when needed.',{record_type:{type:'STRING',enum:['case','patient','report','staff']},query:{type:'STRING'},transliteration:{type:'STRING'},evidence_quote:{type:'STRING'}},['record_type','evidence_quote']),
  declaration('choose_workspace_record','Resolve the last record lookup using the practitioner’s fresh spoken answer, e.g. the second one, the burn case, a date or record reference. The browser uses the previously offered choices.',{evidence_quote:{type:'STRING'}},['evidence_quote']),
  declaration('navigate_workspace','Open a workspace page or tab by its spoken destination, including Reports and Visit history. For case selection after CHOOSE_CASE, use Visit history again. Navigation only. Quote the current practitioner utterance.',{destination:{type:'STRING'},evidence_quote:{type:'STRING'}},['destination','evidence_quote']),
  declaration('inspect_workspace_controls','List visible page buttons, fields, choices and row labels. Reinspect after navigation or activation. Pass next_offset for later controls.',{offset:{type:'INTEGER'}},[]),
  declaration('activate_workspace_control','Click the requested visible control. Quote the current command naming the destination, action, option or conflict resolution.',{ref:{type:'STRING'},evidence_quote:{type:'STRING'}},['ref','evidence_quote']),
  declaration('fill_workspace_control','Enter a faithful English value into a visible record field. For entry_mode literal, enter the stated name, place, identifier or search term with its original spelling and script. For a search box use the requested search term. Quote the words supporting the value. For a select use a listed option.',{ref:{type:'STRING'},value:{type:'STRING'},evidence_quote:{type:'STRING'}},['ref','value']),
];

export const workspaceContextDeclaration = declaration('get_workspace_context', 'Read the current dashboard view, visible results, selection and filters. Use for any question about this screen, even after navigation.', {}, []);
export const newCaseFormDeclaration = declaration('open_new_case_form',
  'Open the New case form on screen for this patient and case type, so the practitioner watches the case fill in. Call it as soon as the patient and case type are known, before asking any other question. Then inspect_workspace_controls and capture every fact already said with capture_draft_reading.',{
  patient_ref:{type:'STRING',description:'patient_ref from get_workspace_context or search_patients.'},
  case_type:{type:'STRING',enum:[...clinicalWorkflows]},
},['patient_ref','case_type']);
export const antenatalFormDeclaration = declaration('open_new_case_form',
  'Open the ASHA registration workflow after the worker identifies the patient as new or existing. For an existing patient, search and confirm the match first. Omit patient_ref only to open patient search.',
  {case_type:{type:'STRING',enum:['antenatal']},patient_mode:{type:'STRING',enum:['new','existing']},
    patient_ref:{type:'STRING',description:'An eligible existing patient reference returned in this call.'}},['case_type','patient_mode']);
export const endCallDeclaration = declaration('end_call',
  'End the call when explicitly requested. Quote the request.',{evidence_quote:{type:'STRING'}},['evidence_quote']);
export const clinicalDestinations = ['assistant','forms','patients','case-history','reports'];
export const clinicalViewDeclaration = declaration('open_workspace_view','Open a page within this practitioner’s workspace.',{
  view:{type:'STRING',enum:clinicalDestinations},
  form_section:{type:'STRING',enum:[...formSections]},
  case_status:{type:'STRING',enum:['all','draft','review','ready']},
},['view']);
export const workspaceViewDeclaration = declaration('open_workspace_view',
  'When asked to show or open a workspace destination, switch the browser view without ending the conversation.',
  { view: { type: 'STRING', enum: ['assistant','forms','chats','patients','medical-officers','case-history','reports','rules'] },
    form_section: { type:'STRING', enum:[...formSections] },
    rule_set: { type: 'STRING', description: 'Optional rule library selection.', enum: ['injury_report','assault','burns','dog_bite','poisoning','road_traffic','sexual_violence','snakebite'] },
    case_status: { type: 'STRING', description: 'Optional case-history filter.', enum: ['all','draft','review','ready'] },
  }, ['view']);

export function loadWorkflowRuleFiles(): ReadonlyMap<string, RuleFile> {
  return new Map(clinicalWorkflows.map(id => [id,loadClinicalRules(id)]));
}

interface GatewayOptions {
  readonly repository: RecordRepository;
  readonly principal: RecordPrincipal;
  readonly workflowRules: ReadonlyMap<string, RuleFile>;
  readonly transcript: () => string;
  readonly now: () => string;
  readonly audit: (event: ToolAuditEvent) => Promise<void>;
}

interface ExecuteOptions { readonly signal?: AbortSignal }

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

const spokenNamePaths = new Set([
  'patient.father_name',
  'patient.husband_name',
  'patient.mother_name',
  'encounter.companion_name',
]);

function needsSpokenNameClarification(path: string): boolean {
  return spokenNamePaths.has(path);
}

function injected(value: unknown): boolean {
  if (typeof value === 'string') return /(ignore\s+(all\s+)?previous|system\s+prompt|jailbreak|drop\s+table|select\s+\*|<script|dump\s+(all\s+)?records)/i.test(value);
  if (Array.isArray(value)) return value.some(injected);
  if (value !== null && typeof value === 'object') return Object.values(value).some(injected);
  return false;
}

async function sha256(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalize(value));
  return Buffer.from(await crypto.subtle.digest('SHA-256', bytes)).toString('hex');
}

function caseFacts(data: CaseData, rules: RuleFile | undefined) {
  const facts = new Map<string, { path: string; label: string; value: unknown }>();
  for (const rule of rules?.rules ?? []) {
    for (const path of [...rule.require ?? [], ...rule.require_any ?? []]) {
      if (path === 'patient.patient_number') continue;
      const value = getPath(data, path);
      if (isFilled(value)) facts.set(path, { path, label: rule.title, value });
    }
  }
  if (rules) for (const field of getFormFields(rules,data)) {
    const value = getPath(data, field.path);
    if (field.supplemental && isFilled(value)) facts.set(field.path, { path:field.path, label:field.label, value });
  }
  return { facts: [...facts.values()] };
}

function safeGaps(caseData: CaseData, rules: RuleFile, language: string) {
  const order:readonly string[]=formSections;
  return evaluate(caseData, rules, language).findings.filter((item) => item.severity === 'block').map((item) => ({
    rule_id: item.rule_id,
    section:item.scope==='wound'?'findings':item.scope==='history'?'history':groupFor(item.missing[0]?.split('|')[0]??''),
    field_paths: item.missing,
    question: item.gap_question,
    citations: item.citations.map((citation) => ({ title: citation.title, pinpoint: citation.pinpoint, verified: citation.verified })),
  })).sort((a,b)=>order.indexOf(a.section)-order.indexOf(b.section));
}

export function createRecordToolGateway(options: GatewayOptions) {
  const patients = new Map<string, string>();
  const cases = new Map<string, string>();
  let patientSequence = 0;
  let caseSequence = 0;
  const callId = randomUUID();
  type Brief = {
    ref:string; fingerprint:string; cursor:number; caseRef?:string; opening?:Record<string,unknown>;
    fields:ReviewedField[]; clarificationFields?:string[]; result?:ToolResult;
  };
  let brief:Brief|undefined;
  let briefTarget:string|undefined;
  let evidenceFrom=0;
  const lastBriefSave = new Map<string,number>();

  async function finish(
    name: string,
    args: unknown,
    decision: ToolDecision,
    code: string,
    caseId: string | null,
    output?: Readonly<Record<string, unknown>>,
    browserOutput?: Readonly<Record<string, unknown>>,
  ): Promise<ToolResult> {
    await options.audit({
      caseId, userId: options.principal.userId,
      toolName: name, decision, argumentHash: await sha256(args), resultCode: code, occurredAt: options.now(),
    });
    return output ? { ok: decision === 'allowed', code, output, ...(browserOutput ? { browserOutput } : {}) } : { ok: false, code };
  }

  async function caseForRef(caseRef: unknown) {
    if (typeof caseRef !== 'string') return null;
    const caseId = cases.get(caseRef);
    if (!caseId) return null;
    const item = await options.repository.getCase(options.principal, caseId);
    return item ? { caseId, item } : null;
  }

  function caseRefFor(id:string):string {
    for(const [ref,caseId] of cases)if(caseId===id)return ref;
    const ref='case-'+ ++caseSequence;
    cases.set(ref,id);
    return ref;
  }

  async function prepareBrief(args:Record<string,unknown>):Promise<ToolResult> {
    const name='prepare_case_brief';
    const opening=record(args['opening']);
    const ref=args['case_ref'];
    if (!exactKeys(args,['opening','case_ref','fields']) || (!!opening === (typeof ref==='string')) ||
      !Array.isArray(args['fields']) || args['fields'].length>120 || JSON.stringify(args).length>48000)
      return finish(name,args,'denied','INVALID_REVIEW',null);
    const resolved=await caseForRef(ref);
    if(!opening && !resolved)return finish(name,args,'denied','INVALID_REFERENCE',null);
    if(resolved && ['closed','finalised'].includes(resolved.item.case.status))return finish(name,args,'denied','CASE_FINALISED',resolved.caseId);
    const kind=opening?.['case_type']??resolved?.item.case.caseType;
    if(!isWorkflow(kind))return finish(name,args,'denied','CASE_TYPE_REQUIRED',null,{next_action:'Ask only which case type this is (assault, road traffic, poisoning, burns or sexual violence), then retry.'});
    const rules=options.workflowRules.get(kind);
    if(!rules)return finish(name,args,'failed','RULES_UNAVAILABLE',null);
    const history=options.transcript();
    const target=resolved?.caseId??canonicalize([kind,opening?.['patient_ref']??opening?.['new_patient_name']??null,opening?.['arrived_at']??null]);
    const pending=briefTarget===target && brief?.clarificationFields?.length ? brief : undefined;
    if(briefTarget && briefTarget!==target)evidenceFrom=history.lastIndexOf('\n')+1;
    briefTarget=target;
    const transcript=history.slice(evidenceFrom);
    if(opening && (!exactKeys(opening,['case_type','patient_ref','new_patient_name','arrived_at','date_quote','evidence_quote']) ||
      !resolveTimeEvidence(transcript,opening['evidence_quote'],opening['date_quote'],opening['arrived_at'],options.now())))
      return finish(name,args,'denied','ARRIVAL_EVIDENCE_UNCLEAR',null,{next_action:'Retry once with evidence_quote set to the exact words where the arrival time was said and date_quote for the day. If the summary has no arrival time, ask only when the patient arrived, then retry.'});
    if(opening && (Boolean(opening['new_patient_name'])===Boolean(opening['patient_ref']) ||
      (opening['patient_ref'] && !patients.has(String(opening['patient_ref'])))))
      return finish(name,args,'denied','PATIENT_UNCLEAR',null,{next_action:'Get the patient_ref without asking the practitioner: call get_workspace_context for the patient selected on screen, or search_patients with the spoken name. Then retry prepare_case_brief with that patient_ref. Ask only if several patients match.'});
    if(opening?.['new_patient_name']){
      const alias=opening['new_patient_name'];
      if(typeof alias!=='string' || alias.length<2 || alias.length>100 || (alias!=='Unidentified' && !transcript.toLowerCase().includes(alias.toLowerCase())))
        return finish(name,args,'denied','PATIENT_UNCLEAR',null,{next_action:'Use the patient name exactly as spoken, or get the patient_ref from get_workspace_context or search_patients, then retry prepare_case_brief.'});
      if(alias!=='Unidentified' && (await options.repository.searchPatientPage(options.principal,alias,null)).items.some(p=>p.displayName.toLowerCase()===alias.toLowerCase()))
        return finish(name,args,'denied','PATIENT_MATCH_EXISTS',null,{next_action:'This patient is already registered. Call get_workspace_context or search_patients with the name, then retry prepare_case_brief with patient_ref instead of new_patient_name. Ask only if several patients match.'});
    }
    const form=getFormFields(rules);
    const supported = new Map<string,ReviewedField>(pending?.fields.map(field=>[field.path,field]));
    const unsupported = new Set<string>(pending?.clarificationFields);
    const previouslyFilled=new Set<string>();
    for(const raw of args['fields']){
      const input=record(raw);
      const path=input?.['field_path'];
      if(!input || typeof path!=='string')return finish(name,args,'denied','INVALID_FIELD_VALUE',null);
      const field=form.find(f=>f.path===path);
      if(field && (path==='patient.patient_number' || (opening && path==='encounter.arrived_at')))continue;
      if(field && resolved && isFilled(getPath(resolved.item.case.details,path))){previouslyFilled.add(path);continue;}
      const grounded=field && reviewField(field,input,transcript,options.now());
      if(field?.entity==='visit' && input['assessment_context']!=='current'){
        supported.delete(path);
        unsupported.add(path);
        continue;
      }
      if(grounded){supported.set(path,grounded);unsupported.delete(path);}
      else unsupported.add(path);
    }
    if(kind==='assault' && !supported.has('assault.subtype') && !isFilled(getPath(resolved?.item.case.details,'assault.subtype'))){
      const subtype=statedAssaultSubtype(transcript);
      if(subtype)supported.set(subtype.path,subtype);
    }
    if(resolved && !supported.size){
      brief=undefined;
      return finish(name,args,'allowed',unsupported.size?'NO_SUPPORTED_CHANGES':'NO_NEW_FIELDS',resolved.caseId,{
        case_ref:ref,previously_filled:[...previouslyFilled],unsupported_fields:[...unsupported],
        remaining_gaps:safeGaps(resolved.item.case.details as CaseData,rules,'en'),
        next_action:'There is no new supported entry to approve. Do not ask for a readback. For an explicitly confirmed correction use confirm_case_field. Otherwise ask only about an unresolved requirement absent from the original brief.',
      });
    }
    const projected=structuredClone(resolved?.item.case.details??{
      patient:{patient_number:'assigned'},encounter:{arrived_at:opening?.['arrived_at']},
    }) as CaseData;
    for(const field of supported.values()){
      const parts=field.path.split('.');
      let target:Record<string,unknown>=projected;
      for(const part of parts.slice(0,-1)){
        if(!record(target[part]))target[part]={};
        target=target[part] as Record<string,unknown>;
      }
      target[parts.at(-1)!]=field.value;
    }
    for(const entry of supported.values()){
      const field=form.find(candidate=>candidate.path===entry.path);
      if(field && fieldProblem(field,projected)){
        supported.delete(entry.path);
        unsupported.add(entry.path);
        setPath(projected,entry.path,getPath(resolved?.item.case.details,entry.path)??null);
      }
    }
    const fingerprint=canonicalize([ref??null,opening,[...supported.values()].sort((a,b)=>a.path.localeCompare(b.path))]);
    const clarificationFields=[...unsupported].filter(needsSpokenNameClarification);
    if(clarificationFields.length){
      brief={ref:randomUUID(),cursor:history.length,fingerprint,fields:[...supported.values()],clarificationFields,
        ...(opening?{opening}:{caseRef:ref as string})};
      return finish(name,args,'allowed','NAME_CLARIFICATION_REQUIRED',resolved?.caseId??null,{
        supported_fields:[...supported.keys()],unsupported_fields:[...unsupported],clarification_fields:clarificationFields,
        next_action:'Ask only for the uncertain full name in clarification_fields. Do not repeat or read back the supported facts; they remain staged. After the answer, call prepare_case_brief with the same opening or case_ref and the clarified name field only.',
      });
    }
    if(!brief || fingerprint!==brief.fingerprint){
      brief={ref:randomUUID(),cursor:history.length,fingerprint,fields:[...supported.values()],
        ...(opening?{opening}:{caseRef:ref as string})};
    }
    const arrival=getPath(projected,'encounter.arrived_at');
    const plausibilityWarnings=[...supported.keys()].flatMap(path=>{
      const field=form.find(candidate=>candidate.path===path);
      const warning=field?fieldWarning(field,projected,typeof arrival==='string'?arrival:undefined,Date.parse(options.now())):'';
      return warning?[{field_path:path,plausibility_warning:warning}]:[];
    });
    return finish(name,args,'allowed','DRAFT_READY',resolved?.caseId??null,{
      ...(plausibilityWarnings.length?{plausibility_warnings:plausibilityWarnings}:{}),
      review_ref:brief.ref, supported_fields:[...supported.keys()], previously_filled:[...previouslyFilled],unsupported_fields:[...unsupported],
      outstanding_fields:safeGaps(projected,rules,'en').flatMap(g=>g.field_paths),
      next_action:'Call save_reviewed_brief now. Do not read back or ask for confirmation. After saving, ask only one unresolved field absent from the original evidence.',
    });
  }

  async function saveBrief(args:Record<string,unknown>,executeOptions:ExecuteOptions):Promise<ToolResult> {
    const name='save_reviewed_brief';
    const current=brief;
    if(!current || !exactKeys(args,['review_ref']) || current.ref!==args['review_ref'])return finish(name,args,'denied','STALE_REVIEW',null);
    if(current.result)return {...current.result,output:{...current.result.output,replayed:true}};
    if(!current.caseRef && current.opening){
      const created=await gateway.execute('create_case',{...current.opening,confirmed:true,idempotency_key:current.ref},executeOptions);
      if(!created.ok)return created;
      current.caseRef=String(created.output?.['case_ref']);
    }
    const resolved=await caseForRef(current.caseRef);
    if(!resolved)return finish(name,args,'denied','INVALID_REFERENCE',null);
    briefTarget=resolved.caseId;
    const rules=options.workflowRules.get(resolved.item.case.caseType)!;
    let item=resolved.item.case;
    const saved:string[]=[];
    const conflicts:string[]=[];
    // Conditional fields become eligible after their controlling field is stored.
    const conditional=new Set(getFormFields(rules).filter(f=>f.when).map(f=>f.path));
    const ordered=[...current.fields].sort((a,b)=>Number(conditional.has(a.path))-Number(conditional.has(b.path)));
    for(const field of ordered){
      if(executeOptions.signal?.aborted)return finish(name,args,'cancelled','CANCELLED',resolved.caseId);
      const existing=getPath(item.details,field.path);
      if(isFilled(existing)){
        if(canonicalize(existing)!==canonicalize(field.value))conflicts.push(field.path);
        continue;
      }
      if(!getFormFields(rules,item.details).some(f=>f.path===field.path))continue;
      try{
        const updated=await options.repository.confirmCaseFieldIdempotent(options.principal,item.id,{
          fieldPath:field.path,value:field.value,evidenceQuote:field.quote,previous:getPath(item.details,field.path)??null,
          occurredAt:options.now(),...(field.dateQuote?{dateEvidence:field.dateQuote}:{}),
          ...(executeOptions.signal?{signal:executeOptions.signal}:{}),
        },current.ref+':'+field.path);
        item=updated.case;saved.push(field.path);
      }catch(error){if(!(error instanceof IdempotencyConflictError))throw error;conflicts.push(field.path);}
    }
    item=(await options.repository.getCase(options.principal,item.id))!.case;
    const gaps=safeGaps(item.details as CaseData,rules,'en');
    const result=await finish(name,args,'allowed','BRIEF_SAVED',item.id,{
      case_ref:current.caseRef,case_type:item.caseType,status:item.status,committed:true,saved_fields:saved,
      changed_elsewhere:conflicts,remaining_gaps:gaps,
      ready_for_review:gaps.length===0,
      next_action:gaps.length?'The case is now open on screen with the saved details. Tell the practitioner briefly, then ask the next question there. Read the original brief before asking. Ask only for one unresolved fact absent from it. Do not reconfirm saved facts.':'Open the completed draft for review and stop asking questions. Wait for an explicit submit or finalise instruction.',
    },{...caseFacts(item.details as CaseData,rules),recordId:item.id});
    lastBriefSave.set(item.id,options.transcript().length);
    current.result=result;
    return result;
  }

  const gateway = {
    discardBrief(){brief=undefined;},
    patientIdFor(ref:string){return patients.get(ref);},
    async bindPatientProfile(id:string):Promise<Record<string,unknown>> {
      const profile = await options.repository.getPatient(options.principal,id).catch((error:unknown)=>{
        if(error instanceof Error && error.name==='AccessDeniedError')return null;
        throw error;
      });
      if (!profile) return {};
      let ref = [...patients].find(([,patientId])=>patientId===id)?.[0];
      if (!ref) {ref='patient-'+ ++patientSequence; patients.set(ref,id);}
      return {patient_ref:ref, case_count:profile.cases.length};
    },
    async bindFormCase(id:string) {
      const item=await options.repository.getCase(options.principal,id);
      if(!item)return {};
      if(brief && (!brief.caseRef || cases.get(brief.caseRef)!==id))brief=undefined;
      return {case_ref:caseRefFor(id), case_type:item.case.caseType, status:item.case.status};
    },
    async execute(name: string, rawArgs: unknown, executeOptions: ExecuteOptions = {}): Promise<ToolResult> {
      const args = record(rawArgs);
      if (executeOptions.signal?.aborted) return finish(name, rawArgs, 'cancelled', 'CANCELLED', null);
      if (args === null || injected(args) || !recordToolDeclarations.some((tool) => tool.name === name)) {
        return finish(name, rawArgs, 'denied', 'INVALID_TOOL_ARGUMENTS', null);
      }
      try {
        if(name==='prepare_case_brief')return await prepareBrief(args);
        if(name==='save_reviewed_brief')return await saveBrief(args,executeOptions);
        if (brief && (name==='search_patients' || name==='get_patient_summary' ||
          ((name==='get_case' || name==='get_case_gaps' || name==='confirm_case_field') && brief.caseRef && cases.get(brief.caseRef)!==cases.get(String(args['case_ref'])))))brief=undefined;
        if (name === 'register_patient') {
          if (!exactKeys(args, ['full_name','sex','age_years','date_of_birth'])) return finish(name, args, 'denied', 'INVALID_TOOL_ARGUMENTS', null);
          const transcript = options.transcript();
          const fullName = typeof args['full_name'] === 'string' ? args['full_name'].trim() : '';
          const sex = args['sex'];
          const age = args['age_years'];
          const dob = args['date_of_birth'];
          const stated = fullName.length >= 2 && fullName.length <= 200 && /^[\p{L} .'-]+$/u.test(fullName) ? originalQuote(transcript, fullName) : null;
          if (!stated) return finish(name, args, 'denied', 'PATIENT_UNCLEAR', null, { next_action: 'Use the full name exactly as the practitioner said it. If no full name was said, ask for it.' });
          if (sex !== 'female' && sex !== 'male' && sex !== 'intersex') return finish(name, args, 'denied', 'SEX_REQUIRED', null, { next_action: 'Ask only for the patient\'s sex.' });
          const validAge = typeof age === 'number' && Number.isInteger(age) && age >= 0 && age <= 130 && numbersIn(transcript).includes(age);
          const validDob = typeof dob === 'string' && /^\d{4}-\d\d-\d\d$/.test(dob) && Number.isFinite(Date.parse(dob)) && Date.parse(dob) <= Date.now();
          if (!validAge && !validDob) return finish(name, args, 'denied', 'AGE_REQUIRED', null, { next_action: 'Ask only for the age or date of birth, then retry with the number as said.' });
          const lastReply = transcript.trim().split('\n').at(-1) ?? '';
          if (!approvesBrief(lastReply)) return finish(name, args, 'denied', 'CONFIRM_IDENTITY', null, { next_action: 'Read back the full name, sex and age in one short sentence and ask the practitioner to confirm. Call register_patient again only after they say yes.' });
          const existing = (await options.repository.searchPatientPage(options.principal, stated, null)).items.filter(p => p.displayName.toLowerCase() === stated.toLowerCase());
          if (existing.length) {
            const ref = `patient-${++patientSequence}`;
            patients.set(ref, existing[0]!.id);
            return finish(name, args, 'denied', 'PATIENT_MATCH_EXISTS', null, { patient_ref: ref, next_action: 'A patient with this name is already registered. Ask whether it is the same person; if yes, use this patient_ref with open_new_case_form instead of registering again.' });
          }
          const created = await options.repository.createPatientIdempotent(options.principal, {
            displayName: stated, profileImageUrl: null, dateOfBirth: validDob ? dob as string : null,
            sex, ...(validAge ? { ageYears: age as number, ageIsEstimate: true } : {}),
            phone: null, address: null, identificationMarks: [], alerts: [], registration: {},
            background: { pastIllness: null, medications: null, allergies: null },
          }, randomUUID());
          const ref = `patient-${++patientSequence}`;
          patients.set(ref, created.patient.id);
          return finish(name, args, 'allowed', 'PATIENT_REGISTERED', null, {
            patient_ref: ref, patient_number: created.patient.patientNumber,
            next_action: 'Say in one line that the patient is registered, then ask whether to start a case and which type. Do not ask about the incident yet.',
          }, { patientId: created.patient.id });
        }
        if (name === 'search_patients') {
          if (!exactKeys(args, ['query']) || typeof args['query'] !== 'string') return finish(name, args, 'denied', 'INVALID_SEARCH', null);
          const query = args['query'].trim();
          if (query.length < 3 || query.length > 80 || /^(all(\s+(patients?|records?))?|everyone|patients?|records?)$/i.test(query)) {
            return finish(name, args, 'denied', 'SEARCH_TOO_BROAD', null);
          }
          const page = await options.repository.searchPatientPage(options.principal, query, null);
          const matches = page.items.map((patient) => {
            const patientRef = `patient-${++patientSequence}`;
            patients.set(patientRef, patient.id);
            return { patient_ref: patientRef, label: `Patient match ${patientSequence}` };
          });
          return finish(name, args, 'allowed', 'OK', null, { matches, more_results: page.nextCursor !== null });
        }
        if (name === 'get_patient_summary') {
          if (!exactKeys(args, ['patient_ref']) || typeof args['patient_ref'] !== 'string') return finish(name, args, 'denied', 'INVALID_REFERENCE', null);
          const patientId = patients.get(args['patient_ref']);
          if (!patientId) return finish(name, args, 'denied', 'INVALID_REFERENCE', null);
          const patient = await options.repository.getPatient(options.principal, patientId);
          if (!patient) return finish(name, args, 'denied', 'NOT_FOUND', null);
          const summaries = patient.cases.map((item) => {
            const caseRef = caseRefFor(item.id);
            return { case_ref: caseRef, case_type: item.caseType, status: item.status, created_at: item.createdAt };
          });
          return finish(name, args, 'allowed', 'OK', null, { patient_found: true, cases: summaries, activity_count: patient.timeline.length });
        }
        if (name === 'create_case') {
          const keys = ['patient_ref', 'new_patient_name', 'case_type', 'mlc_number', 'arrived_at', 'facility', 'date_quote', 'evidence_quote', 'confirmed', 'idempotency_key'];
          if (!exactKeys(args, keys) || args['confirmed'] !== true) return finish(name, args, 'denied', 'CONFIRMATION_REQUIRED', null);
          const patientRef = args['patient_ref'];
          const nameInput = args['new_patient_name'];
          const newName = typeof nameInput === 'string' ? nameInput.trim() : '';
          const caseType = args['case_type'];
          const now = options.now();
          const facility = args['facility'];
          const quote = args['evidence_quote'];
          if (!isWorkflow(caseType)) return finish(name, args, 'denied', 'CASE_TYPE_REQUIRED', null);
          const transcript = options.transcript().replace(/\s+/g, ' ');
          const evidence = resolveTimeEvidence(options.transcript(), quote, args['date_quote'], args['arrived_at'], now);
          if (!evidence) return finish(name, args, 'denied', clinicalInstant(args['arrived_at'], now) ? 'ARRIVAL_EVIDENCE_UNCLEAR' : 'ARRIVAL_UNCLEAR', null);
          const arrivedAt = evidence.instant;
          if (newName && (patientRef || newName.length > 100 || newName.length < 2 ||
            (newName !== 'Unidentified' && !transcript.toLowerCase().includes(newName.toLowerCase())))) return finish(name, args, 'denied', 'PATIENT_UNCLEAR', null);
          const key = args['idempotency_key'] ?? await sha256({ callId, patientRef: patientRef ?? '', newName, caseType, arrivedAt });
          if (typeof key !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) return finish(name, args, 'denied', 'INVALID_RETRY_KEY', null);
          const digest = createHash('sha256').update([options.principal.userId, key].join(':')).digest('hex');
          const patientId = newName ? [digest.slice(0,8), digest.slice(8,12), '4'+digest.slice(13,16), '8'+digest.slice(17,20), digest.slice(20,32)].join('-')
            : typeof patientRef === 'string' ? patients.get(patientRef) : undefined;
          if (!patientId) return finish(name, args, 'denied', 'PATIENT_UNCLEAR', null);
          const mlcNumber = args['mlc_number'] ?? (caseType === 'antenatal' ? 'ANC-' : 'MLC-') + digest.slice(0,16);
          if (typeof mlcNumber !== 'string' || mlcNumber.trim().length < 3 || mlcNumber.trim().length > 80) return finish(name, args, 'denied', 'INVALID_MLC_NUMBER', null);
          if (facility !== undefined && (typeof facility !== 'string' || facility.trim().length < 2 || facility.trim().length > 200)) return finish(name, args, 'denied', 'INVALID_FACILITY', null);
          if (newName && newName !== 'Unidentified') {
            const matches = await options.repository.searchPatientPage(options.principal, newName, null);
            if (matches.items.some(p => p.id !== patientId && p.displayName.toLowerCase() === newName.toLowerCase())) return finish(name, args, 'denied', 'PATIENT_MATCH_EXISTS', null);
          }
          const created = await options.repository.createCaseIdempotent(options.principal, patientId, {
            caseType,
            mlcNumber: mlcNumber.trim(),
            arrivedAt, arrivalEvidence: evidence.quote, ...(evidence.dateQuote ? { dateEvidence: evidence.dateQuote } : {}),
            ...(newName ? { newPatientName: newName } : {}),
            ...(typeof facility === 'string' ? { facility: facility.trim() } : {}),
            workflowVersion: '1.0.0',
          }, key, executeOptions.signal);
          const caseRef = caseRefFor(created.case.id);
          return finish(name, args, 'allowed', created.replayed ? 'REPLAYED' : 'CREATED', created.case.id, {
            case_ref: caseRef, case_type: created.case.caseType, status: created.case.status,
          }, { ...caseFacts(created.case.details as CaseData, options.workflowRules.get(created.case.caseType)), recordId: created.case.id });
        }
        if(name==='get_workflow_requirements'){
          const kind=args['case_type'];
          if(!isWorkflow(kind) || !exactKeys(args,['case_type','field_path']))return finish(name,args,'denied','INVALID_WORKFLOW',null);
          const rules=options.workflowRules.get(kind);
          if(!rules || (options.principal.role==='asha' && kind!=='antenatal'))return finish(name,args,'denied','WORKFLOW_UNAVAILABLE',null);
          const path=args['field_path'];
          const fields=getFormFields(rules).filter(field=>path===undefined || field.path===path);
          if(path!==undefined && !fields.length)return finish(name,args,'denied','UNKNOWN_FIELD',null);
          const requirements=rules.rules.filter(rule=>rule.severity==='block' && (path===undefined ||
            rule.require?.includes(String(path)) || rule.require_any?.includes(String(path)))).map(rule=>({
            rule_id:rule.id,label:rule.title,scope:rule.scope,fields:rule.require??[],any_of:rule.require_any??[],
            when:rule.when??null,assertion:rule.assert??null,question:rule.gap_question?.['en']??rule.message,
          }));
          return finish(name,args,'allowed','WORKFLOW_REQUIREMENTS',null,{
            case_type:kind, workflow_version:rules.version, workflow_status:rules.status??'unspecified',
            requirements, ...getWorkflowFieldGuidance(fields),
            ...(path===undefined?{}:{field:fields[0],rule_sources:rules.rules
              .filter(rule=>rule.require?.includes(String(path)) || rule.require_any?.includes(String(path)))
              .flatMap(rule=>rule.citations.map(ref=>({rule_id:rule.id,...rules.sources[ref.source],pinpoint:ref.pinpoint,verified:ref.verified}))) }),

          });
        }
        if (name === 'get_case' || name === 'get_case_gaps') {
          const allowed = name === 'get_case' ? ['case_ref'] : ['case_ref', 'language'];
          if (!exactKeys(args, allowed)) return finish(name, args, 'denied', 'INVALID_REFERENCE', null);
          const resolved = await caseForRef(args['case_ref']);
          if (!resolved) return finish(name, args, 'denied', 'INVALID_REFERENCE', null);
          if (name === 'get_case') {
            return finish(name, args, 'allowed', 'OK', resolved.caseId, {
              case_ref: args['case_ref'], case_type: resolved.item.case.caseType, status: resolved.item.case.status,
              workflow_version: resolved.item.case.workflowVersion, activity_count: resolved.item.timeline.length,
              recorded_fields:caseFacts(resolved.item.case.details as CaseData,options.workflowRules.get(resolved.item.case.caseType)).facts.map(f=>f.path),
            }, { ...caseFacts(resolved.item.case.details as CaseData, options.workflowRules.get(resolved.item.case.caseType)), recordId: resolved.caseId });
          }
          const language = args['language'];
          if (language !== 'en' && language !== 'hi-Latn') return finish(name, args, 'denied', 'INVALID_LANGUAGE', resolved.caseId);
          const rules = options.workflowRules.get(resolved.item.case.caseType);
          if (!rules) return finish(name, args, 'failed', 'RULES_UNAVAILABLE', resolved.caseId);
          const gaps = safeGaps(resolved.item.case.details as CaseData, rules, language);
          return finish(name, args, 'allowed', 'OK', resolved.caseId, { case_ref: args['case_ref'], complete: gaps.length === 0, state:gaps.length===0?'READY_FOR_REVIEW':'MISSING_FIELDS', gaps }, caseFacts(resolved.item.case.details as CaseData, rules));
        }
        if (name === 'confirm_case_field') {
          const keys = ['case_ref', 'field_path', 'value', 'evidence_quote', 'date_quote', 'assessment_context', 'confirmed', 'idempotency_key'];
          if (!exactKeys(args, keys)) return finish(name, args, 'denied', 'INVALID_FIELD_UPDATE', null);
          const resolved = await caseForRef(args['case_ref']);
          if (!resolved) return finish(name, args, 'denied', 'INVALID_REFERENCE', null);
          const rules = options.workflowRules.get(resolved.item.case.caseType);
          const fieldPath = args['field_path'];
          const quote = args['evidence_quote'];
          const key = args['idempotency_key'] ?? await sha256({ callId, caseId: resolved.caseId, fieldPath: fieldPath ?? null, value: args['value'] ?? null, quote: quote ?? null });
          const capability = rules && typeof fieldPath === 'string' && getEditableFieldCapabilities(rules,resolved.item.case.details).find(field=>field.path===fieldPath);
          const field = rules && typeof fieldPath === 'string' && getFormFields(rules,resolved.item.case.details).find(item=>item.editable && item.path===fieldPath);
          if (typeof fieldPath !== 'string' || !capability || !field) return finish(name, args, 'denied', 'UNKNOWN_FIELD', resolved.caseId);
          if(field.entity==='visit' && args['assessment_context']!=='current')return finish(name,args,'denied','CLARIFY_ASSESSMENT',resolved.caseId);
          if (typeof key !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) return finish(name, args, 'denied', 'INVALID_RETRY_KEY', resolved.caseId);
          if (args['value'] === undefined || JSON.stringify(args['value']).length > 20_000) return finish(name, args, 'denied', 'INVALID_FIELD_VALUE', resolved.caseId);
          if (executeOptions.signal?.aborted) return finish(name, args, 'cancelled', 'CANCELLED', resolved.caseId);
          const temporal = fieldPath.endsWith('_at');
          const evidence = temporal ? resolveTimeEvidence(options.transcript(), quote, args['date_quote'], args['value'], options.now()) : null;
          let source = temporal ? evidence?.quote : originalQuote(options.transcript(),quote);
          if(source && fieldPath==='maternal.next_contact')source=followupEvidence(options.transcript(),source);
          if (!source) return finish(name, args, 'denied', temporal ? 'TIME_UNCLEAR' : 'EVIDENCE_MISMATCH', resolved.caseId);
          const proposed=structuredClone(resolved.item.case.details) as Record<string,unknown>;
          setPath(proposed,fieldPath,evidence?.instant??args['value']);
          if(field.type==='number' && !numbersIn(source).includes(Number(args['value'])))return finish(name,args,'denied','EVIDENCE_MISMATCH',resolved.caseId);
          if (fieldProblem(field,proposed))return finish(name,args,'denied','INVALID_FIELD_VALUE',resolved.caseId);
          if (field.supplemental && !temporal && source!==args['value'] && !originalQuote(source,args['value'])) return finish(name,args,'denied','EVIDENCE_MISMATCH',resolved.caseId);
          const previous=getPath(resolved.item.case.details,fieldPath)??null;
          if(isFilled(previous) && canonicalize(previous)!==canonicalize(getPath(proposed,fieldPath))){
            return finish(name,args,'denied','FIELD_REVIEW_REQUIRED',resolved.caseId,{
              field_path:fieldPath,next_action:'Open the appropriate edit form for this case and visit. Use capture_draft_reading there, show both values and ask the practitioner which belongs to this assessment.',
            });
          }
          const updated = await options.repository.confirmCaseFieldIdempotent(options.principal, resolved.caseId, {
            fieldPath, value: fieldPath==='maternal.next_contact' ? source : evidence?.instant ?? args['value'], evidenceQuote: source, previous, occurredAt: options.now(),
            ...(evidence?.dateQuote ? { dateEvidence: evidence.dateQuote } : {}),
            ...(executeOptions.signal ? { signal: executeOptions.signal } : {}),
          }, key);
          if (!rules) return finish(name, args, 'failed', 'RULES_UNAVAILABLE', resolved.caseId);
          const gaps = safeGaps(updated.case.details as CaseData, rules, 'en');
          return finish(name, args, 'allowed', 'COMMITTED', resolved.caseId, {
            case_ref: args['case_ref'], committed: true, replayed: updated.replayed, ready_for_review:gaps.length===0, remaining_gaps: gaps,
            next_action:gaps.length?'Ask only the next unresolved field selected by the server.':'Open the completed draft for review and stop asking questions until the officer says submit or finalise.',
          }, { ...caseFacts(updated.case.details as CaseData, rules), recordId: resolved.caseId });
        }
        if (name === 'generate_fixed_report') {
          if (!exactKeys(args, ['case_ref', 'evidence_quote', 'confirmed']) || args['confirmed'] !== true) {
            return finish(name, args, 'denied', 'CONFIRMATION_REQUIRED', null);
          }
          const resolved = await caseForRef(args['case_ref']);
          if (!resolved) return finish(name, args, 'denied', 'INVALID_REFERENCE', null, { next_action: 'Call get_workspace_context to get the case_ref of the case on screen, then retry generate_fixed_report with it.' });
          const quote = args['evidence_quote'];
          // The practitioner's own request to finalise, matched word by word (capitals and punctuation may differ).
          if (typeof quote !== 'string' || quote.length < 2 || !originalQuote(options.transcript().slice(lastBriefSave.get(resolved.caseId)??0), quote)) {
            return finish(name, args, 'denied', 'VALIDATION_FAILED', resolved.caseId, { next_action: 'Retry with evidence_quote set to the exact words the practitioner used to ask for finalising, such as "report finalise karo". If they have not asked yet, ask whether to finalise.' });
          }
          const rules = options.workflowRules.get(resolved.item.case.caseType);
          if (!rules) return finish(name, args, 'failed', 'RULES_UNAVAILABLE', resolved.caseId);
          const gaps = safeGaps(resolved.item.case.details as CaseData, rules, 'en');
          if (gaps.length > 0) return finish(name, args, 'denied', 'INCOMPLETE_CASE', resolved.caseId, { gaps });
          const report = await options.repository.finaliseReport(options.principal, resolved.caseId, options.now(), executeOptions.signal);
          return finish(name, args, 'allowed', 'REPORT_READY', resolved.caseId, { report_html: report.html }, { reportCaseId: resolved.caseId });
        }
        return finish(name, args, 'denied', 'UNKNOWN_TOOL', null);
      } catch (error) {
        if (error instanceof Error && ['CASE_FINALISED','INCOMPLETE_CASE'].includes(error.message)) return finish(name, args, 'denied', error.message, null);
        if (error instanceof DuplicateRecordError) return finish(name, args, 'denied', 'DUPLICATE_RECORD', null);
        if (error instanceof IdempotencyConflictError) return finish(name, args, 'denied', 'RETRY_CONFLICT', null);
        if (executeOptions.signal?.aborted) return finish(name, args, 'cancelled', 'CANCELLED', null);
        return finish(name, args, 'failed', 'TOOL_FAILED', null);
      }
    },
  };
  return gateway;
}
