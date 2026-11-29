function words(value: string): string[] {
  return value.trim().split(/\s+/).filter(Boolean);
}

function comparable(value: string): string {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

export function mergeTranscriptChunk(current: string, incoming: string): string {
  const left = words(current);
  const right = words(incoming);
  if (right.length === 0) return current.trim();
  if (left.length === 0) return incoming.trim();
  const limit = Math.min(left.length, right.length);
  for (let size = limit; size > 0; size -= 1) {
    const suffix = left.slice(-size).map(comparable);
    const prefix = right.slice(0, size).map(comparable);
    if (suffix.every((word, index) => word === prefix[index])) {
      if (size === left.length) return right.join(' ');
      return [...left, ...right.slice(size)].join(' ');
    }
  }
  return [...left, ...right].join(' ');
}
