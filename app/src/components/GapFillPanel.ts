import { createElement, useEffect, useRef, useState } from 'react';

import { applyGapAnswer } from '../../../src/engine/gapFill.ts';
import { evaluate, findingKey, type CaseData, type RuleFile } from '../../../src/engine/rules.ts';
import {
  startNativeDictation,
  type NativeDictationSession,
} from '../speech/nativeRecorder.ts';

type GapDictationLang = 'hi-IN' | 'en-IN';

export interface GapAuditInfo {
  readonly field: string;
  readonly woundN: number | null;
  readonly oldValue: unknown;
  readonly newValue: unknown;
  readonly quote: string;
}

export interface GapFillPanelProps {
  readonly caseData: CaseData;
  readonly ruleFile: RuleFile;
  readonly copy: Record<string, string>;
  readonly onApply: (nextCaseData: CaseData, info: GapAuditInfo) => void;
}

export function GapFillPanel({ caseData, ruleFile, copy, onApply }: GapFillPanelProps) {
  const [answer, setAnswer] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dictateLang, setDictateLang] = useState<GapDictationLang>('hi-IN');
  const [listening, setListening] = useState<boolean>(false);
  const [transcribing, setTranscribing] = useState<boolean>(false);
  const [speechUnavailable, setSpeechUnavailable] = useState<boolean>(false);
  const sessionRef = useRef<NativeDictationSession | null>(null);
  const [lastApplied, setLastApplied] = useState<{
    readonly prevCaseData: CaseData;
    readonly summary: string;
    readonly field: string;
    readonly woundN: number | null;
    readonly oldValue: unknown;
    readonly newValue: unknown;
  } | null>(null);

  const result = evaluate(caseData, ruleFile);
  const nextGap = result.findings.find((f) => f.severity === 'block');

  useEffect(() => () => { void sessionRef.current?.stop(); }, []);

  if (!nextGap && !lastApplied) return null;

  function handleApply(): void {
    if (!nextGap) return;
    const outcome = applyGapAnswer(caseData, nextGap, answer, ruleFile.vocab ?? {});
    if (!outcome.ok) {
      setErrorMsg(copy['gapUnparsed'] ?? 'Could not parse answer');
      return;
    }
    setErrorMsg(null);
    const label = `${outcome.field}: ${String(outcome.newValue)}`;
    setLastApplied({
      prevCaseData: caseData,
      summary: `${copy['gapReadbackPrefix'] ?? 'Recorded'}: ${label}`,
      field: outcome.field,
      woundN: outcome.woundN,
      oldValue: outcome.oldValue,
      newValue: outcome.newValue,
    });
    setAnswer('');
    onApply(outcome.caseData, {
      field: outcome.field,
      woundN: outcome.woundN,
      oldValue: outcome.oldValue,
      newValue: outcome.newValue,
      quote: outcome.quote,
    });
  }

  function handleRedo(): void {
    if (!lastApplied) return;
    onApply(lastApplied.prevCaseData, {
      field: lastApplied.field,
      woundN: lastApplied.woundN,
      oldValue: lastApplied.newValue,
      newValue: lastApplied.oldValue,
      quote: 'redo',
    });
    setLastApplied(null);
  }

  async function stopDictation(): Promise<void> {
    const session = sessionRef.current;
    sessionRef.current = null;
    setListening(false);
    if (session === null) return;
    setTranscribing(true);
    try {
      await session.stop();
    } catch {
      setSpeechUnavailable(true);
    } finally {
      setTranscribing(false);
    }
  }

  async function toggleDictation(): Promise<void> {
    if (listening) {
      await stopDictation();
      return;
    }
    const session = await startNativeDictation({
      lang: dictateLang,
      onTranscript: (chunk) => {
        setAnswer((previous) => previous.trim() ? `${previous.trim()} ${chunk}` : chunk);
      },
      onError: () => {
        setListening(false);
        setSpeechUnavailable(true);
      },
    });
    if (session === null) {
      setSpeechUnavailable(true);
      return;
    }
    sessionRef.current = session;
    setSpeechUnavailable(false);
    setListening(true);
  }

  async function changeDictationLanguage(next: GapDictationLang): Promise<void> {
    setDictateLang(next);
    const session = sessionRef.current;
    if (!listening || session === null) return;
    setTranscribing(true);
    try {
      await session.changeLanguage(next);
    } catch {
      setSpeechUnavailable(true);
      await stopDictation();
    } finally {
      setTranscribing(false);
    }
  }

  return createElement(
    'section',
    { className: 'gap-fill-card', 'aria-labelledby': 'gap-fill-heading' },
    createElement('h2', { id: 'gap-fill-heading' }, copy['gapFillTitle']),
    lastApplied
      ? createElement(
          'div',
          { className: 'gap-readback', 'aria-live': 'polite' },
          createElement('span', null, lastApplied.summary),
          createElement(
            'button',
            { type: 'button', 'data-testid': 'gap-redo-button', onClick: handleRedo },
            copy['gapRedoButton'],
          ),
        )
      : null,
    nextGap
      ? createElement(
          'div',
          { className: 'gap-prompt', 'data-gap-key': findingKey(nextGap) },
          createElement('p', { className: 'gap-question-text' }, nextGap.gap_question ?? nextGap.message),
          createElement('label', { htmlFor: 'gap-answer-input' }, copy['gapAnswerLabel']),
          createElement(
            'div',
            { className: 'gap-input-row' },
            createElement('input', {
              id: 'gap-answer-input',
              type: 'text',
              value: answer,
              onChange: (event: { readonly target: { readonly value: string } }) => setAnswer(event.target.value),
            }),
            createElement(
              'select',
              {
                'aria-label': copy['dictateLangLabel'],
                value: dictateLang,
                onChange: (event: { readonly target: { readonly value: string } }) =>
                  void changeDictationLanguage(event.target.value === 'en-IN' ? 'en-IN' : 'hi-IN'),
              },
              createElement('option', { value: 'hi-IN' }, 'Hinglish / hi-IN'),
              createElement('option', { value: 'en-IN' }, 'English (India) / en-IN'),
            ),
            createElement(
              'button',
              {
                type: 'button',
                className: 'secondary-action',
                'data-testid': 'gap-mic-button',
                'aria-pressed': listening,
                disabled: transcribing,
                onClick: () => void toggleDictation(),
              },
              listening ? copy['dictateStop'] : copy['gapDictateStart'],
            ),
            createElement(
              'button',
              {
                type: 'button',
                className: 'primary-action',
                'data-testid': 'gap-apply-button',
                disabled: answer.trim().length === 0,
                onClick: handleApply,
              },
              copy['gapApplyButton'],
            ),
          ),
          listening
            ? createElement('p', { className: 'idle-hint', 'aria-live': 'polite' }, copy['dictateListening'])
            : null,
          transcribing
            ? createElement('p', { className: 'idle-hint', 'aria-live': 'polite' }, copy['dictateTranscribing'])
            : null,
          speechUnavailable
            ? createElement('p', { className: 'idle-hint', role: 'status' }, copy['dictateUnsupported'])
            : null,
          errorMsg ? createElement('p', { className: 'gap-error', role: 'alert' }, errorMsg) : null,
        )
      : null,
  );
}
