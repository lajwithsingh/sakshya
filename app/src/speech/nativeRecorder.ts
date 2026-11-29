export interface AudioTrackLike {
  stop(): void;
}

export interface AudioStreamLike {
  getTracks(): readonly AudioTrackLike[];
}

export interface MediaDevicesLike {
  getUserMedia(constraints: { readonly audio: true }): Promise<AudioStreamLike>;
}

export interface MediaRecorderLike {
  readonly mimeType: string;
  state: string;
  ondataavailable: ((event: { readonly data: Blob }) => void) | null;
  onstop: (() => void) | null;
  start(): void;
  stop(): void;
}

export type MediaRecorderCtor = new (
  stream: AudioStreamLike,
  options?: { readonly mimeType: string },
) => MediaRecorderLike;

export interface NativeDictationSession {
  changeLanguage(language: string): Promise<void>;
  stop(): Promise<void>;
}

export interface StartNativeDictationOptions {
  readonly lang: string;
  readonly onTranscript: (text: string) => void;
  readonly onError?: (error: string) => void;
  readonly mediaDevices?: MediaDevicesLike | null;
  readonly mediaRecorderCtor?: MediaRecorderCtor | null;
  readonly fetchImpl?: typeof fetch;
}

interface RecordingSegment {
  readonly recorder: MediaRecorderLike;
  readonly language: string;
  readonly chunks: Blob[];
}

function getDefaultMediaDevices(): MediaDevicesLike | null {
  if (typeof navigator === 'undefined' || navigator.mediaDevices === undefined) return null;
  return navigator.mediaDevices as unknown as MediaDevicesLike;
}

function getDefaultRecorderCtor(): MediaRecorderCtor | null {
  if (typeof MediaRecorder === 'undefined') return null;
  return MediaRecorder as unknown as MediaRecorderCtor;
}

function createSegment(
  ctor: MediaRecorderCtor,
  stream: AudioStreamLike,
  language: string,
): RecordingSegment {
  let recorder: MediaRecorderLike;
  try {
    recorder = new ctor(stream, { mimeType: 'audio/webm;codecs=opus' });
  } catch {
    recorder = new ctor(stream);
  }
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  return { recorder, language, chunks };
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 32_768;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function readTranscript(value: unknown): string | null {
  if (value === null || typeof value !== 'object') return null;
  const transcript = (value as Record<string, unknown>)['transcript'];
  return typeof transcript === 'string' && transcript.trim().length > 0
    ? transcript.trim()
    : null;
}

async function transcribeSegment(
  segment: RecordingSegment,
  fetchImpl: typeof fetch,
  onTranscript: (text: string) => void,
): Promise<void> {
  const mimeType = segment.recorder.mimeType || 'audio/webm;codecs=opus';
  const blob = new Blob(segment.chunks, { type: mimeType });
  if (blob.size === 0) return;
  const response = await fetchImpl('/api/stt', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      audioBase64: await blobToBase64(blob),
      mimeType,
      language: segment.language,
    }),
  });
  if (!response.ok) throw new Error('transcription_failed');
  const transcript = readTranscript(await response.json());
  if (transcript === null) throw new Error('empty_transcript');
  onTranscript(transcript);
}

function finishSegment(
  segment: RecordingSegment,
  fetchImpl: typeof fetch,
  onTranscript: (text: string) => void,
): Promise<void> {
  if (segment.recorder.state === 'inactive') return Promise.resolve();
  return new Promise((resolve, reject) => {
    segment.recorder.onstop = () => {
      void transcribeSegment(segment, fetchImpl, onTranscript).then(resolve, reject);
    };
    segment.recorder.stop();
  });
}

export async function startNativeDictation(
  options: StartNativeDictationOptions,
): Promise<NativeDictationSession | null> {
  const mediaDevices = options.mediaDevices === undefined
    ? getDefaultMediaDevices()
    : options.mediaDevices;
  const RecorderCtor = options.mediaRecorderCtor === undefined
    ? getDefaultRecorderCtor()
    : options.mediaRecorderCtor;
  if (mediaDevices === null || RecorderCtor === null) return null;

  let stream: AudioStreamLike;
  try {
    stream = await mediaDevices.getUserMedia({ audio: true });
  } catch (error: unknown) {
    options.onError?.(error instanceof Error ? error.message : 'microphone_unavailable');
    return null;
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  let closed = false;
  let segment = createSegment(RecorderCtor, stream, options.lang);
  segment.recorder.start();

  async function finishCurrent(): Promise<void> {
    try {
      await finishSegment(segment, fetchImpl, options.onTranscript);
    } catch (error: unknown) {
      options.onError?.(error instanceof Error ? error.message : 'transcription_failed');
      throw error;
    }
  }

  return {
    async changeLanguage(language: string): Promise<void> {
      if (closed || language === segment.language) return;
      await finishCurrent();
      segment = createSegment(RecorderCtor, stream, language);
      segment.recorder.start();
    },
    async stop(): Promise<void> {
      if (closed) return;
      closed = true;
      try {
        await finishCurrent();
      } finally {
        for (const track of stream.getTracks()) track.stop();
      }
    },
  };
}
