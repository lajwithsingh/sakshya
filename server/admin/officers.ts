import type { Pool, PoolClient } from 'pg';

import type { RecordPrincipal } from '../records/types.ts';

export class AccessDeniedError extends Error {}
export class DuplicateOfficerError extends Error {}
export class OfficerNotFoundError extends Error {}

export interface OfficerInput {
  readonly googleSubject: string;
  readonly email: string | null;
  readonly displayName: string;
  readonly registrationNumber: string;
  readonly designation: string;
  readonly council?: string | null;
  readonly qualification?: string | null;
}

export interface MedicalOfficer extends Omit<OfficerInput, 'googleSubject'> {
  readonly id: string;
  readonly profileImageUrl: string | null;
  readonly active: boolean;
}

export interface SignInProfile {
  readonly id: string;
  readonly displayName: string;
  readonly profileImageUrl: string | null;
  readonly active: boolean;
}

export interface OfficerDirectory {
  listOfficers(principal: RecordPrincipal): Promise<readonly MedicalOfficer[]>;
  createOfficer(principal: RecordPrincipal, input: OfficerInput): Promise<MedicalOfficer>;
  updateOfficer(principal: RecordPrincipal, id: string, input: Partial<Omit<OfficerInput, 'googleSubject'>>): Promise<MedicalOfficer>;
  setOfficerActive(principal: RecordPrincipal, id: string, active: boolean): Promise<MedicalOfficer>;
  removeOfficer(principal: RecordPrincipal, id: string): Promise<void>;
  isOfficerActive(id: string): Promise<boolean>;
  listSignInProfiles(): Promise<readonly SignInProfile[]>;
}

function readable(principal: RecordPrincipal): void {
  if (!principal.active) throw new AccessDeniedError();
}

export function canManageStaff(principal: RecordPrincipal): boolean {
  return principal.active && principal.role === 'doctor';
}

function staffWritable(principal: RecordPrincipal): void {
  if (!canManageStaff(principal)) throw new AccessDeniedError();
}

export function createMemoryOfficerDirectory(seed: readonly MedicalOfficer[] = []): OfficerDirectory {
  const officers = new Map<string, MedicalOfficer>(seed.map(item => [item.id, { ...item }]));
  const own = (id: string) => {
    const officer = officers.get(id);
    if (!officer) throw new OfficerNotFoundError();
    return officer;
  };
  return {
    async listOfficers(principal) {
      readable(principal);
      return [...officers.values()].map(item => ({ ...item }));
    },
    async createOfficer(principal, input) {
      staffWritable(principal);
      if ([...officers.values()].some(item => item.registrationNumber === input.registrationNumber)) throw new DuplicateOfficerError();
      const value: MedicalOfficer = {
        id: crypto.randomUUID(),
        email: input.email,
        displayName: input.displayName,
        profileImageUrl: null,
        registrationNumber: input.registrationNumber,
        designation: input.designation,
        council: input.council ?? null,
        qualification: input.qualification ?? null,
        active: true,
      };
      officers.set(value.id, value);
      return { ...value };
    },
    async updateOfficer(principal, id, input) {
      staffWritable(principal);
      const prior = own(id);
      if (input.registrationNumber && [...officers.values()].some(item => item.id !== id && item.registrationNumber === input.registrationNumber)) {
        throw new DuplicateOfficerError();
      }
      const value = { ...prior, ...input };
      officers.set(id, value);
      return { ...value };
    },
    async setOfficerActive(principal, id, active) {
      staffWritable(principal);
      const value = { ...own(id), active };
      officers.set(id, value);
      return { ...value };
    },
    async isOfficerActive(id) { return own(id).active; },
    async listSignInProfiles() {
      return [...officers.values()].map(item => ({
        id: item.id,
        displayName: item.displayName,
        profileImageUrl: item.profileImageUrl,
        active: item.active,
      }));
    },
    async removeOfficer(principal, id) {
      staffWritable(principal);
      own(id);
      officers.delete(id);
    },
  };
}

