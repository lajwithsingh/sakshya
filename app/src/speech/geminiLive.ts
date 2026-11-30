import {displayReplyCaption} from '../storage/transcript.ts';
import { workspace } from '../data/workspace.ts';
import { createWorkspaceControls } from './workspaceControls.ts';
import type { WorkspaceContext } from '../../../src/workspaceContext.ts';
export type GeminiLiveState = 'connecting' | 'listening' | 'processing' | 'closed';

export interface GeminiLiveSession {
  updateContext(context: WorkspaceContext): void;
  setMuted(muted: boolean): Promise<boolean>;
  sendText(text: string): void;
  stop(): Promise<void>;
}

export interface WorkspaceToolResult {
  readonly name: string;
  readonly ok: boolean;
  readonly code: string;
  readonly output: Readonly<Record<string, unknown>>;
}

export type VoiceWorkspacePhase = 'ready' | 'confirm_patient' | 'patient_confirmed' | 'capture' | 'final_review' | 'complete';

export interface CaseFact { path: string; label: string; value: unknown }

export interface VoiceWorkspaceState {
  readonly caseRef: string | null;
  readonly facts: readonly CaseFact[];
  readonly phase: VoiceWorkspacePhase;
  readonly patientConfirmed: boolean;
  readonly priorActivityCount: number;
  readonly caseType: string | null;
  readonly caseStatus: string | null;
  readonly missingCount: number | null;
  readonly nextQuestion: string | null;
  readonly committedUpdates: number;
  readonly finalConfirmationPending: boolean;
  readonly reportReady: boolean;
  readonly reportHtml: string | null;
}

export function createVoiceWorkspaceState(): VoiceWorkspaceState {
  return {
    phase: 'ready', caseRef: null, facts: [], patientConfirmed: false, priorActivityCount: 0, caseType: null,
    caseStatus: null, missingCount: null, nextQuestion: null, committedUpdates: 0,
    finalConfirmationPending: false, reportReady: false, reportHtml: null,
  };
}

function outputArray(output: Readonly<Record<string, unknown>>, key: string): unknown[] {
  return Array.isArray(output[key]) ? output[key] : [];
}

export function applyWorkspaceToolResult(
  state: VoiceWorkspaceState,
  result: WorkspaceToolResult,
): VoiceWorkspaceState {
  if (!result.ok) return state;
  const ref = result.output['case_ref'];
  if (typeof ref === 'string') {
    if (ref !== state.caseRef) state = { ...createVoiceWorkspaceState(), caseRef: ref, patientConfirmed: true };
    const snapshot = result.output['facts'];
    if (Array.isArray(snapshot)) state = { ...state, facts: snapshot.filter((f): f is CaseFact =>
      f && typeof f.path === 'string' && typeof f.label === 'string' && f.value != null) };
  }
  if (result.name === 'search_patients') {
    return outputArray(result.output, 'matches').length > 0 ? { ...state, phase: 'confirm_patient' } : state;
  }
  if (result.name === 'get_patient_summary') {
    const count = result.output['activity_count'];
    return {
      ...createVoiceWorkspaceState(),
      phase: 'patient_confirmed',
      patientConfirmed: true,
      priorActivityCount: typeof count === 'number' ? count : 0,
    };
  }
  if (result.name === 'get_case' || result.name === 'create_case') {
    return {
      ...state,
      phase: 'capture',
      patientConfirmed: true,
      caseType: typeof result.output['case_type'] === 'string' ? result.output['case_type'] : null,
      caseStatus: typeof result.output['status'] === 'string' ? result.output['status'] : null,
    };
  }
  if (result.name === 'get_case_gaps') {
    const gaps = outputArray(result.output, 'gaps') as Array<Record<string, unknown>>;
    return {
      ...state,
      phase: result.output['complete'] === true ? 'final_review' : 'capture',
      missingCount: gaps.length,
      nextQuestion: typeof gaps[0]?.['question'] === 'string' ? gaps[0]['question'] : null,
    };
  }
  if ((result.name === 'confirm_case_field' || result.name === 'save_reviewed_brief') && result.output['committed'] === true) {
    const gaps = outputArray(result.output, 'remaining_gaps') as Array<Record<string, unknown>>;
    return {
      ...state,
      phase: gaps.length === 0 ? 'final_review' : 'capture',
      missingCount: gaps.length,
      nextQuestion: typeof gaps[0]?.['question'] === 'string' ? gaps[0]['question'] : null,
      caseType: typeof result.output['case_type'] === 'string' ? result.output['case_type'] : state.caseType,
      committedUpdates: state.committedUpdates + (result.output['replayed'] ? 0 : result.name==='save_reviewed_brief' ? outputArray(result.output,'saved_fields').length : 1),
    };
  }
  if (result.name === 'generate_fixed_report' && typeof result.output['report_html'] === 'string') {
    return {
      ...state,
      phase: 'complete',
      finalConfirmationPending: false,
      reportReady: true,
      reportHtml: result.output['report_html'],
    };
  }
  return state;
}

