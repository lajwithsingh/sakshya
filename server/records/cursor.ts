import type { PatientCursor } from './types.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function encodePatientCursor(cursor: PatientCursor): string {
  return Buffer.from(JSON.stringify([cursor.patientNumber, cursor.id]), 'utf8').toString('base64url');
}

export function decodePatientCursor(value: string): PatientCursor | null {
  if (value.length < 8 || value.length > 512 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (
      !Array.isArray(parsed)
      || parsed.length !== 2
      || typeof parsed[0] !== 'string'
      || parsed[0].length < 3
      || parsed[0].length > 64
      || typeof parsed[1] !== 'string'
      || !UUID.test(parsed[1])
    ) return null;
    return { patientNumber: parsed[0], id: parsed[1] };
  } catch {
    return null;
  }
}
