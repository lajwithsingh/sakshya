import { workspaceFetch as fetch } from './workspace.ts';
import type { RegisterRow } from '../../../server/records/types.ts';

export type PatientLookupState = 'idle' | 'directory' | 'loading' | 'empty' | 'one-match' | 'ambiguous' | 'denied' | 'error' | 'success';

export function patientLookupState(query: string, count: number, loading: boolean, error: string, success = false): PatientLookupState {
  if (success) return 'success';
  if (error === 'FORBIDDEN') return 'denied';
  if (error) return 'error';
  if (loading) return 'loading';
  if (query.trim().length < 3) return query.trim().length === 0 && count > 0 ? 'directory' : 'idle';
  if (count === 0) return 'empty';
  return count === 1 ? 'one-match' : 'ambiguous';
}

export function buildHospitalDashboard(rows: RegisterRow[], copy: Readonly<Record<string,string>>) {
  type Patient = {patientRef:string; displayName:string; kind:RegisterRow['caseType']; caseType:string; lastActivity:string; assignedOfficer:string; status:string};
  type Officer = {officerRef:string; displayName:string; designation:string; activeCases:number};
  const patients = new Map<string,Patient>();
  const officers = new Map<string,Officer>();
  const formatter = new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
  const caseHistory = rows.map(row=>{
    const status = row.status==='in_review'?'review':row.status==='finalised'?'ready':row.status;
    const caseType = copy['library_'+row.caseType] ?? row.caseType;
    const date = formatter.format(new Date(row.createdAt));
    if (!patients.has(row.patientId)) patients.set(row.patientId,{
      patientRef:row.patientNumber,displayName:row.patientName,kind:row.caseType,caseType,lastActivity:date,assignedOfficer:row.officer,status,
    });
    if (row.officer) {
      const officer = officers.get(row.officerId) ?? {
        officerRef:row.officerId, displayName:row.officer, designation:row.designation, activeCases:0,
      };
      if (row.status==='draft' || row.status==='in_review') officer.activeCases++;
      officers.set(row.officerId,officer);
    }
    return {id:row.id, patientId:row.patientId, officerId:row.officerId, officer:row.officer, kind:row.caseType, caseRef:row.mlcNumber, patientRef:row.patientNumber, patientName:row.patientName, caseType, updatedAt:date,createdAt:row.createdAt,status};
  });
  return {patients:[...patients.values()],medicalOfficers:[...officers.values()],caseHistory};
}

export async function loadRegister(signal: AbortSignal, officerId?:string|null):Promise<RegisterRow[]> {
  const rows = new Map<string, RegisterRow>();
  const params = new URLSearchParams();
  if(officerId)params.set('officer',officerId);
  do {
    const response=await fetch('/api/v1/forms?'+params,{signal,cache:'no-store'});
    if(!response.ok)throw new Error('Register unavailable');
    const page=await response.json() as {data:RegisterRow[];next:{afterId:string;afterTime:string}|null};
    for (const row of page.data) rows.set(row.id,row);
    if (!page.next) break;
    params.set('afterId',page.next.afterId);params.set('afterTime',page.next.afterTime);
  } while(true);
  return [...rows.values()];
}
