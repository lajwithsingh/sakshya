// Where each case field path is stored (F38, ADR-040). The app, rules engine and Antara keep working on one
// case tree of named field paths; the Postgres store uses this map to put each path in the right table.
import { hospitalFields, registrationKey } from '../../src/engine/hospitalFields.ts';

/** Form section for a field path when the hospital field list does not name one. */
export function groupFor(path:string):string {
  if (path.startsWith('patient.') || path === 'encounter.arrived_at') return 'registration';
  if (path.startsWith('encounter.') || path.startsWith('case.examining') || path.startsWith('maternal.worker') || path === 'maternal.facility' || path === 'maternal.visit_kind') return 'visit';
  if (/^maternal\.(pregnancy_ref|gravidity|lmp|edd)$/.test(path) || path === 'case.alleged_history') return 'history';
  if (/^maternal\.(dose_status|doses|supplements)$/.test(path)) return 'doses';
  if (path.startsWith('consent.')) return 'consent';
  if (path.startsWith('evidence_items.')) return 'evidence';
  if (/disposition|police_intimation|treatment|referral|next_contact|care_and_referrals/.test(path)) return 'followup';
  return 'findings';
}

export type Placement =
  | { readonly kind: 'patient_number' }                           // patient.patient_number: read-only
  | { readonly kind: 'patient'; readonly key: string }            // patient_identity.registration
  | { readonly kind: 'background'; readonly column: 'past_illness' | 'medications' | 'allergies' }
  | { readonly kind: 'arrived_at' }                               // visits.arrived_at
  | { readonly kind: 'arrival' }                                  // visits.arrival (by path)
  | { readonly kind: 'incident'; readonly column: 'alleged_history' | 'history_source' | 'prior_care' }
  | { readonly kind: 'incident_extra' }                           // case_incidents.extra (by path)
  | { readonly kind: 'police'; readonly column: 'station' | 'district' | 'reference' | 'officer' | 'notified_at' | 'requisition' }
  | { readonly kind: 'consent_evidence' }                         // case_sections('consent_evidence')
  | { readonly kind: 'observations' }                             // visit_observations (by path)
  | { readonly kind: 'actions' }                                  // visit_actions (by path)
  | { readonly kind: 'wounds' }                                   // injuries + injury_findings
  | { readonly kind: 'doses' }                                    // visit_doses
  | { readonly kind: 'evidence'; readonly collection: 'inventory' | 'transfer' }; // evidence + custody

/** Visit-scoped placements belong to one visit; everything else belongs to the case or the patient. */
export const visitScoped: ReadonlySet<Placement['kind']> = new Set(['arrived_at', 'arrival', 'observations', 'actions', 'wounds', 'doses', 'evidence']);

const background = { 'case.medical_history': 'past_illness', 'case.medications': 'medications', 'case.allergies': 'allergies' } as const;
const incident = { 'case.alleged_history': 'alleged_history', 'case.history_source': 'history_source', 'case.prior_care': 'prior_care' } as const;
const police = ['station', 'district', 'reference', 'officer', 'notified_at', 'requisition'] as const;
const workflows = ['assault', 'road_traffic', 'poisoning', 'burns', 'sexual_violence', 'antenatal'] as const;
const listedGroup = new Map<string, string>(workflows.flatMap(w => hospitalFields(w).map(f => [f.path, f.group] as const)));

export function placementFor(path: string): Placement {
  if (path === 'patient.patient_number') return { kind: 'patient_number' };
  const identity = registrationKey(path);
  if (identity) return { kind: 'patient', key: identity };
  if (path in background) return { kind: 'background', column: background[path as keyof typeof background] };
  if (path === 'encounter.arrived_at') return { kind: 'arrived_at' };
  if (path in incident) return { kind: 'incident', column: incident[path as keyof typeof incident] };
  if (path.startsWith('case.police_intimation.')) {
    const column = path.slice('case.police_intimation.'.length);
    if ((police as readonly string[]).includes(column)) return { kind: 'police', column: column as typeof police[number] };
    return { kind: 'consent_evidence' };
  }
  if (path === 'wounds') return { kind: 'wounds' };
  if (path === 'maternal.doses') return { kind: 'doses' };
  if (path === 'evidence_items.inventory') return { kind: 'evidence', collection: 'inventory' };
  if (path === 'evidence_items.transfer') return { kind: 'evidence', collection: 'transfer' };
  if (path === 'alleged_history' || path.startsWith('alleged_history.')) return { kind: 'incident_extra' };
  if (path === 'patient.age_at_visit') return { kind: 'arrival' };
  switch (listedGroup.get(path) ?? groupFor(path)) {
    case 'registration': return { kind: 'incident_extra' };   // pregnancy-level registers (RCH ID, sub-centre…)
    case 'visit': return { kind: 'arrival' };
    case 'history': return { kind: 'incident_extra' };
    case 'consent': case 'evidence': return { kind: 'consent_evidence' };
    case 'followup': return { kind: 'actions' };
    default: return { kind: 'observations' };                 // findings and doses status
  }
}

/** Sets `value` at a dotted path inside `tree`, creating objects on the way. */
export function setPath(tree: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.');
  let target = tree;
  for (const part of parts.slice(0, -1)) {
    const next = target[part];
    if (next === null || typeof next !== 'object' || Array.isArray(next)) target[part] = {};
    target = target[part] as Record<string, unknown>;
  }
  target[parts.at(-1)!] = value;
}

/** Leaf paths of a case tree, treating arrays (wounds, doses) as single values. */
export function flattenDetails(tree: Readonly<Record<string, unknown>>, prefix = ''): [string, unknown][] {
  const out: [string, unknown][] = [];
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? prefix + '.' + key : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value) && placementFor(path).kind !== 'incident_extra') out.push(...flattenDetails(value as Record<string, unknown>, path));
    else out.push([path, value]);
  }
  return out;
}

/** The record a placement belongs to, shown beside each form field. */
export function entityFor(place: Placement): 'patient' | 'case' | 'visit' {
  if (place.kind === 'patient' || place.kind === 'background' || place.kind === 'patient_number') return 'patient';
  return visitScoped.has(place.kind) ? 'visit' : 'case';
}

export const caseKindToDb = (caseType: string) => caseType === 'antenatal' ? 'pregnancy' : caseType;
export const caseKindFromDb = (kind: string) => kind === 'pregnancy' ? 'antenatal' : kind;
export const statusFromDb = (status: string) =>
  status === 'final' ? 'finalised' : status === 'closed' ? 'closed' : status === 'open' ? 'draft' : 'in_review';
export const statusToDb = (status: string) =>
  status === 'finalised' ? 'final' : status === 'closed' ? 'closed' : status === 'draft' ? 'open' : 'in_review';
