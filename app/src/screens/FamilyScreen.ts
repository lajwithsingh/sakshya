import { createElement, useEffect, useRef, useState } from 'react';

import {
  startNativeDictation,
  type NativeDictationSession,
} from '../speech/nativeRecorder.ts';

export interface FamilyLanguageOption {
  readonly code: string;
  readonly nativeLabel: string;
  readonly notice: string;
}

export const FAMILY_LANGUAGES: readonly FamilyLanguageOption[] = [
  {
    code: 'hi-IN',
    nativeLabel: 'हिन्दी',
    notice: 'सूचना: यह आवाज़ केवल डॉक्टर को घटना का विवरण देने के लिए है। Google Cloud Speech-to-Text ऑडियो को प्रोसेस करता है। केवल सिंथेटिक डेमो डेटा बोलें।',
  },
  {
    code: 'en-IN',
    nativeLabel: 'English',
    notice: 'Notice: Your words are recorded only as alleged history for the doctor. Google Cloud Speech-to-Text processes the audio.',
  },
  {
    code: 'ta-IN',
    nativeLabel: 'தமிழ்',
    notice: 'அறிவிப்பு: உங்கள் விவரம் மருத்துவருக்காக மட்டுமே பதிவு செய்யப்படுகிறது. Google Cloud Speech-to-Text ஆடியோவை செயலாக்கும். செயற்கை டெமோ தரவு மட்டும்.',
  },
  {
    code: 'bn-IN',
    nativeLabel: 'বাংলা',
    notice: 'বিজ্ঞপ্তি: আপনার বিবরণ শুধুমাত্র ডাক্তারের জন্য নথিভুক্ত করা হচ্ছে। Google Cloud Speech-to-Text অডিও প্রক্রিয়া করে। শুধুমাত্র সিন্থেটিক ডেমো ডেটা ব্যবহার করুন।',
  },
  {
    code: 'mr-IN',
    nativeLabel: 'मराठी',
    notice: 'सूचना: तुमचे कथन केवळ डॉक्टरांसाठी नोंदवले जात आहे. Google Cloud Speech-to-Text ऑडिओ प्रक्रिया करते. फक्त सिंथेटिक डेमो डेटा वापरा.',
  },
  {
    code: 'te-IN',
    nativeLabel: 'తెలుగు',
    notice: 'గమనిక: మీ వివరణ డాక్టర్ కోసం మాత్రమే నమోదు చేయబడుతుంది. Google Cloud Speech-to-Text ఆడియోను ప్రాసెస్ చేస్తుంది. సింథటిక్ డెమో డేటా మాత్రమే.',
  },
];

export interface FamilyScreenProps {
  readonly token: string;
  readonly copy: Record<string, string>;
  readonly onSubmitted?: () => void;
}

