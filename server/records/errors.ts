export class AccessDeniedError extends Error {
  constructor() {
    super('Record access denied');
    this.name = 'AccessDeniedError';
  }
}

export class IdempotencyConflictError extends Error {
  constructor() {
    super('Idempotency key was already used for another request');
    this.name = 'IdempotencyConflictError';
  }
}

export class DuplicateRecordError extends Error {
  constructor() {
    super('Record already exists');
    this.name = 'DuplicateRecordError';
  }
}
