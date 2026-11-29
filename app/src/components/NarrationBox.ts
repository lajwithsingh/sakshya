import { createElement, useEffect, useRef, useState } from 'react';

import {
  startGeminiLive,
  type GeminiLiveSession,
  type GeminiLiveState,
} from '../speech/geminiLive.ts';

export const DEFAULT_IDLE_SUBMIT_MS = 2000;

export interface NarrationBoxProps {
  readonly initialText: string;
  readonly copy: Record<string, string>;
  readonly onSubmit: (narration: string) => void;
  readonly idleMs?: number;
}

export function appendTranscript(current: string, chunk: string): string {
  const trimmed = chunk.trim();
  if (trimmed.length === 0) return current;
  if (current.trim().length === 0) return trimmed;
  return `${current.trimEnd()} ${trimmed}`;
}

const stateCopyKey = {
  closed: 'liveReady',
  connecting: 'liveConnecting',
  listening: 'liveListening',
  processing: 'liveProcessing',
} as const satisfies Record<GeminiLiveState, string>;

function microphoneIcon() {
  return createElement(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: 34,
      height: 34,
      'aria-hidden': 'true',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
    createElement('rect', { x: 9, y: 2, width: 6, height: 12, rx: 3 }),
    createElement('path', { d: 'M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8' }),
  );
}

export function NarrationBox({
  initialText,
  copy,
  onSubmit,
  idleMs = DEFAULT_IDLE_SUBMIT_MS,
}: NarrationBoxProps) {
  const [text, setText] = useState<string>(initialText);
  const [interimText, setInterimText] = useState<string>('');
  const [assistantText, setAssistantText] = useState<string>('');
  const [dirty, setDirty] = useState<boolean>(false);
  const [voiceState, setVoiceState] = useState<GeminiLiveState>('closed');
  const [speechUnavailable, setSpeechUnavailable] = useState<boolean>(false);
  const sessionRef = useRef<GeminiLiveSession | null>(null);
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;

  useEffect(() => {
    if (!dirty || text.trim().length === 0) return;
    const timer = setTimeout(() => {
      setDirty(false);
      onSubmitRef.current(text);
    }, idleMs);
    return () => clearTimeout(timer);
  }, [dirty, text, idleMs]);

  useEffect(() => {
    return () => {
      void sessionRef.current?.stop();
    };
  }, []);

  function handleChange(next: string): void {
    setText(next);
    setDirty(next.trim().length > 0);
  }

  function handleDone(): void {
    setDirty(false);
    if (text.trim().length > 0) onSubmit(text);
  }

  async function stopVoice(): Promise<void> {
    const session = sessionRef.current;
    sessionRef.current = null;
    if (session === null) return;
    try {
      await session.stop();
    } catch {
      setSpeechUnavailable(true);
      setVoiceState('closed');
    }
  }

  async function toggleVoice(): Promise<void> {
    if (sessionRef.current !== null) {
      await stopVoice();
      return;
    }
    setSpeechUnavailable(false);
    setInterimText('');
    const session = await startGeminiLive({
      onTranscript: (chunk, final) => {
        if (!final) {
          setInterimText(chunk);
          return;
        }
        setInterimText('');
        setText((previous) => appendTranscript(previous, chunk));
        setDirty(true);
      },
      onAssistantTranscript: setAssistantText,
      onState: setVoiceState,
      onError: () => {
        setSpeechUnavailable(true);
        setVoiceState('closed');
        sessionRef.current = null;
      },
    });
    sessionRef.current = session;
  }

  const active = voiceState !== 'closed';
  const transcriptPreview = interimText.length > 0
    ? interimText
    : text.trim().length > 0
      ? text
      : copy['liveTranscriptEmpty'];

  return createElement(
    'section',
    { className: 'workspace-card voice-first-card' },
    createElement(
      'div',
      { className: 'voice-first-heading' },
      createElement('div', null,
        createElement('p', { className: 'eyebrow' }, copy['liveBadge']),
        createElement('h2', null, copy['narrationLabel']),
      ),
      createElement('span', { className: 'live-model-badge' }, copy['liveModel']),
    ),
    createElement(
      'div',
      { className: 'voice-first-stage', 'data-state': voiceState },
      createElement(
        'button',
        {
          type: 'button',
          className: 'voice-orb',
          'data-testid': 'live-mic-button',
          'aria-label': active ? copy['dictateStop'] : copy['dictateStart'],
          'aria-pressed': active,
          onClick: () => void toggleVoice(),
        },
        createElement('span', { className: 'voice-orb-ring', 'aria-hidden': 'true' }),
        createElement('span', { className: 'voice-orb-icon' }, microphoneIcon()),
      ),
      createElement('p', { className: 'voice-status', 'aria-live': 'polite' }, copy[stateCopyKey[voiceState]]),
      createElement('p', { className: 'voice-language-note' }, copy['liveLanguageNote']),
    ),
    createElement(
      'div',
      { className: 'live-transcript', 'aria-live': 'polite' },
      createElement('span', { className: 'live-transcript-label' }, copy['liveTranscriptLabel']),
      createElement('p', { className: interimText.length > 0 ? 'is-interim' : undefined }, transcriptPreview),
      assistantText.length > 0
        ? createElement('p', { className: 'assistant-acknowledgement' }, assistantText)
        : null,
    ),
    speechUnavailable
      ? createElement('p', { className: 'gap-error', role: 'alert' }, copy['liveUnavailable'])
      : null,
    createElement(
      'details',
      { className: 'typed-fallback' },
      createElement('summary', null, copy['typedFallbackSummary']),
      createElement('label', { htmlFor: 'narration' }, copy['narrationHint']),
      createElement('textarea', {
        id: 'narration',
        rows: 6,
        value: text,
        onChange: (event: { readonly target: { readonly value: string } }) => handleChange(event.target.value),
      }),
    ),
    createElement(
      'div',
      { className: 'narration-controls' },
      createElement(
        'button',
        {
          type: 'button',
          className: 'primary-action',
          'data-testid': 'done-button',
          disabled: text.trim().length === 0,
          onClick: handleDone,
        },
        copy['doneButton'],
      ),
      dirty && text.trim().length > 0
        ? createElement('p', { className: 'idle-hint', 'aria-live': 'polite' }, copy['idlePending'])
        : null,
    ),
  );
}