async function transaction<T>(pool: Pool, principal: RecordPrincipal, run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.user_id',$1,true)", [principal.userId]);
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

function officerFrom(row: Record<string, unknown>): MedicalOfficer {
  return {
    id: row['id'] as string,
    email: row['email'] as string | null,
    displayName: row['display_name'] as string,
    profileImageUrl: row['profile_image_url'] as string | null,
    registrationNumber: row['registration_number'] as string,
    council: row['council'] as string | null,
    qualification: row['qualification'] as string | null,
    designation: row['designation'] as string,
    active: row['active'] as boolean,
  };
}

export type StaffKind = 'medical-officer' | 'asha' | 'admin';

export function createPostgresOfficerDirectory(pool: Pool, kind: StaffKind = 'medical-officer'): OfficerDirectory {
  const staffRole = kind === 'asha' ? 'asha' : kind === 'admin' ? 'admin' : 'medical_officer';
  const officer = staffRole === 'medical_officer';
  const columns = `SELECT u.id,u.email,u.display_name,u.profile_image_url,s.id AS staff_id,
    COALESCE(d.registration_number,'') AS registration_number,d.council,d.qualification,s.designation,s.active
    FROM staff s JOIN users u ON u.id=s.user_id LEFT JOIN medical_officer_details d ON d.staff_id=s.id
    WHERE s.role=$1 AND s.removed_at IS NULL`;
  const selectOfficer = async (client: PoolClient, id: string) => {
    const result = await client.query(columns + ' AND s.user_id=$2 FOR UPDATE OF s', [staffRole, id]);
    if (!result.rows[0]) throw new OfficerNotFoundError();
    return { ...officerFrom(result.rows[0]), staffId: result.rows[0].staff_id as string };
  };
  const plain = ({ staffId: _staffId, ...rest }: MedicalOfficer & { staffId: string }): MedicalOfficer => rest;
  const duplicate = (error: unknown) => {
    if ((error as { code?: unknown })?.code === '23505') throw new DuplicateOfficerError();
    throw error;
  };
  return {
    async listOfficers(principal) {
      readable(principal);
      const result = await transaction(pool, principal, client => client.query(columns + ' ORDER BY u.display_name,u.id', [staffRole]));
      return result.rows.map(officerFrom);
    },
    async createOfficer(principal, input) {
      staffWritable(principal);
      try {
        return plain(await transaction(pool, principal, async client => {
          const id = crypto.randomUUID();
          const staffId = crypto.randomUUID();
          await client.query('INSERT INTO users(id,google_subject,email,display_name) VALUES($1,$2,$3,$4)',
            [id, input.googleSubject, input.email, input.displayName]);
          await client.query('INSERT INTO staff(id,user_id,role,designation) VALUES($1,$2,$3,$4)',
            [staffId, id, staffRole, input.designation]);
          if (officer) await client.query(`INSERT INTO medical_officer_details(staff_id,registration_number,council,qualification)
            VALUES($1,$2,$3,$4)`, [staffId, input.registrationNumber, input.council ?? null, input.qualification ?? null]);
          return selectOfficer(client, id);
        }));
      } catch (error) {
        return duplicate(error);
      }
    },
    async updateOfficer(principal, id, input) {
      staffWritable(principal);
      try {
        return plain(await transaction(pool, principal, async client => {
          const prior = await selectOfficer(client, id);
          await client.query('UPDATE users SET email=$2,display_name=$3,updated_at=now() WHERE id=$1',
            [id, input.email ?? prior.email, input.displayName ?? prior.displayName]);
          await client.query('UPDATE staff SET designation=$2,updated_at=now() WHERE id=$1',
            [prior.staffId, input.designation ?? prior.designation]);
          if (officer) await client.query(`UPDATE medical_officer_details SET registration_number=$2,council=$3,
            qualification=$4,updated_at=now() WHERE staff_id=$1`,
            [prior.staffId, input.registrationNumber ?? prior.registrationNumber,
              input.council === undefined ? prior.council ?? null : input.council,
              input.qualification === undefined ? prior.qualification ?? null : input.qualification]);
          return selectOfficer(client, id);
        }));
      } catch (error) {
        return duplicate(error);
      }
    },
    async setOfficerActive(principal, id, active) {
      staffWritable(principal);
      return plain(await transaction(pool, principal, async client => {
        const prior = await selectOfficer(client, id);
        await client.query('UPDATE staff SET active=$2,updated_at=now() WHERE id=$1', [prior.staffId, active]);
        return selectOfficer(client, id);
      }));
    },
    async isOfficerActive(id) {
      const result = await pool.query('SELECT 1 FROM app_staff_sign_in() WHERE user_id=$1 AND staff_role=$2 AND active', [id, staffRole]);
      return result.rowCount === 1;
    },
    async listSignInProfiles() {
      const result = await pool.query(`SELECT user_id,display_name,profile_image_url,active FROM app_staff_sign_in()
        WHERE staff_role=$1 ORDER BY display_name,user_id`, [staffRole]);
      return result.rows.map(row => ({
        id: row.user_id as string,
        displayName: row.display_name as string,
        profileImageUrl: row.profile_image_url as string | null,
        active: row.active as boolean,
      }));
    },
    async removeOfficer(principal, id) {
      staffWritable(principal);
      await transaction(pool, principal, async client => {
        const prior = await selectOfficer(client, id);
        await client.query('UPDATE staff SET active=false,removed_at=now(),updated_at=now() WHERE id=$1', [prior.staffId]);
      });
    },
  };
}
