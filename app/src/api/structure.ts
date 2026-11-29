import {
  redactForModel,
  type PiiFields,
  type RedactionReplacement,
} from '../../../src/privacy/redact.ts';

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

interface StructureRequestOptions {
  readonly narration: string;
  readonly pii: PiiFields;
  readonly fetchImpl?: FetchLike;
}

interface StructureRequestResult {
  readonly data: unknown;
  readonly replacements: readonly RedactionReplacement[];
}

const MAX_NARRATION_LENGTH = 50_000;

export class StructureRequestError extends Error {
  readonly code: 'not_configured' | 'unavailable';

  constructor(code: 'not_configured' | 'unavailable', options?: ErrorOptions) {
    super('Structuring request failed', options);
    this.code = code;
  }
}

export async function requestStructure(options: StructureRequestOptions): Promise<StructureRequestResult> {
  if (options.narration.trim().length === 0) throw new TypeError('narration must not be empty');
  if (options.narration.length > MAX_NARRATION_LENGTH) throw new RangeError('narration is too long');

  const redaction = redactForModel(options.narration, options.pii);
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl('/api/structure', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ narration: redaction.redactedText }),
  });

  if (!response.ok) {
    try {
      const body = (await response.json()) as { code?: unknown };
      if (body.code === 'LLM_NOT_CONFIGURED') throw new StructureRequestError('not_configured');
    } catch (error: unknown) {
      if (error instanceof StructureRequestError) throw error;
    }
    throw new StructureRequestError('unavailable');
  }
  try {
    const data: unknown = await response.json();
    return { data, replacements: redaction.replacements };
  } catch (error: unknown) {
    throw new StructureRequestError('unavailable', { cause: error });
  }
}
