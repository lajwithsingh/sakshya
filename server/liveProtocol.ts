export interface LiveToolCall {
  readonly id: string;
  readonly name: string;
  readonly args: Readonly<Record<string, unknown>>;
}

export function parseVertexToolCalls(payload: string): LiveToolCall[] {
  let parsed: unknown;
  try { parsed = JSON.parse(payload) as unknown; } catch { return []; }
  const root = asRecord(parsed);
  const toolCall = asRecord(root?.['toolCall'] ?? root?.['tool_call']);
  const calls = toolCall?.['functionCalls'] ?? toolCall?.['function_calls'];
  if (!Array.isArray(calls)) return [];
  return calls.flatMap((value) => {
    const call = asRecord(value);
    const id = call?.['id'];
    const name = call?.['name'];
    const args = asRecord(call?.['args']);
    return typeof id === 'string' && typeof name === 'string' && args !== null ? [{ id, name, args }] : [];
  });
}

export function buildTextTurn(text: string) {
  return { realtime_input: { text: text.trim() } } as const;
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}
