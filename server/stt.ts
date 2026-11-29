// Server-side Google Cloud Speech-to-Text for browser MediaRecorder audio (ADR-012, F01/F24).
// Authentication stays server-side through an attached Google Cloud service account or access token.

import { getGoogleAccessToken } from './googleAuth.ts';

export interface SttRequest {
  readonly audioBase64: string;
  readonly mimeType: string;
  readonly language: string;
}

export interface SttResult {
  readonly transcript: string;
  readonly provider: 'Google Cloud Speech-to-Text';
}

export type SttCaller = (req: SttRequest) => Promise<SttResult>;

const SUPPORTED_LANGUAGE_CODES = new Set([
  'hi-IN',
  'en-IN',
  'ta-IN',
  'bn-IN',
  'mr-IN',
  'te-IN',
]);

export function isSupportedSttLanguage(value: string): boolean {
  return SUPPORTED_LANGUAGE_CODES.has(value);
}

export function isSupportedSttMimeType(value: string): boolean {
  return value.toLowerCase().startsWith('audio/webm');
}

export function isValidBase64Audio(value: string): boolean {
  return value.length > 0 && value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
}

export interface GoogleSttDependencies {
  readonly fetchImpl?: typeof fetch;
  readonly accessTokenProvider?: () => Promise<string>;
}

const REQUEST_TIMEOUT_MS = 15_000;

function readGoogleTranscript(value: unknown): string {
  if (value === null || typeof value !== 'object') throw new Error('Invalid STT response');
  const results = (value as Record<string, unknown>)['results'];
  if (!Array.isArray(results)) throw new Error('Missing transcript');
  const chunks: string[] = [];
  for (const result of results) {
    if (result === null || typeof result !== 'object') continue;
    const alternatives = (result as Record<string, unknown>)['alternatives'];
    if (!Array.isArray(alternatives)) continue;
    const first = alternatives[0];
    if (first === null || typeof first !== 'object') continue;
    const transcript = (first as Record<string, unknown>)['transcript'];
    if (typeof transcript === 'string' && transcript.trim().length > 0) {
      chunks.push(transcript.trim());
    }
  }
  if (chunks.length === 0) throw new Error('Missing transcript');
  return chunks.join(' ');
}

export async function callGoogleCloudStt(
  req: SttRequest,
  dependencies: GoogleSttDependencies = {},
): Promise<SttResult> {
  if (!isSupportedSttMimeType(req.mimeType) || !isSupportedSttLanguage(req.language)) {
    throw new Error('Unsupported audio format');
  }
  const fetchImpl = dependencies.fetchImpl ?? fetch;
  const accessToken = await (dependencies.accessTokenProvider ?? (() => getGoogleAccessToken(fetchImpl)))();
  const headers: Record<string, string> = {
    authorization: `Bearer ${accessToken}`,
    'content-type': 'application/json',
  };
  const projectId = process.env['GOOGLE_CLOUD_PROJECT'];
  if (projectId) headers['x-goog-user-project'] = projectId;

  const response = await fetchImpl('https://speech.googleapis.com/v1/speech:recognize', {
    method: 'POST',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers,
    body: JSON.stringify({
      config: {
        encoding: 'WEBM_OPUS',
        sampleRateHertz: 48_000,
        languageCode: req.language,
        enableAutomaticPunctuation: true,
      },
      audio: { content: req.audioBase64 },
    }),
  });
  if (!response.ok) throw new Error('Upstream STT error');
  return {
    transcript: readGoogleTranscript(await response.json()),
    provider: 'Google Cloud Speech-to-Text',
  };
}
