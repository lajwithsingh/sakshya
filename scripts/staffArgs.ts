export type BootstrapRole = 'medical_officer' | 'admin' | 'asha';
export interface BootstrapStaff {
  readonly name: string;
  readonly email: string;
  readonly role: BootstrapRole;
  readonly registration: string | null;
  readonly council: string | null;
  readonly qualification: string | null;
}

const roles: readonly BootstrapRole[] = ['medical_officer', 'admin', 'asha'];

/** Parses a real staff invitation; Google binds the account subject and profile image on first sign-in. */
export function parseBootstrapArgs(argv: readonly string[]): BootstrapStaff {
  const values = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]!;
    if (!key.startsWith('--')) throw new Error(`Unexpected argument: ${key}`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`Missing value for ${key}`);
    values.set(key.slice(2), value.trim());
    i++;
  }
  const unknown = [...values.keys()].filter(key => !['name', 'email', 'role', 'registration', 'council', 'qualification'].includes(key));
  if (unknown.length) throw new Error(`Unknown option: --${unknown[0]}`);
  const name = values.get('name') ?? '';
  if (name.length < 2 || name.length > 200) throw new Error('--name must be 2–200 characters');
  const email = values.get('email') ?? '';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 255) throw new Error('--email must be a valid email address');
  const role = (values.get('role') ?? 'medical_officer') as BootstrapRole;
  if (!roles.includes(role)) throw new Error('--role must be medical_officer, admin or asha');
  const registration = values.get('registration') ?? null;
  if (role === 'medical_officer' && (!registration || registration.length < 2 || registration.length > 80)) {
    throw new Error('A medical officer needs --registration (2–80 characters)');
  }
  const council = values.get('council') ?? null;
  if (role === 'medical_officer' && (!council || council.length < 2 || council.length > 120)) throw new Error('A medical officer needs --council (for example NMC)');
  const qualification = values.get('qualification') ?? null;
  if (qualification !== null && (qualification.length < 2 || qualification.length > 120)) throw new Error('--qualification must be 2–120 characters');
  const mo = role === 'medical_officer';
  return { name, email, role, registration: mo ? registration : null, council: mo ? council : null, qualification: mo ? qualification : null };
}
