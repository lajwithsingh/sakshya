import type { SavedChat } from '../storage/chats.ts';

interface Props {
  chats: SavedChat[];
  selectedId: string;
  select: (id: string) => void;
  copy: Record<string,string>;
}

export function ChatHistory({ chats, selectedId, select, copy }: Props) {
  const selected = chats.find(chat => chat.id === selectedId);
  const date = (time: number) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(time);
  const title = (chat: SavedChat) => chat.lines.find(line => line.speaker === 'doctor')?.text ?? copy['chatView'];
  return <section className="chat-history" aria-label={copy['savedChats']}>
    {selected ? <>
      <button type="button" className="history-back" onClick={() => select('')}>← {copy['savedChats']}</button>
      <h2>{title(selected)}</h2><small>{date(selected.startedAt)}</small>
      <div className="saved-turns">{selected.lines.map(line => <p key={line.id} className={'conversation-line speaker-' + line.speaker}>
        <b>{copy['callSpeaker_' + line.speaker]}</b><span>{line.text}</span></p>)}</div>
    </> : <>
      <p className="directory-intro">{copy['chatLocalNotice']}</p>
      {chats.length ? <ul>{chats.map(chat => <li key={chat.id}><button type="button" onClick={() => select(chat.id)}>
        <span><strong>{title(chat)}</strong><small>{date(chat.startedAt)} · {chat.caseType?.replaceAll('_', ' ') ?? copy['generalConversation']}</small></span>
        <span aria-hidden="true">›</span></button></li>)}</ul> : <p>{copy['noSavedChats']}</p>}
    </>}
  </section>;
}
