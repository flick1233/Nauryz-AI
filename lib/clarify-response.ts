export interface ClarifyResponse {
  title: string; intro: string; groups: { heading: string; itemsText: string }[];
  causesPreview: string[]; closing: string;
}

// Conservative opt-out: technical/format requests must retain their literal output.
// Inspect user messages only, never retrieved documents or model-generated examples.
export function preserveLiteralResponse(messages: { role: string; content: string }[]) {
  return messages.some(message => message.role === 'user'
    && /json|```|\bcode\b|\bschema\b|javascript|typescript|python|код|схем|формат/i.test(message.content));
}

export function parseClarifyJson(raw: string): ClarifyResponse {
  let json = raw.trim();
  // Only unwrap one complete JSON fence around the entire response.
  const fence = /^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(json);
  if (fence) json = fence[1];
  const data = JSON.parse(json);
  const fields = ['type', 'title', 'intro', 'groups', 'causesPreview', 'closing'];
  const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
  if (!data || typeof data !== 'object' || Array.isArray(data)
    || Object.keys(data).some(key => !fields.includes(key))
    || ('type' in data && data.type !== 'clarify')
    || !text(data.title) || typeof data.intro !== 'string' || typeof data.closing !== 'string'
    || !Array.isArray(data.groups) || !data.groups.length
    || !data.groups.every((g: any) => g && typeof g === 'object' && !Array.isArray(g)
      && Object.keys(g).length === 2 && text(g.heading) && text(g.itemsText))
    || !Array.isArray(data.causesPreview) || !data.causesPreview.every((v: unknown) => typeof v === 'string')) {
    throw new Error('unexpected clarify JSON shape');
  }
  // Missing discriminator is tolerated only for the complete, exact card schema.
  return { title: data.title, intro: data.intro, groups: data.groups,
    causesPreview: data.causesPreview, closing: data.closing };
}

/** Start of an explicitly typed clarify object, optionally inside a ```json fence. */
const EMBEDDED_START = /(?:```(?:json)?\s*)?\{\s*"type"\s*:\s*"clarify"/i;

/** Index where an embedded clarify card begins, or -1. Used to hide raw JSON while streaming. */
export function embeddedClarifyStart(text: string): number {
  const match = EMBEDDED_START.exec(text);
  return match ? match.index : -1;
}

/**
 * An explicitly typed card ("type":"clarify") is unambiguous, so optional fields the model
 * left out (often causesPreview, sometimes intro/closing) default to empty and unknown keys
 * are ignored. A title and at least one complete question group are still required.
 */
function typedClarify(data: unknown): ClarifyResponse | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
  if (d.type !== 'clarify' || !text(d.title) || !Array.isArray(d.groups)) return null;
  const groups = d.groups
    .filter((g): g is { heading: string; itemsText: string } => !!g && typeof g === 'object' && text((g as any).heading) && text((g as any).itemsText))
    .map(g => ({ heading: g.heading, itemsText: g.itemsText }));
  if (!groups.length) return null;
  return {
    title: d.title,
    intro: typeof d.intro === 'string' ? d.intro : '',
    groups,
    causesPreview: Array.isArray(d.causesPreview) ? d.causesPreview.filter((v): v is string => typeof v === 'string') : [],
    closing: typeof d.closing === 'string' ? d.closing : '',
  };
}

/** End index (exclusive) of the balanced JSON object starting at `start`, or -1. */
function objectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

/**
 * The model sometimes wraps a clarify card in prose ("Мне нужны уточнения: {...} Тревожные
 * признаки: ..."). Recover the card when it is explicitly typed ("type":"clarify");
 * the surrounding prose is returned as `note` so safety text (urgent signs) is not lost.
 * Callers must skip this for literal/code requests (preserveLiteralResponse).
 */
export function extractEmbeddedClarify(text: string): { clarify: ClarifyResponse; note: string } | null {
  const start = embeddedClarifyStart(text);
  if (start < 0) return null;
  const brace = text.indexOf('{', start);
  const end = objectEnd(text, brace);
  if (end < 0) return null;
  let data: unknown;
  try { data = JSON.parse(text.slice(brace, end)); } catch { return null; }
  const clarify = typedClarify(data);
  if (!clarify) return null;
  const before = text.slice(0, start).trim();
  const after = text.slice(end).replace(/^\s*```/, '').trim();
  // A lead-in that only announces the card ("...несколько уточнений:") is redundant next to it.
  const note = [before.endsWith(':') ? '' : before, after].filter(Boolean).join('\n\n');
  return { clarify, note };
}