export function FamilyScreen({ token, copy, onSubmitted }: FamilyScreenProps) {
  const sessionRef = useRef<NativeDictationSession | null>(null);
  const [selectedLang, setSelectedLang] = useState<FamilyLanguageOption>(FAMILY_LANGUAGES[0]!);
  const [transcript, setTranscript] = useState<string>('');
  const [informantName, setInformantName] = useState<string>('');
  const [informantRelation, setInformantRelation] = useState<string>('');
  const [recording, setRecording] = useState<boolean>(false);
  const [transcribing, setTranscribing] = useState<boolean>(false);
  const [speechUnavailable, setSpeechUnavailable] = useState<boolean>(false);
  const [confirmed, setConfirmed] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => () => { void sessionRef.current?.stop(); }, []);

  async function stopRecording(): Promise<void> {
    const session = sessionRef.current;
    sessionRef.current = null;
    setRecording(false);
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

  async function toggleRecord(): Promise<void> {
    if (recording) {
      await stopRecording();
      return;
    }
    const session = await startNativeDictation({
      lang: selectedLang.code,
      onTranscript: (chunk) => {
        setTranscript((prev) => (prev.trim() ? `${prev.trim()} ${chunk}` : chunk));
      },
      onError: () => {
        setRecording(false);
        setSpeechUnavailable(true);
      },
    });
    if (session === null) {
      setSpeechUnavailable(true);
      return;
    }
    sessionRef.current = session;
    setSpeechUnavailable(false);
    setRecording(true);
  }

  async function changeLanguage(lang: FamilyLanguageOption): Promise<void> {
    setSelectedLang(lang);
    const session = sessionRef.current;
    if (!recording || session === null) return;
    setTranscribing(true);
    try {
      await session.changeLanguage(lang.code);
      setSpeechUnavailable(false);
    } catch {
      setSpeechUnavailable(true);
      await stopRecording();
    } finally {
      setTranscribing(false);
    }
  }

  async function handleConfirm(): Promise<void> {
    if (!transcript.trim() || !informantName.trim() || !informantRelation.trim()) {
      setErrorMsg(copy['familyMissingFields'] ?? 'Please provide your name, relation, and what happened.');
      return;
    }
    setErrorMsg(null);
    try {
      const response = await fetch(`/api/qr/${encodeURIComponent(token)}/submit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          text_original: transcript.trim(),
          language: selectedLang.code,
          text_en: null,
          informant_name: informantName.trim(),
          informant_relation: informantRelation.trim(),
          readback_confirmed: true,
        }),
      });
      if (!response.ok) {
        setErrorMsg(copy['familySubmitError'] ?? 'This QR link has expired or already been used.');
        return;
      }
      setConfirmed(true);
      onSubmitted?.();
    } catch {
      setErrorMsg(copy['familySubmitError'] ?? 'Could not send right now — please show your text to staff.');
    }
  }

  return createElement(
    'main',
    { className: 'family-layout' },
    createElement('h1', null, copy['familyTitle']),
    createElement(
      'div',
      { className: 'family-lang-grid', role: 'group', 'aria-label': copy['familyLangLabel'] },
      FAMILY_LANGUAGES.map((lang) =>
        createElement(
          'button',
          {
            key: lang.code,
            type: 'button',
            className: lang.code === selectedLang.code ? 'family-lang-btn active' : 'family-lang-btn',
            'aria-pressed': lang.code === selectedLang.code,
            'data-lang': lang.code,
            onClick: () => void changeLanguage(lang),
          },
          lang.nativeLabel,
        ),
      ),
    ),
    createElement(
      'p',
      { className: 'family-notice', 'data-testid': 'family-notice', lang: selectedLang.code },
      selectedLang.notice,
    ),
    createElement(
      'div',
      { className: 'family-controls' },
      createElement(
        'button',
        {
          type: 'button',
          className: 'primary-action family-touch-target',
          'data-testid': 'family-record-button',
          disabled: transcribing,
          onClick: () => void toggleRecord(),
        },
        recording ? copy['dictateStop'] : copy['familyRecordButton'],
      ),
      transcript.trim().length > 0
        ? createElement(
            'button',
            {
              type: 'button',
              className: 'family-touch-target',
              'data-testid': 'family-rerecord-button',
              disabled: transcribing,
              onClick: () => void (async () => {
                await stopRecording();
                setTranscript('');
              })(),
            },
            copy['familyRerecordButton'],
          )
        : null,
    ),
    speechUnavailable
      ? createElement('p', { className: 'idle-hint', role: 'status' }, copy['familySpeechUnavailable'])
      : null,
    transcribing
      ? createElement('p', { className: 'idle-hint', 'aria-live': 'polite' }, copy['dictateTranscribing'])
      : null,
    createElement('label', { htmlFor: 'family-transcript' }, copy['familyTranscriptLabel']),
    createElement('textarea', {
      id: 'family-transcript',
      rows: 5,
      value: transcript,
      onChange: (event: { readonly target: { readonly value: string } }) => setTranscript(event.target.value),
    }),
    createElement('label', { htmlFor: 'informant-name' }, copy['informantNameLabel']),
    createElement('input', {
      id: 'informant-name',
      type: 'text',
      className: 'family-touch-target',
      value: informantName,
      onChange: (event: { readonly target: { readonly value: string } }) => setInformantName(event.target.value),
    }),
    createElement('label', { htmlFor: 'informant-relation' }, copy['informantRelationLabel']),
    createElement('input', {
      id: 'informant-relation',
      type: 'text',
      className: 'family-touch-target',
      value: informantRelation,
      onChange: (event: { readonly target: { readonly value: string } }) => setInformantRelation(event.target.value),
    }),
    errorMsg ? createElement('p', { className: 'gap-error', role: 'alert' }, errorMsg) : null,
    confirmed
      ? createElement('p', { className: 'confirmed-badge', 'data-testid': 'family-confirmed' }, copy['familyConfirmed'])
      : createElement(
          'button',
          {
            type: 'button',
            className: 'primary-action family-touch-target',
            'data-testid': 'family-confirm-button',
            disabled: recording || transcribing,
            onClick: () => void handleConfirm(),
          },
          copy['familyConfirmButton'],
        ),
  );
}
