// These schema fields identify people, places and external records. Their spelling is data.
const literalPaths = new Set([
  'patient.father_name','patient.mother_name','patient.husband_name','patient.residential_address',
  'patient.district','patient.state','patient.contact_number','encounter.opd_number','encounter.inpatient_number',
  'encounter.ward','encounter.companion_name','encounter.brought_by_address','encounter.companion_address',
  'encounter.referral_destination','case.police_intimation.station','case.police_intimation.district',
  'case.police_intimation.reference','case.police_intimation.officer','assault.incident_place',
  'burns.incident_place','road_traffic.place','maternal.village_ward','maternal.last_delivery_place',
]);
export function isLiteralRecordField(path:string){return literalPaths.has(path);}

export function literalWords(text:string){
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim();
}

export function statedLiteral(value:string,quote:string){
  const candidate=literalWords(value),source=literalWords(quote);
  return !!candidate && (' '+source+' ').includes(' '+candidate+' ');
}
