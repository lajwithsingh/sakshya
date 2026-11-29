import type { RecordPrincipal } from '../records/types.ts';

export type RequestAuthenticator = (authorization: string | undefined) => Promise<RecordPrincipal>;

export class AuthenticationError extends Error {
  constructor() {
    super('Authentication required');
    this.name = 'AuthenticationError';
  }
}

export class AuthorizationError extends Error {
  constructor() {
    super('Record access denied');
    this.name = 'AuthorizationError';
  }
}
