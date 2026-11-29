import en from '../../app/i18n/en.json' with { type: 'json' };

const sections: readonly [string, string, readonly string[]][] = [
  ['all', 'registration', [
    'patient.father_name',
    'patient.husband_name',
    'patient.mother_name',
    'patient.other_relative',
    'patient.date_of_birth',
    'patient.age_at_visit',
    'patient.sex_as_recorded',
    'patient.occupation',
    'patient.residential_address',
    'patient.district',
    'patient.state',
    'patient.contact_number',
  ]],
  ['mlc', 'registration', [
    'patient.identification_mark_one',
    'patient.identification_mark_two',
  ]],
  ['mlc', 'visit', [
    'encounter.facility_name',
    'encounter.place_of_exam',
    'encounter.opd_number',
    'encounter.inpatient_number',
    'encounter.admitted_at',
    'encounter.ward',
    'encounter.exam_completed_at',
    'encounter.brought_by',
    'encounter.brought_by_address',
    'encounter.companion_name',
    'encounter.companion_relation',
    'encounter.companion_address',
    'encounter.exam_attendant',
    'case.examining_doctor.name',
    'case.examining_doctor.designation',
  ]],
  ['mlc', 'history', [
    'case.history_source',
    'case.prior_care',
    'case.medical_history',
    'case.medications',
    'case.allergies',
  ]],
  ['mlc', 'findings', [
    'observations.general_condition',
    'observations.pulse',
    'observations.blood_pressure',
    'observations.respiration',
    'observations.temperature',
    'observations.investigations',
    'observations.care_given',
  ]],
  ['mlc', 'evidence', [
    'case.police_intimation.station',
    'case.police_intimation.district',
    'case.police_intimation.reference',
    'case.police_intimation.notified_at',
    'case.police_intimation.officer',
    'case.police_intimation.requisition',
    'evidence_items.inventory',
    'evidence_items.transfer',
  ]],
  ['mlc', 'followup', [
    'encounter.discharged_at',
    'encounter.referral_destination',
    'encounter.followup_plan',
  ]],
  ['assault', 'history', [
    'assault.incident_place',
    'assault.circumstances',
    'assault.symptoms',
  ]],
  ['assault', 'findings', [
    'assault.tenderness',
    'assault.investigation_opinion',
  ]],
  ['road_traffic', 'history', [
    'road_traffic.road_user',
    'road_traffic.vehicle_particulars',
    'road_traffic.transport',
  ]],
  ['road_traffic', 'visit', [
    'road_traffic.treatment_id',
  ]],
  ['poisoning', 'history', [
    'poisoning.reported_quantity',
    'poisoning.symptom_onset',
  ]],
  ['poisoning', 'evidence', [
    'poisoning.preserved_material',
    'poisoning.analysis_request',
  ]],
  ['burns', 'findings', [
    'burns.burn_type',
    'burns.extent_method',
    'burns.associated_injuries',
  ]],
  ['burns', 'history', [
    'burns.incident_place',
    'burns.first_aid',
  ]],
  ['sexual_violence', 'consent', [
    'sexual_violence.participation_preference',
    'sexual_violence.procedure_decisions',
    'sexual_violence.report_purpose',
    'sexual_violence.consent_record',
  ]],
  ['sexual_violence', 'evidence', [
    'sexual_violence.forwarding_record',
    'sexual_violence.clinical_reasoning',
    'sexual_violence.dna_material',
    'sexual_violence.mental_condition',
  ]],
  ['sexual_violence', 'followup', [
    'sexual_violence.support_person',
    'sexual_violence.followup_services',
  ]],
  ['antenatal', 'registration', [
    'maternal.rch_id',
    'maternal.subcentre',
    'maternal.village_ward',
    'maternal.asha',
    'maternal.anm',
  ]],
  ['antenatal', 'history', [
    'maternal.previous_live_births',
    'maternal.previous_outcomes',
    'maternal.last_delivery_place',
  ]],
  ['antenatal', 'findings', [
    'maternal.gestation',
    'maternal.weight',
    'maternal.height',
    'maternal.blood_pressure',
    'maternal.haemoglobin',
    'maternal.blood_group',
    'maternal.urine_test',
    'maternal.fetal_observations',
    'maternal.risk_status',
  ]],
  ['antenatal', 'followup', [
    'maternal.delivery_institution',
    'maternal.birth_preparedness',
  ]],
];

// Identity details carry forward. Age at a visit and examination marks remain encounter observations.
export function registrationKey(path: string): string | undefined {
  const identity = sections.find(([scope,group])=>scope==='all' && group==='registration');
  return path !== 'patient.age_at_visit' && identity?.[2].includes(path) ? path.slice('patient.'.length) : undefined;
}

export function hospitalFields(workflow: string) {
  const labels: Readonly<Record<string, string>> = en;
  return sections.filter(([scope]) => scope === 'all' || scope === workflow || (scope === 'mlc' && workflow !== 'antenatal'))
    .flatMap(([, group, paths]) => paths.map(path => ({ path, group, label: labels['field_' + path]! })));
}
