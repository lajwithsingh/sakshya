function serializeString(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    if (ch === 0x08) { out += '\\b'; continue; }
    if (ch === 0x09) { out += '\\t'; continue; }
    if (ch === 0x0a) { out += '\\n'; continue; }
    if (ch === 0x0c) { out += '\\f'; continue; }
    if (ch === 0x0d) { out += '\\r'; continue; }
    if (ch === 0x22) { out += '\\"'; continue; }
    if (ch === 0x5c) { out += '\\\\'; continue; }
    if (ch < 0x20) {
      out += '\\u' + ch.toString(16).padStart(4, '0');
      continue;
    }
    out += s[i]!;
  }
  return out + '"';
}

function serializeValue(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('JCS: NaN / Infinity not allowed');
    // ES Number.toString already matches RFC 8785 §3.2.2.3 (IEEE 754 shortest).
    return Object.is(value, -0) ? '0' : String(value);
  }
  if (typeof value === 'string') return serializeString(value);
  if (Array.isArray(value)) {
    return '[' + value.map((v) => serializeValue(v)).join(',') + ']';
  }
  if (typeof value === 'object') {
    // Sort keys by UTF-16 code-unit order (which is what < does for strings in JS).
    const keys = Object.keys(value as Record<string, unknown>).sort();
    const entries = keys
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => serializeString(k) + ':' + serializeValue((value as Record<string, unknown>)[k]));
    return '{' + entries.join(',') + '}';
  }
  throw new Error(`JCS: unsupported type ${typeof value}`);
}

/** Serialise a value to RFC 8785 (JCS) canonical JSON. */
export function canonicalize(value: unknown): string {
  return serializeValue(value);
}
