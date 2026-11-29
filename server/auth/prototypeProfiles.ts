import type { Pool } from 'pg';

import { AuthenticationError, AuthorizationError, type RequestAuthenticator } from './access.ts';
import type { HospitalRole, RecordPrincipal } from '../records/types.ts';

export type PrototypeRole = 'admin' | 'medical-officer' | 'asha';
export interface PrototypeProfile {
  readonly account:string;
  readonly role:PrototypeRole;
  readonly name:string;
  readonly profileImageUrl:string|null;
}
export interface PrototypeProfileDirectory {
  readonly authenticate:RequestAuthenticator;
  listProfiles():Promise<PrototypeProfile[]>;
  selectProfile(role:PrototypeRole,account:string):Promise<PrototypeProfile & {session:string;active:true}>;
}

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const toPersona=(role:string):PrototypeRole|null=>role==='medical_officer'?'medical-officer':role==='admin'?'admin':role==='asha'?'asha':null;
const toPrincipalRole=(role:string):HospitalRole|null=>role==='medical_officer'?'doctor':role==='admin'?'administrator':role==='asha'?'asha':null;

export function createPostgresPrototypeProfiles(pool:Pool):PrototypeProfileDirectory {
  async function principal(account:string):Promise<RecordPrincipal|null>{
    if(!UUID.test(account))return null;
    const row=(await pool.query(`SELECT user_id AS id,display_name,profile_image_url,staff_role AS role
      FROM app_staff_sign_in() WHERE user_id=$1 AND active`,[account])).rows[0];
    const role=row?toPrincipalRole(String(row.role)):null;
    return row&&role?{userId:row.id as string,role,active:true,displayName:row.display_name as string,
      profileImageUrl:row.profile_image_url as string|null}:null;
  }
  const authenticate:RequestAuthenticator=async authorization=>{
    if(!authorization?.startsWith('Bearer profile.'))throw new AuthenticationError();
    const actor=await principal(authorization.slice('Bearer profile.'.length));
    if(!actor)throw new AuthorizationError();
    return actor;
  };
  return {
    authenticate,
    async listProfiles(){
      const result=await pool.query(`SELECT user_id AS id,display_name,profile_image_url,staff_role AS role
        FROM app_staff_sign_in() WHERE active
        ORDER BY CASE staff_role WHEN 'medical_officer' THEN 1 WHEN 'admin' THEN 2 ELSE 3 END,display_name`);
      return result.rows.flatMap(row=>{
        const role=toPersona(String(row.role));
        return role?[{account:row.id as string,role,name:row.display_name as string,profileImageUrl:row.profile_image_url as string|null}]:[];
      });
    },
    async selectProfile(role,account){
      const actor=await principal(account);
      const actual=actor?.role==='doctor'?'medical-officer':actor?.role==='administrator'?'admin':actor?.role;
      if(!actor||actual!==role)throw new AuthorizationError();
      return {account:actor.userId,role,name:actor.displayName,profileImageUrl:actor.profileImageUrl,
        session:'profile.'+actor.userId,active:true};
    },
  };
}
