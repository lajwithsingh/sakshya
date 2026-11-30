import { readFileSync } from 'node:fs';

import { getGoogleAccessToken } from './googleAuth.ts';
import { fromLlm, type Normalised } from '../src/engine/normalize.ts';

const LLM_SCHEMA = JSON.parse(
  readFileSync(new URL('../schemas/llm_structuring.schema.json', import.meta.url), 'utf8'),
) as Record<string, unknown>;

const SYSTEM_PROMPT = [
  'You extract medico-legal injury findings from a doctor narration into the provided JSON schema.',
  'Rules:',
  '1. Never infer nature, side, size, depth, or weapon. If not stated, use null or "not_stated".',
  '2. Convert millimetres (mm) to centimetres (cm) only. Never convert inches or feet; leave them null.',
  '3. Every non-null field MUST include an exact verbatim quote from the narration in evidence.',
].join('\n');

const REQUEST_TIMEOUT_MS = 8000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function toVertexResponseSchema(input: unknown): Record<string, unknown> {
  if (!isRecord(input)) throw new TypeError('Vertex response schema node must be an object');
  const output: Record<string, unknown> = {};
  const rawType = input['type'];
  if (Array.isArray(rawType)) {
    const concreteTypes = rawType.filter((value): value is string => value !== 'null' && typeof value === 'string');
    if (concreteTypes.length !== 1) throw new TypeError('Vertex schema unions must have one concrete type');
    output['type'] = concreteTypes[0];
    if (rawType.includes('null')) output['nullable'] = true;
  } else if (typeof rawType === 'string') {
    output['type'] = rawType;
  }

  const description = input['description'];
  if (typeof description === 'string') output['description'] = description;
  const format = input['format'];
  if (typeof format === 'string') output['format'] = format;
  for (const numericKey of ['minimum', 'maximum', 'minItems', 'maxItems'] as const) {
    const value = input[numericKey];
    if (typeof value === 'number') output[numericKey] = value;
  }
  if (input['nullable'] === true) output['nullable'] = true;

  const enumValues = input['enum'];
  if (Array.isArray(enumValues) && enumValues.every((value) => typeof value === 'string' && value.length > 0)) {
    output['enum'] = enumValues;
  }
  const required = input['required'];
  if (Array.isArray(required) && required.every((value) => typeof value === 'string')) {
    output['required'] = required;
  }
  const propertyOrdering = input['propertyOrdering'];
  if (Array.isArray(propertyOrdering) && propertyOrdering.every((value) => typeof value === 'string')) {
    output['propertyOrdering'] = propertyOrdering;
  }

  const properties = input['properties'];
  if (isRecord(properties)) {
    output['properties'] = Object.fromEntries(
      Object.entries(properties).map(([key, value]) => [key, toVertexResponseSchema(value)]),
    );
  }
  if (isRecord(input['items'])) output['items'] = toVertexResponseSchema(input['items']);
  const anyOf = input['anyOf'];
  if (Array.isArray(anyOf)) output['anyOf'] = anyOf.map(toVertexResponseSchema);
  return output;
}

export type LlmCaller = (narration: string) => Promise<unknown>;

export class LlmConfigurationError extends Error {
  constructor() {
    super('LLM not configured');
  }
}

async function callOpenAi(narration: string, apiKey: string, model: string): Promise<unknown> {
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      input: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: narration },
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'mlc_wound_structuring',
          strict: true,
          schema: LLM_SCHEMA,
        },
      },
    }),
  });
  if (!response.ok) throw new Error('Upstream LLM error');
  const body = (await response.json()) as { output_text?: string };
  if (typeof body.output_text !== 'string') throw new Error('Missing output_text');
  return JSON.parse(body.output_text) as unknown;
}

async function callAnthropic(narration: string, apiKey: string, model: string): Promise<unknown> {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      temperature: 0,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: narration }],
      output_config: {
        format: {
          type: 'json_schema',
          schema: LLM_SCHEMA,
        },
      },
    }),
  });
  if (!response.ok) throw new Error('Upstream LLM error');
  const body = (await response.json()) as { content?: Array<{ type?: string; text?: string }> };
  const text = body.content?.find((item) => item.type === 'text')?.text;
  if (typeof text !== 'string') throw new Error('Missing message text');
  return JSON.parse(text) as unknown;
}

export async function callGemini(
  narration: string,
  apiKey: string,
  model: string,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const response = await fetchImpl(url, {
    method: 'POST',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: narration }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseJsonSchema: LLM_SCHEMA,
      },
    }),
  });
  if (!response.ok) throw new Error('Upstream LLM error');
  const body = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = body.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== 'string') throw new Error('Missing candidate text');
  return JSON.parse(text) as unknown;
}

