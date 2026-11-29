export interface ConversationLine {
  id: number;
  speaker: 'doctor' | 'assistant' | 'system';
  text: string;
  at?: number;
  updatedAt?: number;
}
export type CallDiagnostic = {at:number; event:'caption_final'; text:string} | {
  at: number;
  event: 'tool' | 'idle' | 'error' | 'closed' | 'reply' | 'resume' | 'speech';
  tool?: string;
  code?: string;
}
export interface SavedChat {
  id: string;
  startedAt: number;
  caseType: string | null;
  lines: ConversationLine[];
  diagnostics?: CallDiagnostic[];
}

// Finalized text grows monotonically; older retries must never replace a later snapshot.
export function chatRevision(chat: SavedChat): number {
  return chat.lines.reduce((n, line) => n + line.text.length + 1, chat.diagnostics?.length ?? 0);
}

const prefix = 'mlc.antara.chat.';

export function loadChats(storage: Storage): SavedChat[] {
  const chats: SavedChat[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(prefix)) continue;
    try {
      const c = JSON.parse(storage.getItem(key) ?? 'null');
      if (c && key === prefix + c.id && Number.isFinite(c.startedAt) && (c.caseType === null || typeof c.caseType === 'string')
        && Array.isArray(c.lines) && (c.lines.length || c.diagnostics?.length) && c.lines.every((line: ConversationLine) => line && typeof line.text === 'string'
          && Number.isInteger(line.id) && ['doctor','assistant','system'].includes(line.speaker))) chats.push(c);
    } catch { /* Older or incomplete entries should not prevent reading other conversations. */ }
  }
  return chats.sort((a,b) => b.startedAt - a.startedAt);
}

export function saveChat(storage: Storage, chat: SavedChat): void {
  if (chat.lines.length || chat.diagnostics?.length) storage.setItem(prefix + chat.id, JSON.stringify(chat));
}
