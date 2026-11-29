import { Hono } from 'hono';

import type { RequestAuthenticator } from '../../auth/access.ts';
import { AccessDeniedError, canManageStaff, DuplicateOfficerError, OfficerNotFoundError, type OfficerDirectory, type OfficerInput } from '../../admin/officers.ts';

const UUID = /^[0-9a-f-]{36}$/i;
const text = (value: unknown, min: number, max: number): value is string => typeof value === 'string' && value.trim().length >= min && value.trim().length <= max;
const record = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

export type StaffPath='/admin/officers'|'/admin/asha-workers'|'/admin/admins';

export function adminRoutes(directory: OfficerDirectory, authenticate: RequestAuthenticator, staffPath:StaffPath='/admin/officers'): Hono {
  const routes = new Hono();
  const principal = (authorization: string | undefined) => authenticate(authorization);
  const failure = (error: unknown) => error instanceof AccessDeniedError ? 403 : error instanceof OfficerNotFoundError ? 404 : error instanceof DuplicateOfficerError ? 409 : 500;
  routes.get(staffPath, async c => { try { return c.json({ data: await directory.listOfficers(await principal(c.req.header('authorization'))) }); } catch (error) { return c.json({ error: 'Officer directory unavailable' }, failure(error)); } });
  routes.post(staffPath, async c => {
    try {
      const who = await principal(c.req.header('authorization'));
      if (!canManageStaff(who)) return c.json({ error: 'Access denied' }, 403);
      const body = record(await c.req.json().catch(() => null));
      if (!body || !text(body['email'], 3, 255) || !String(body['email']).includes('@') || !text(body['displayName'], 2, 200) || !text(body['registrationNumber'], 2, 80) || !text(body['designation'], 2, 120)) return c.json({ error: 'Invalid medical officer' }, 422);
      // A medical officer's report must name the registering council (F36); qualification is optional.
      const officer = staffPath === '/admin/officers';
      if (officer ? !text(body['council'], 2, 120) : body['council'] != null) return c.json({ error: 'Invalid medical officer' }, 422);
      if (!(body['qualification'] == null || (officer && text(body['qualification'], 2, 120)))) return c.json({ error: 'Invalid medical officer' }, 422);
      const input = { googleSubject: 'pending:' + crypto.randomUUID(), email: String(body['email']).trim(), displayName: body['displayName'].trim(), registrationNumber: body['registrationNumber'].trim(), designation: body['designation'].trim(),
        ...(officer ? { council: (body['council'] as string).trim(), qualification: typeof body['qualification'] === 'string' ? body['qualification'].trim() : null } : {}) } satisfies OfficerInput;
      const created = await directory.createOfficer(who, input);
      c.header('location', '/api/v1'+staffPath+'/'+created.id);
      return c.json({ data: created }, 201);
    } catch (error) { return c.json({ error: 'Officer creation failed' }, failure(error)); }
  });
  routes.delete(staffPath+'/:id', async c => {
    try {
      const who = await principal(c.req.header('authorization'));
      if (!canManageStaff(who)) return c.json({error:'Access denied'},403);
      const id=c.req.param('id')??'';
      if (!UUID.test(id)) return c.json({error:'Invalid profile'},422);
      if (id === who.userId) return c.json({error:'You cannot remove your own profile'},422);
      await directory.removeOfficer(who,id);
      return c.body(null,204);
    } catch (error) { return c.json({error:'Profile removal failed'},failure(error)); }
  });
  routes.patch(staffPath+'/:id', async c => {
    try {
      const who = await principal(c.req.header('authorization'));
      if (!canManageStaff(who)) return c.json({ error: 'Access denied' }, 403);
      const body = record(await c.req.json().catch(() => null));
      const id=c.req.param('id')??'';
      if (!UUID.test(id) || !body) return c.json({ error: 'Invalid staff update' }, 422);
      const patch: Partial<Pick<OfficerInput,'displayName'|'registrationNumber'|'designation'|'council'|'qualification'>> = {};
      const fields = (staffPath === '/admin/officers' ? ['displayName','registrationNumber','designation','council','qualification'] : ['displayName','registrationNumber','designation']) as readonly ('displayName'|'registrationNumber'|'designation'|'council'|'qualification')[];
      const limits = {displayName:200, registrationNumber:80, designation:120, council:120, qualification:120};
      for (const key of fields) {
        if (!(key in body)) continue;
        const value = body[key];
        if (!text(value,2,limits[key])) return c.json({error:'Invalid staff update'},422);
        Object.assign(patch,{[key]:value.trim()});
      }
      if (!Object.keys(patch).length) return c.json({error:'No staff changes supplied'},422);
      return c.json({ data: await directory.updateOfficer(who, id, patch) });
    } catch (error) { return c.json({ error: 'Officer update failed' }, failure(error)); }
  });
  routes.post(staffPath+'/:id/activation', async c => {
    try {
      const who = await principal(c.req.header('authorization'));
      if (!canManageStaff(who)) return c.json({ error: 'Access denied' }, 403);
      const body = record(await c.req.json().catch(() => null));
      const id=c.req.param('id')??'';
      if (!UUID.test(id) || typeof body?.['active'] !== 'boolean') return c.json({ error: 'Invalid activation request' }, 422);
      if (id === who.userId && !body['active']) return c.json({ error: 'You cannot deactivate your own profile' }, 422);
      return c.json({ data: await directory.setOfficerActive(who, id, body['active']) });
    } catch (error) { return c.json({ error: 'Officer activation failed' }, failure(error)); }
  });
  return routes;
}