export class VertexBillingError extends Error {}

export async function callVertexGemini(
  narration: string,
  accessToken: string,
  projectId: string,
  location: string,
  model: string,
  fetchImpl: typeof fetch = fetch,
  task?: {instructions:string;schema:Record<string,unknown>;signal:AbortSignal},
): Promise<unknown> {
  const encodedProject = encodeURIComponent(projectId);
  const encodedLocation = encodeURIComponent(location);
  const encodedModel = encodeURIComponent(model);
  const host = location === 'global'
    ? 'aiplatform.googleapis.com'
    : `${encodedLocation}-aiplatform.googleapis.com`;
  const url = `https://${host}/v1/projects/${encodedProject}/locations/${encodedLocation}/publishers/google/models/${encodedModel}:generateContent`;
  const response = await fetchImpl(url, {
    method: 'POST',
    signal: task ? AbortSignal.any([task.signal,AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) : AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: task?.instructions ?? SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: narration }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: toVertexResponseSchema(task?.schema ?? LLM_SCHEMA),
      },
    }),
  });
  if (!response.ok) {
    const body:unknown=await response.json().catch(()=>null);
    const error=isRecord(body)?body['error']:null;
    const message=isRecord(error)&&typeof error['message']==='string'?error['message']:'';
    if(response.status===403 && /eligible paid billing account|billing (?:is )?disabled|enable billing/i.test(message))
      throw new VertexBillingError('Vertex requires an eligible billing account');
    const detail=process.env['DEBUG_VERTEX_ERRORS']==='1'&&message?': '+message.slice(0,500):'';
    throw new Error(`Upstream Vertex LLM error (${response.status})${detail}`);
  }
  const body: unknown = await response.json();
  if (body === null || typeof body !== 'object') throw new Error('Invalid Vertex response');
  const candidates = (body as Record<string, unknown>)['candidates'];
  if (!Array.isArray(candidates)) throw new Error('Missing Vertex candidates');
  const first = candidates[0];
  if (first === null || typeof first !== 'object') throw new Error('Missing Vertex candidate');
  const content = (first as Record<string, unknown>)['content'];
  if (content === null || typeof content !== 'object') throw new Error('Missing Vertex content');
  const parts = (content as Record<string, unknown>)['parts'];
  if (!Array.isArray(parts)) throw new Error('Missing Vertex parts');
  const part = parts[0];
  if (part === null || typeof part !== 'object') throw new Error('Missing Vertex part');
  const text = (part as Record<string, unknown>)['text'];
  if (typeof text !== 'string') throw new Error('Missing Vertex candidate text');
  return JSON.parse(text) as unknown;
}

export async function callConfiguredLlm(narration: string): Promise<unknown> {
  const provider = process.env['LLM_PROVIDER'] ?? 'vertex';
  if (provider === 'openai') {
    const key = process.env['OPENAI_API_KEY'];
    if (!key) throw new LlmConfigurationError();
    return callOpenAi(narration, key, process.env['LLM_MODEL'] ?? 'gpt-4o-mini');
  }
  if (provider === 'anthropic') {
    const key = process.env['ANTHROPIC_API_KEY'];
    if (!key) throw new LlmConfigurationError();
    return callAnthropic(narration, key, process.env['LLM_MODEL'] ?? 'claude-haiku-4-5');
  }
  const key = process.env['GEMINI_API_KEY'];
  if (provider === 'gemini-api' || (provider === 'gemini' && key)) {
    if (!key) throw new LlmConfigurationError();
    return callGemini(narration, key, process.env['LLM_MODEL'] ?? 'gemini-3.5-flash-lite');
  }

  const projectId = process.env['GOOGLE_CLOUD_PROJECT'];
  if (!projectId) throw new LlmConfigurationError();
  let accessToken: string;
  try {
    accessToken = await getGoogleAccessToken();
  } catch {
    throw new LlmConfigurationError();
  }
  return callVertexGemini(
    narration,
    accessToken,
    projectId,
    process.env['GOOGLE_CLOUD_LOCATION'] ?? 'global',
    process.env['LLM_MODEL'] ?? 'gemini-3.5-flash-lite',
  );
}

export async function structureNarration(
  narration: string,
  caller: LlmCaller = callConfiguredLlm,
): Promise<Normalised> {
  const raw = await caller(narration);
  return fromLlm(raw, narration);
}
