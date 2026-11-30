import { chatRevision, loadChats, type SavedChat } from './chats.ts';
import { workspaceFetch } from '../data/workspace.ts';

export function mergeChats(...lists: SavedChat[][]): SavedChat[] {
  const merged = new Map<string,SavedChat>();
  for (const chat of lists.flat()) {
    const existing = merged.get(chat.id);
    if (!existing || chatRevision(existing) < chatRevision(chat)) merged.set(chat.id,chat);
  }
  return [...merged.values()].sort((a,b)=>b.startedAt-a.startedAt);
}

// Coalesce growing turns. A failed save stays queued, including the last turn of a call.
export function createChatSync(onError: (failed: boolean)=>void) {
  const pending = new Map<string,SavedChat>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writing = false;
  let stopped = false;
  function schedule(delay: number) {
    if (!stopped && !timer && !writing && pending.size) timer = setTimeout(flush,delay);
  }
  async function flush() {
    timer = undefined;
    writing = true;
    let failed = false;
    for (const chat of [...pending.values()]) {
      if (stopped) break;
      try {
        const response = await workspaceFetch('/api/v1/chats/'+chat.id,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(chat)});
        if (!response.ok) throw new Error('Archive unavailable');
        if (pending.get(chat.id)===chat) pending.delete(chat.id);
      } catch { failed = true; }
    }
    writing = false;
    if (!stopped) onError(failed);
    schedule(failed ? 10000 : 400);
  }
  function enqueue(chat: SavedChat) {
    const old = pending.get(chat.id);
    if (!old || chatRevision(old) <= chatRevision(chat)) pending.set(chat.id,chat);
    schedule(400);
  }
  return {
    enqueue,
    async restore(onLoad: (chats: SavedChat[])=>void) {
      try {
        const response = await workspaceFetch('/api/v1/chats',{cache:'no-store'});
        if (!response.ok) throw new Error('Archive unavailable');
        const {data,importLocal} = await response.json() as {data:SavedChat[];importLocal:boolean};
        if (stopped) return;
        onLoad(data);
        if (importLocal) {
          const revisions = new Map(data.map(chat=>[chat.id,chatRevision(chat)]));
          for (const chat of loadChats(localStorage)) if ((revisions.get(chat.id)??-1)<chatRevision(chat)) enqueue(chat);
        }
        onError(false);
      } catch { if (!stopped) onError(true); }
    },
    stop() { stopped=true; clearTimeout(timer); },
  };
}
