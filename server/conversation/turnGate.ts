export interface TurnGateCall {
  readonly name: string;
  readonly args: Readonly<Record<string, unknown>>;
}

export interface TurnGateResult {
  readonly ok: boolean;
  readonly code: string;
  readonly output?: Readonly<Record<string, unknown>>;
  readonly browserOutput?: Readonly<Record<string, unknown>>;
}

interface BlockedTurn {
  readonly code: string;
  readonly field: string;
}

const BLOCKING_CODES = new Set([
  'CONFIRMATION_REQUIRED',
  'STALE_REQUEST',
  'STALE_REFERENCE',
  'EVIDENCE_MISMATCH',
  'TIME_UNCLEAR',
  'ARRIVAL_UNCLEAR',
  'ARRIVAL_EVIDENCE_UNCLEAR',
]);

const navigationOnly = /^(?:please\s+)?(?:open|show|go|navigate|search|find|close)\b/i;
const approval = /\b(?:yes|confirm|confirmed|approve|approved|haan|ha|theek hai|ठीक|हाँ)\b/i;
const timeEvidence = /(?:\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|morning|afternoon|evening|night|subah|shaam|raat|baje)\b)/i;

function fieldFor(call: TurnGateCall): string {
  const supplied = call.args['field_path'];
  if (typeof supplied === 'string' && supplied.length > 0) return supplied;
  return call.name === 'create_case' ? 'encounter.arrived_at' : call.name;
}

function keyFor(call: TurnGateCall): string {
  const caseRef = typeof call.args['case_ref'] === 'string' ? call.args['case_ref'] : '';
  return `${call.name}/${caseRef}/${fieldFor(call)}`;
}

function eventKind(field: string): 'arrival' | 'exam' | 'injury' | null {
  if (/arriv|admission/.test(field)) return 'arrival';
  if (/exam/.test(field)) return 'exam';
  if (/injur|accident|incident/.test(field)) return 'injury';
  return null;
}

function mentionedEvent(text: string): 'arrival' | 'exam' | 'injury' | null {
  if (/\b(?:arriv\w*|admission|brought|pahunch\w*|aaya|aayi)\b/i.test(text)) return 'arrival';
  if (/\b(?:exam\w*|examination|jaanch)\b/i.test(text)) return 'exam';
  if (/\b(?:injur\w*|accident|incident|chot|ghatna)\b/i.test(text)) return 'injury';
  return null;
}

function isRelevant(text: string, blocked: BlockedTurn, activeTimeBlocks: number): boolean {
  const trimmed = text.trim();
  if (!trimmed || navigationOnly.test(trimmed)) return false;
  if (blocked.code === 'CONFIRMATION_REQUIRED') return approval.test(trimmed);
  if (blocked.code.startsWith('STALE_')) return /\b(?:patient|case|record|select|choose|number|name)\b/i.test(trimmed);
  const kind = eventKind(blocked.field);
  if (kind !== null) {
    const mentioned = mentionedEvent(trimmed);
    if (mentioned !== null) return mentioned === kind && timeEvidence.test(trimmed);
    return activeTimeBlocks === 1 && timeEvidence.test(trimmed);
  }
  const tokens = blocked.field.split(/[._-]/).filter(token => token.length > 3 && !['patient', 'encounter'].includes(token));
  return tokens.some(token => trimmed.toLocaleLowerCase().includes(token.toLocaleLowerCase()));
}

export function createTurnGate() {
  const blocked = new Map<string, BlockedTurn>();
  return {
    paused(call: TurnGateCall): boolean {
      return blocked.has(keyFor(call));
    },
    result(call: TurnGateCall, result: TurnGateResult): TurnGateResult {
      const key = keyFor(call);
      if (result.ok) {
        blocked.delete(key);
        return result;
      }
      if (!BLOCKING_CODES.has(result.code)) return result;
      const field = fieldFor(call);
      blocked.set(key, { code: result.code, field });
      return {
        ok: false,
        code: 'ASK_OFFICER',
        browserOutput: { field },
        output: {
          next_action: 'Ask one short question for this field, then wait. Do not repeat the tool or question until the officer gives new relevant evidence.',
        },
      };
    },
    observeOfficerTurn(text: string): void {
      const activeTimeBlocks = [...blocked.values()].filter(item => eventKind(item.field) !== null).length;
      for (const [key, item] of blocked) {
        if (isRelevant(text, item, activeTimeBlocks)) blocked.delete(key);
      }
    },
  };
}
