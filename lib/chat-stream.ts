// Same pattern as EMBEDDED_START in lib/clarify-response.ts (kept import-free: tests load
// this file standalone).
function embeddedClarifyStart(text: string): number {
  const match = /(?:```(?:json)?\s*)?\{\s*"type"\s*:\s*"clarify"/i.exec(text);
  return match ? match.index : -1;
}

export const CONTROL_MARKERS = ['\n___DIAGNOSIS___', '\n___CLARIFY___', '\n___COST___', '\n___SOURCES___', '\n___ERROR___'] as const;

export function firstControlMarker(text: string): number {
  const positions = CONTROL_MARKERS.map(marker => text.indexOf(marker)).filter(position => position >= 0);
  return positions.length ? Math.min(...positions) : -1;
}

export function visibleStreamText(text: string): string {
  const marker = firstControlMarker(text);
  const visible = marker >= 0 ? text.slice(0, marker) : text;
  // A clarify card wrapped in prose arrives as raw JSON first; never show it mid-stream.
  const card = embeddedClarifyStart(visible);
  if (card >= 0) return visible.slice(0, card).trimEnd();
  // The card may still be arriving: hide a trailing partial start such as `{"ty` or "```js".
  // Try the earliest candidate first so an opening fence is hidden together with its brace.
  // A fence starts after whitespace; a closing inline-code backtick (`x`) does not.
  const fence = /(^|\s)(`+[^`]*)$/.exec(visible);
  const fenceStart = fence ? fence.index + fence[1].length : -1;
  const candidates = [fenceStart, visible.lastIndexOf('{')].filter(i => i >= 0).sort((a, b) => a - b);
  for (const tail of candidates) {
    const pending = visible.slice(tail).replace(/\s+/g, '');
    if (['{"type":"clarify"', '```json{"type":"clarify"', '```{"type":"clarify"'].some(start => start.startsWith(pending))) {
      return visible.slice(0, tail).trimEnd();
    }
  }
  return visible;
}

export function hasCompleteStream(text: string): boolean {
  return text.includes('\n___COST___') && !text.includes('\n___ERROR___');
}

function markerPayload(text: string, marker: typeof CONTROL_MARKERS[number]): any {
  const start = text.indexOf(marker);
  if (start < 0) return undefined;
  const rest = text.slice(start + marker.length);
  const next = firstControlMarker(rest);
  try { return JSON.parse(next < 0 ? rest : rest.slice(0, next)); } catch { return undefined; }
}

/** A reported charge is meaningful even when the response did not complete. */
export function streamCostUsd(text: string): number | undefined {
  const cost = markerPayload(text, '\n___COST___')?.costUsd;
  return typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : undefined;
}

/** Knowledge-base source names the server supplied to the model for this answer. */
export function streamSources(text: string): string[] | undefined {
  const sources = markerPayload(text, '\n___SOURCES___');
  if (!Array.isArray(sources)) return undefined;
  const names = sources.filter((value): value is string => typeof value === 'string' && !!value.trim());
  return names.length ? names : undefined;
}

export function streamHistoryTrimmed(text: string): boolean {
  return markerPayload(text, '\n___COST___')?.historyTrimmed === true;
}

export function isIncompleteReply(text: string): boolean {
  return markerPayload(text, '\n___ERROR___')?.error === 'response_incomplete';
}

export function requireStreamBody(response: { ok: boolean; body: ReadableStream<Uint8Array> | null }): ReadableStream<Uint8Array> {
  if (!response.ok) throw new Error('Chat request failed');
  if (!response.body) throw new Error('Empty response body');
  return response.body;
}

/** Reads the browser response stream without interpreting provider content. */
export async function readChatStream(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  onChunk: (text: string) => void,
): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  while (true) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    onChunk(text);
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  }
  text += decoder.decode();
  return text;
}
