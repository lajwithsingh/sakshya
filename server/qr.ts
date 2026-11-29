import { randomBytes } from 'node:crypto';

import type { AllegedHistory } from '../src/engine/rules.ts';

export const QR_TTL_MS = 30 * 60 * 1000;

interface QrSession {
  readonly token: string;
  readonly expiresAt: number;
  used: boolean;
  history: AllegedHistory | null;
}

export interface QrStore {
  readonly create: (now?: number) => { readonly token: string; readonly expiresAt: number };
  readonly status: (token: string, now?: number) => { readonly valid: boolean; readonly reason?: 'not_found' | 'expired' | 'used' };
  readonly submit: (token: string, history: AllegedHistory, now?: number) => { readonly ok: boolean; readonly reason?: 'not_found' | 'expired' | 'used' | 'invalid' };
  readonly getHistory: (token: string) => AllegedHistory | null;
}

export function createQrStore(): QrStore {
  const sessions = new Map<string, QrSession>();

  return {
    create(now = Date.now()) {
      const token = randomBytes(16).toString('hex');
      const expiresAt = now + QR_TTL_MS;
      sessions.set(token, { token, expiresAt, used: false, history: null });
      return { token, expiresAt };
    },

    status(token, now = Date.now()) {
      const session = sessions.get(token);
      if (!session) return { valid: false, reason: 'not_found' };
      if (now > session.expiresAt) return { valid: false, reason: 'expired' };
      if (session.used) return { valid: false, reason: 'used' };
      return { valid: true };
    },

    submit(token, history, now = Date.now()) {
      const session = sessions.get(token);
      if (!session) return { ok: false, reason: 'not_found' };
      if (now > session.expiresAt) return { ok: false, reason: 'expired' };
      if (session.used) return { ok: false, reason: 'used' };
      if (
        !history.text_original ||
        history.text_original.trim().length === 0 ||
        !history.informant_name ||
        history.informant_name.trim().length === 0 ||
        !history.informant_relation ||
        history.informant_relation.trim().length === 0 ||
        history.readback_confirmed !== true
      ) {
        return { ok: false, reason: 'invalid' };
      }
      session.used = true;
      session.history = {
        text_original: history.text_original.trim(),
        language: history.language ?? 'hi-IN',
        text_en: history.text_en ?? null,
        informant_name: history.informant_name.trim(),
        informant_relation: history.informant_relation.trim(),
        readback_confirmed: true,
      };
      return { ok: true };
    },

    getHistory(token) {
      return sessions.get(token)?.history ?? null;
    },
  };
}
