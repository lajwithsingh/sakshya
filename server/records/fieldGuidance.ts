import type { FormField } from './formFields.ts';

const sources = {
  burns: {
    title: 'DGHS Standard Treatment Guidelines for Management of Burns (2025)',
    url: 'https://www.mohfw.gov.in/sites/default/files/STG%20burn-1.pdf',
    passage: 'Chapter 4, secondary survey, pp. 23–26',
  },
  hospital: {
    title: 'DGHS Hospital Manual (April 2025)',
    url: 'https://vmmc-sjh.mohfw.gov.in/hospital-manual-april-2025-dghs-mohfw-01042025',
    passage: 'Medicolegal considerations, sections 2.02 and 2.05',
  },
  section184: {
    title: 'Bharatiya Nagarik Suraksha Sanhita, 2023',
    url: 'https://www.indiacode.nic.in/bitstream/123456789/20340/1/bnss%2C_2023.pdf',
    passage: 'Section 184(1)–(5), examination in the circumstances specified in subsection (1)',
  },
  poisons: {
    title: 'WHO IPCS INTOX Poisons Centre Training Manual',
    url: 'https://iris.who.int/bitstream/handle/10665/329503/WHO-FWC-PHE-EPE-13.02-eng.pdf?sequence=1',
    passage: 'Handling a poisons call: taking the history, route and time of exposure',
  },
  traffic: {
    title: 'Ministry of Road Transport and Highways, Accident Information Report',
    url: 'https://morth.nic.in/sites/default/files/Road_User_Taxes_in_IndiaIssues_in_Tax_Policy_and_Governance.pdf',
    passage: 'Reproduced Form 54, date, time and place of the accident',
  },
  maternal: {
    title: 'National Health Mission, Mother and Child Protection Card',
    url: 'https://nhm.gov.in/New-Update-2022-24/CH-Programmes/HBNC-%26-HBYC-Resource-%20Material/Revised-India-MCP-Card-English-%2828-05-2018%29.pdf',
    passage: 'Pregnancy record, LMP and expected date of delivery entries',
  },
};

// References establish the field meaning. The capture instruction governs transcription.
const guidance: Readonly<Record<string, { source: keyof typeof sources; meaning: string; capture: string }>> = {
  'road_traffic.accident_at': {
    source:'traffic', meaning:'The time the collision occurred.', capture:'Use the attributed time of the collision. Keep ambulance pickup, arrival and examination times separate.',
  },
  'road_traffic.place': {
    source:'traffic', meaning:'The location of the collision.', capture:'Record the reported scene and its source. Do not substitute the receiving hospital.',
  },
  'poisoning.route': {
    source:'poisons', meaning:'How the person was exposed to the substance.', capture:'Record the route the speaker described. The product name alone cannot establish ingestion, inhalation or skin contact.',
  },
  'poisoning.exposure_at': {
    source:'poisons', meaning:'Time of the reported exposure.', capture:'Distinguish exposure time from symptom onset and time of presentation. Ask which event an ambiguous time describes.',
  },
  'burns.tbsa_percent': {
    source: 'burns', meaning: 'Estimated percentage of the total body surface area burned.',
    capture: 'Use the examining clinician’s explicit estimate for this assessment. If two estimates differ, ask whether one corrects the other or belongs to another assessment. Never estimate from a body region yourself.',
  },
  'burns.extent_method': {
    source: 'burns', meaning: 'Method used to assess the extent of the burn.',
    capture: 'Record the method the clinician actually used. Patient age or a dictated percentage alone cannot establish which method was used.',
  },
  'burns.depth_and_distribution': {
    source: 'burns', meaning: 'Assessed burn depth and affected anatomical sites.',
    capture: 'Keep stated depth and site distinct from extent. Ask for an omitted assessment without inferring it from appearance or percentage.',
  },
  'assault.weapon_alleged': {
    source: 'hospital', meaning: 'Weapon described in the history of the assault.',
    capture: 'Preserve who reported it and any uncertainty. A wound description alone does not identify the weapon.',
  },
  'encounter.admitted_at': {
    source: 'hospital', meaning: 'Date and time of admission.',
    capture: 'Ask which event a time describes if ambiguous. Arrival, injury, examination and admission can occur at different times.',
  },
  'case.police_intimation.notified_at': {
    source: 'hospital', meaning: 'Date and time when police were informed.',
    capture: 'Use the stated time of notification. An intention to notify or the presence of police does not establish that time.',
  },
  'consent.medico_legal_exam': {
    source: 'section184', meaning: 'The consent decision for the examination. Section 184(4) addresses documentation of consent for an examination under that section.',
    capture: 'Preserve the specific decision, scope and person giving it as stated. Ask if unclear. Treatment or evidence collection has its own consent field. Cite section 184 only where applicable.',
  },
  'sexual_violence.clinical_reasoning': {
    source: 'section184', meaning: 'For a section 184 report, the examining practitioner’s reasons for each conclusion.',
    capture: 'Use the practitioner’s stated reasoning. Ask for the basis if only a conclusion was supplied.',
  },
  'maternal.lmp': {
    source: 'maternal', meaning: 'Date of the last menstrual period.',
    capture: 'Preserve whether the date was recalled or read from a record. If the speaker only gives a due date, leave LMP unanswered.',
  },
  'maternal.edd': {
    source: 'maternal', meaning: 'Expected date of delivery for this pregnancy.',
    capture: 'Use the due date explicitly reported or read from the pregnancy record. Do not silently create a documented due date from another date.',
  },
};

export function guidanceForField(path:string) {
  const entry=guidance[path];
  return entry ? {meaning:entry.meaning,capture:entry.capture,reference:sources[entry.source]} : undefined;
}

export function getWorkflowFieldGuidance(fields: readonly FormField[]) {
  const references: Partial<typeof sources> = {};
  const descriptions = fields.flatMap(field => {
    const entry = guidance[field.path];
    if (!entry) return [];
    Object.assign(references, { [entry.source]: sources[entry.source] });
    return [{ field: field.path, ...entry }];
  });
  return { descriptions, references };
}
