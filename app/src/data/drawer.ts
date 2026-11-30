/** Right-side drawer state lives in the hash so Antara, links and Back all open and close it the same way (F34). */
export const drawerKeys = ['panel', 'case', 'patient', 'kind', 'staff', 'fresh', 'return'] as const;

export function drawerHash(hash: string, next: Record<string, string> | null, fallback = '#assistant'): string {
  const [page = fallback, query = ''] = (hash || fallback).split('?');
  const params = new URLSearchParams(query);
  for (const key of drawerKeys) params.delete(key);
  if (next) for (const [key, value] of Object.entries(next)) params.set(key, value);
  const rest = params.toString();
  return (page || fallback) + (rest ? '?' + rest : '');
}

/** The case Antara just opened or created, or null when the drawer already shows it. */
export function caseDrawerTarget(hash: string, recordId: string, fallback = '#assistant'): string | null {
  const current = new URLSearchParams(hash.split('?')[1] ?? '');
  if (current.get('panel') === 'case' && current.get('case') === recordId) return null;
  return drawerHash(hash || fallback, { panel: 'case', case: recordId }, fallback);
}

export type StaffKind = 'officers' | 'admins' | 'asha-workers';

/** POST body for a new staff profile; only medical officers carry a real registration number. */
export function newStaffBody(kind: StaffKind, designation: string,
  fields: { displayName: string; email: string; registrationNumber?: string; council?: string; qualification?: string }) {
  return {
    displayName: fields.displayName.trim(), email: fields.email.trim(), designation,
    registrationNumber: kind === 'officers' ? (fields.registrationNumber ?? '').trim() : (kind === 'admins' ? 'ADMIN-' : 'ASHA-') + crypto.randomUUID(),
    ...(kind === 'officers' ? { council: (fields.council ?? '').trim(), qualification: fields.qualification?.trim() || null } : {}),
  };
}