export function applyFinalVoiceConfirmation(state: VoiceWorkspaceState, confirmed: boolean): VoiceWorkspaceState {
  return confirmed && state.phase === 'final_review' && state.missingCount === 0
    ? { ...state, finalConfirmationPending: true }
    : state;
}

export interface StartGeminiLiveOptions {
  readonly getContext?: () => WorkspaceContext;
  readonly initialText?: string;
  readonly onTurnEnd?: () => void;
  readonly onMicrophoneSamples?: (samples: Float32Array) => void;
  readonly onCaption?: (text:string)=>void;
  readonly onCaptionFinal?: (text:string)=>void;
  readonly onReplyStart?: ()=>void;
  readonly onReplyCheck?: ()=>void;
  readonly onTranscript: (text: string, final: boolean) => void;
  readonly onAssistantTranscript?: (text: string) => void;
  readonly onToolResult?: (result: WorkspaceToolResult) => void;
  readonly onIdleCheck?: () => void;
  readonly onState: (state: GeminiLiveState) => void;
  readonly onError: (code: string) => void;
  /** Antara asked to end the call; fired once her goodbye has finished playing. */
  readonly onEndRequested?: () => void;
}

interface BrowserLiveEvent {
  readonly id?:string;
  readonly args?:Readonly<Record<string,unknown>>;
  readonly type: string;
  readonly text?: string;
  readonly final?: boolean;
  readonly data?: string;
  readonly mimeType?: string;
  readonly code?: string;
  readonly name?: string;
  readonly ok?: boolean;
  readonly output?: Readonly<Record<string, unknown>>;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 32_768;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export function floatTo16KhzPcmBase64(samples: Float32Array, sourceRate: number): string {
  if (!Number.isFinite(sourceRate) || sourceRate < 16_000) {
    throw new RangeError('Audio sample rate must be at least 16 kHz');
  }
  const ratio = sourceRate / 16_000;
  const outputLength = Math.max(1, Math.floor(samples.length / ratio));
  const buffer = new ArrayBuffer(outputLength * 2);
  const view = new DataView(buffer);
  for (let outputIndex = 0; outputIndex < outputLength; outputIndex += 1) {
    const start = Math.floor(outputIndex * ratio);
    const end = Math.min(samples.length, Math.floor((outputIndex + 1) * ratio));
    let sum = 0;
    for (let sourceIndex = start; sourceIndex < end; sourceIndex += 1) {
      sum += samples[sourceIndex] ?? 0;
    }
    const average = sum / Math.max(1, end - start);
    const clamped = Math.max(-1, Math.min(1, average));
    const pcm = clamped < 0 ? Math.round(clamped * 32_768) : Math.round(clamped * 32_767);
    view.setInt16(outputIndex * 2, pcm, true);
  }
  return bytesToBase64(new Uint8Array(buffer));
}

function liveSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/live`;
}

function parseEvent(value: unknown): BrowserLiveEvent | null {
  if (typeof value !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(value) as unknown;
    return parsed !== null && typeof parsed === 'object'
      ? parsed as BrowserLiveEvent
      : null;
  } catch {
    return null;
  }
}

function decodePcm16(base64: string): Float32Array {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const view = new DataView(buffer);
  const output = new Float32Array(Math.floor(binary.length / 2));
  for (let index = 0; index < output.length; index += 1) {
    output[index] = view.getInt16(index * 2, true) / 32_768;
  }
  return output;
}

class LiveAudioPlayer {
  private readonly active = new Set<AudioBufferSourceNode>();
  private readonly context: AudioContext;
  private nextStart = 0;

  constructor(context: AudioContext) {
    this.context = context;
  }

  play(base64: string): void {
    const samples = decodePcm16(base64);
    if (samples.length === 0) return;
    const buffer = this.context.createBuffer(1, samples.length, 24_000);
    buffer.getChannelData(0).set(samples);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);
    const startAt = Math.max(this.context.currentTime, this.nextStart);
    this.nextStart = startAt + buffer.duration;
    this.active.add(source);
    source.onended = () => this.active.delete(source);
    source.start(startAt);
  }

  /** Milliseconds of queued speech still to play. */
  remaining(): number {
    return Math.max(0, (this.nextStart - this.context.currentTime) * 1000);
  }

  interrupt(): void {
    for (const source of this.active) {
      try {
        source.stop();
      } catch {
        // A source that already ended needs no further cleanup.
      }
    }
    this.active.clear();
    this.nextStart = this.context.currentTime;
  }
}

export async function startGeminiLive(
  options: StartGeminiLiveOptions,
): Promise<GeminiLiveSession | null> {
  if (
    typeof window === 'undefined' ||
    (!options.initialText && navigator.mediaDevices === undefined) ||
    typeof WebSocket === 'undefined' ||
    typeof AudioContext === 'undefined'
  ) {
    options.onError('unsupported');
    return null;
  }

  let stream: MediaStream | null = null;
  const capture = () => navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  try {
    if (!options.initialText) stream = await capture();
  } catch {
    options.onError('microphone_denied');
    return null;
  }

  const audioContext = new AudioContext();
  await audioContext.resume();
  let source = stream ? audioContext.createMediaStreamSource(stream) : null;
  const processor = audioContext.createScriptProcessor(4096, 1, 1);
  const mutedOutput = audioContext.createGain();
  mutedOutput.gain.value = 0;
  processor.connect(mutedOutput);
  mutedOutput.connect(audioContext.destination);
  const player = new LiveAudioPlayer(audioContext);
  const url=new URL(liveSocketUrl());
  if(options.initialText)url.searchParams.set('mode','text');
  if(workspace.session)url.searchParams.set('session',workspace.session);
  const socket = new WebSocket(url);
  const priorEntries=new WeakMap<Element,string>();
  let reviewTimer:ReturnType<typeof setTimeout>|undefined;
  function reviewAfterTyping(event:Event){
    clearTimeout(reviewTimer);
    if(!event.isTrusted || !(event.target instanceof HTMLElement))return;
    const input=event.target;
    reviewTimer=setTimeout(()=>{
      if(input.isConnected && input.closest('[data-conflict="true"]'))reviewManualEntry(event);
    },650);
  }
  function rememberEntry(event:FocusEvent):void{
    const input=event.target;
    if((input instanceof HTMLInputElement||input instanceof HTMLTextAreaElement||input instanceof HTMLSelectElement)&&input.closest('[data-clinical-path]')){
      priorEntries.set(input,input.value.slice(0,8000));
    }
  }
  function reviewManualEntry(event:Event):void{
    const input=event.target;
    if(!event.isTrusted || !ready || closedByClient || socket.readyState!==WebSocket.OPEN)return;
    if(!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement || input instanceof HTMLSelectElement))return;
    const wrapper=input.closest<HTMLElement>('[data-clinical-path]');
    const path=wrapper?.dataset['clinicalPath'];
    if(!path)return;
    const column=input.closest('label')?.childNodes[0]?.textContent?.trim().slice(0,120);
    const value=input.value.slice(0,8000);
    const previous=priorEntries.get(input);
    if(previous===value)return;
    priorEntries.set(input,value);
    const row=input.closest('.form-row')?.querySelector('header strong')?.textContent?.trim()??'';
    // Wait for the form to re-render so its plausibility warning for the new value is available.
    setTimeout(()=>{
      if(closedByClient || socket.readyState!==WebSocket.OPEN)return;
      if(!wrapper?.isConnected || !wrapper.getClientRects().length)return;
      const conflict=wrapper.closest<HTMLElement>('[data-conflict="true"]');
      const warning=wrapper.closest<HTMLElement>('.clinical-entry')?.dataset['warning']?.slice(0,300);
      if(!warning && !conflict)return;
      socket.send(JSON.stringify({type:'manual_field_review',path,column:[row,column].filter(Boolean).join(' · '),value,previous,dictated:conflict?.dataset['dictated'],...(warning?{warning}:{})}));
    },60);
  }
  document.addEventListener('focusin',rememberEntry,true);
  document.addEventListener('input',reviewAfterTyping,true);
  document.addEventListener('change',reviewManualEntry,true);
  const useControl=createWorkspaceControls();
  let ready = false;
  function sendContext(context=options.getContext?.()){
    if(!ready || !context || socket.readyState!==WebSocket.OPEN)return;
    const form=document.querySelector<HTMLElement>('#workspace-root form[data-voice-section]');
    const visibleFieldPaths=form?Array.from(form.querySelectorAll<HTMLElement>('[data-clinical-path]'))
      .filter(group=>Array.from(group.querySelectorAll('input:enabled,select:enabled,textarea:enabled')).some(input=>input.getClientRects().length))
      .map(group=>group.dataset['clinicalPath']):[];
    const draft=form?.querySelector<HTMLElement>('[data-draft-scope]')?.dataset;
    socket.send(JSON.stringify({type:'workspace_context',context:{...context,registrationSection:form?.dataset['voiceSection'],visibleFieldPaths,draftScope:draft?.['draftScope'],draftKind:draft?.['caseKind']}}));
  }
  const sectionChanged=()=>sendContext();
  document.addEventListener('antara-form-section',sectionChanged);
  let responseAudioStarted = false;
  let replyCaption='';
  let practitionerHasFloor=true;
  let lastAudioAt = 0;
  let endRequested = false;
  let closedByClient = false;
  let reportedError = false;
  let cleanedUp = false;
  function reportError(code: string): void {
    if (closedByClient || reportedError) return;
    reportedError = true;
    options.onError(code);
  }

  options.onState('connecting');
  processor.onaudioprocess = (event) => {
    if (!ready || socket.readyState !== WebSocket.OPEN || !stream?.getAudioTracks().some(track=>track.enabled)) return;
    const samples = event.inputBuffer.getChannelData(0);
    options.onMicrophoneSamples?.(samples);
    const data = floatTo16KhzPcmBase64(samples, audioContext.sampleRate);
    socket.send(JSON.stringify({ type: 'audio', data }));
  };

  socket.onmessage = async (message) => {
    const event = parseEvent(message.data);
    if (event === null) return;
    if(event.type==='workspace_control' && event.id && event.name && event.args && ready && !closedByClient){
      let result;
      try{result=await useControl(event.name,event.args);}catch{result={ok:false,code:'PAGE_CONTROL_UNAVAILABLE'};}
      if(socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'control_reply',id:event.id,result}));
      return;
    }
    if (event.type === 'end_call') {
      // Let the goodbye finish: wait until queued speech has played and no new audio has arrived for a moment.
      if (endRequested) return;
      endRequested = true;
      const startedAt = Date.now();
      const check = (): void => {
        if (closedByClient || cleanedUp) return;
        const settled = player.remaining() === 0 && Date.now() - lastAudioAt > 1200;
        if (settled || Date.now() - startedAt > 10_000) options.onEndRequested?.();
        else setTimeout(check, 250);
      };
      setTimeout(check, 400);
      return;
    }
    if (event.type==='reply_check') { options.onReplyCheck?.(); return; }
    if (event.type==='caption_final' && typeof event.text==='string') { if(practitionerHasFloor || (!responseAudioStarted && player.remaining()===0))options.onCaptionFinal?.(event.text); return; }
    if (event.type === 'caption' && typeof event.text==='string') { if(practitionerHasFloor || (!responseAudioStarted && player.remaining()===0))options.onCaption?.(event.text); return; }
    if (event.type === 'idle_check') { options.onIdleCheck?.(); return; }
    if (event.type === 'ready') {
      ready = true;
      sendContext();
      source?.connect(processor);
      if (options.initialText) socket.send(JSON.stringify({ type: 'text', text: options.initialText }));
      options.onState('listening');
      return;
    }
    if (event.type === 'input_transcript' && typeof event.text === 'string') {
      options.onState('listening');
      practitionerHasFloor=true;
      options.onTranscript(event.text, event.final === true);
      return;
    }
    if (event.type === 'output_transcript' && typeof event.text === 'string') {
      practitionerHasFloor=false;
      replyCaption+=event.text;
      const caption=displayReplyCaption(replyCaption);
      if(caption)options.onAssistantTranscript?.(caption);
      return;
    }
    if (event.type === 'audio' && typeof event.data === 'string') {
      practitionerHasFloor=false;
      lastAudioAt = Date.now();
      options.onState('processing');
      player.play(event.data);
      if (!responseAudioStarted) options.onReplyStart?.();
      responseAudioStarted = true;
      return;
    }
    if (event.type === 'interrupted') {
      responseAudioStarted = false;
      practitionerHasFloor=true;
      replyCaption='';
      player.interrupt();
      options.onTurnEnd?.();
      return;
    }
    if (event.type === 'turn_complete') {
      replyCaption='';
      responseAudioStarted = false;
      options.onTurnEnd?.();
      options.onState(ready ? 'listening' : 'processing');
      return;
    }
    if (event.type === 'tool_result' && typeof event.name === 'string' && typeof event.ok === 'boolean') {
      options.onToolResult?.({
        name: event.name,
        ok: event.ok,
        code: event.code ?? 'UNKNOWN',
        output: event.output ?? {},
      });
      return;
    }
    if (event.type === 'error') reportError(event.code ?? 'live_error');
  };
  socket.onerror = () => reportError('connection_failed');
  socket.onclose = () => {
    ready = false;
    options.onState('closed');
    reportError('connection_closed');
    void cleanup();
  };

  async function cleanup(): Promise<void> {
    document.removeEventListener('antara-form-section',sectionChanged);
    document.removeEventListener('focusin',rememberEntry,true);
    clearTimeout(reviewTimer);
    document.removeEventListener('input',reviewAfterTyping,true);
    document.removeEventListener('change',reviewManualEntry,true);
    if (cleanedUp) return;
    cleanedUp = true;
    player.interrupt();
    source?.disconnect();
    processor.disconnect();
    mutedOutput.disconnect();
    for (const track of stream?.getTracks() ?? []) track.stop();
    await audioContext.close();
  }

  return {
    updateContext(context) {
      sendContext(context);
    },
    async setMuted(muted): Promise<boolean> {
      if (!ready || cleanedUp) return false;
      if (!stream && !muted) {
        let next: MediaStream;
        try { next = await capture(); } catch { options.onError('microphone_denied'); return false; }
        if (cleanedUp || !ready) { next.getTracks().forEach(track => track.stop()); return false; }
        stream = next;
        source = audioContext.createMediaStreamSource(stream);
        source.connect(processor);
      }
      for (const track of stream?.getAudioTracks() ?? []) track.enabled = !muted;
      if (muted && socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify({type:'audio_end'}));
      return true;
    },
    sendText(text: string): void {
      const trimmed = text.trim();
      if (trimmed.length > 0 && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'text', text: trimmed }));
      }
    },
    async stop(): Promise<void> {
      if (closedByClient || cleanedUp) return;
      closedByClient = true;
      ready = false;
      options.onState('processing');
      source?.disconnect();
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'audio_end' }));
        await new Promise((resolve) => setTimeout(resolve, 1200));
        socket.close(1000, 'Doctor ended dictation');
      } else if (socket.readyState === WebSocket.CONNECTING) {
        socket.close();
      }
      await cleanup(); // The socket close event marks the end of this call once.
    },
  };
}
