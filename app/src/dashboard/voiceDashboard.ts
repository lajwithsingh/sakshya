import type {
  GeminiLiveState,
  VoiceWorkspaceState,
} from '../speech/geminiLive.ts';

export type DashboardStepId = 'patient' | 'history' | 'capture' | 'gaps' | 'review';
export type DashboardStepState = 'complete' | 'active' | 'pending';
export type DashboardConnection = 'offline' | 'connecting' | 'live' | 'working';

export interface DashboardStep {
  readonly id: DashboardStepId;
  readonly state: DashboardStepState;
}

export interface DashboardView {
  readonly workspace: VoiceWorkspaceState;
  readonly connection: DashboardConnection;
  readonly activeStep: DashboardStepId | null;
  readonly steps: readonly DashboardStep[];
}

const stepOrder: readonly DashboardStepId[] = ['patient', 'history', 'capture', 'gaps', 'review'];

function connectionFor(state: GeminiLiveState): DashboardConnection {
  if (state === 'connecting') return 'connecting';
  if (state === 'listening') return 'live';
  if (state === 'processing') return 'working';
  return 'offline';
}

function activeStepFor(workspace: VoiceWorkspaceState): DashboardStepId | null {
  if (workspace.phase === 'complete') return null;
  if (workspace.phase === 'final_review') return 'review';
  if (workspace.phase === 'capture') {
    if (workspace.missingCount === 0) return 'review';
    if (workspace.missingCount !== null) return 'gaps';
    return 'capture';
  }
  if (workspace.phase === 'patient_confirmed') return 'history';
  return 'patient';
}

export function buildDashboardView(
  workspace: VoiceWorkspaceState,
  voiceState: GeminiLiveState,
): DashboardView {
  const activeStep = activeStepFor(workspace);
  const activeIndex = activeStep === null ? stepOrder.length : stepOrder.indexOf(activeStep);
  const steps = stepOrder.map((id, index): DashboardStep => ({
    id,
    state: index < activeIndex ? 'complete' : index === activeIndex ? 'active' : 'pending',
  }));
  return { workspace, connection: connectionFor(voiceState), activeStep, steps };
}
