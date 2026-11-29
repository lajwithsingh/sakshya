// Per-case append-only hash-chained audit log (ADR-007).
// Pure: uses crypto.subtle (WebCrypto, available in Node 22+ and HTTPS browsers).
// Event types from ADR-007:
//   narration_received, structured, value_dropped, field_changed{old,new,source},
//   gap_answered, history_received, history_attached, finalised.
// Erasable TypeScript only (no enum, no namespace, no parameter properties).

import { canonicalize } from './canonicalize.ts';

export type AuditEventType =
  | 'narration_received'
  | 'structured'
  | 'value_dropped'
  | 'field_changed'
  | 'gap_answered'
  | 'history_received'
  | 'history_attached'
  | 'finalised';

export interface AuditEvent {
  readonly seq: number;
  readonly ts: string;        // ISO 8601 timestamp
  readonly actor: string;     // 'doctor' | 'system' | 'family' | …
  readonly type: AuditEventType;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly prev_hash: string; // hex SHA-256 of the previous event ('' for genesis)
  readonly hash: string;      // hex SHA-256(prev_hash ‖ JCS(event_without_hash))
}

/** Hex-encode a Uint8Array. */
function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 of a UTF-8 string via WebCrypto. Works in Node 22+ and HTTPS browsers. */
async function sha256(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return toHex(digest);
}

/** Build the hash input: prev_hash ‖ JCS(event_without_hash), per ADR-007. */
function hashInput(event: Omit<AuditEvent, 'hash'>): string {
  const eventForHash = {
    seq: event.seq,
    ts: event.ts,
    actor: event.actor,
    type: event.type,
    payload: event.payload,
    prev_hash: event.prev_hash,
  };
  return event.prev_hash + canonicalize(eventForHash);
}

/** Create a new audit event and compute its hash. */
export async function createEvent(
  seq: number,
  ts: string,
  actor: string,
  type: AuditEventType,
  payload: Record<string, unknown>,
  prevHash: string,
): Promise<AuditEvent> {
  const partial = { seq, ts, actor, type, payload: Object.freeze({ ...payload }), prev_hash: prevHash };
  const hash = await sha256(hashInput(partial));
  return Object.freeze({ ...partial, hash });
}

/** Verify that an event's hash is correct for the given previous hash. */
export async function verifyEvent(event: AuditEvent): Promise<boolean> {
  const expected = await sha256(hashInput(event));
  return expected === event.hash;
}

/** Result of verifyChain: ok if the entire chain is valid, otherwise the index and reason of the first bad event. */
export type VerifyResult =
  | { readonly valid: true }
  | { readonly valid: false; readonly index: number; readonly reason: string };

/**
 * Verify an entire audit chain. Checks:
 * 1. Sequence numbers are contiguous starting at 0.
 * 2. Each event's prev_hash matches the previous event's hash ('' for index 0).
 * 3. Each event's hash matches the recomputed hash.
 * Detects edits, removals, reordering, and insertions.
 */
export async function verifyChain(events: readonly AuditEvent[]): Promise<VerifyResult> {
  for (let i = 0; i < events.length; i++) {
    const event = events[i]!;

    // Check contiguous sequence numbers
    if (event.seq !== i) {
      return { valid: false, index: i, reason: `expected seq ${i}, got ${event.seq}` };
    }

    // Check prev_hash linkage
    const expectedPrev = i === 0 ? '' : events[i - 1]!.hash;
    if (event.prev_hash !== expectedPrev) {
      return { valid: false, index: i, reason: 'prev_hash does not match previous event hash' };
    }

    // Recompute and verify hash
    const recomputed = await sha256(hashInput(event));
    if (recomputed !== event.hash) {
      return { valid: false, index: i, reason: 'hash mismatch (event was modified)' };
    }
  }

  return { valid: true };
}

/**
 * Append-only audit chain for one MLC case.
 * Not an enum or class with parameter properties (erasable TS rule).
 */
export function createAuditChain(): {
  readonly append: (ts: string, actor: string, type: AuditEventType, payload: Record<string, unknown>) => Promise<AuditEvent>;
  readonly events: () => readonly AuditEvent[];
  readonly head: () => string;
  readonly verify: () => Promise<VerifyResult>;
  readonly length: () => number;
} {
  const chain: AuditEvent[] = [];

  return {
    /** Append a new event to the chain. Returns the created event. */
    async append(ts, actor, type, payload) {
      const seq = chain.length;
      const prevHash = seq === 0 ? '' : chain[seq - 1]!.hash;
      const event = await createEvent(seq, ts, actor, type, payload, prevHash);
      chain.push(event);
      return event;
    },

    /** Get a frozen copy of all events. */
    events() {
      return Object.freeze([...chain]);
    },

    /** The hash of the last event, or '' if the chain is empty. */
    head() {
      return chain.length === 0 ? '' : chain[chain.length - 1]!.hash;
    },

    /** Verify the entire chain. */
    async verify() {
      return verifyChain(chain);
    },

    /** Number of events in the chain. */
    length() {
      return chain.length;
    },
  };
}
