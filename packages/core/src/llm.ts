/**
 * Piezas puras para hablar con un servidor compatible con OpenAI (LM Studio, Ollama, etc.) con streaming.
 * El `fetch` vive en la app web; acá sólo se decodifica la respuesta para poder probarla.
 */

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

/** Parte un flujo SSE en los payloads de cada línea `data:`; guarda lo que quedó a medias entre chunks. */
export class SseDecoder {
  private buf = '';
  push(chunk: string): string[] {
    this.buf += chunk;
    const lines = this.buf.split(/\r?\n/);
    this.buf = lines.pop() ?? '';
    const out: string[] = [];
    for (const l of lines) {
      if (l.startsWith('data:')) out.push(l.slice(5).trim());
    }
    return out;
  }
}

export interface Delta { content: string; done: boolean }

/** Texto visible de un payload SSE. El razonamiento (`reasoning_content`) se descarta: el usuario no lo ve. */
export function parseDelta(payload: string): Delta {
  if (payload === '[DONE]') return { content: '', done: true };
  try {
    const j = JSON.parse(payload) as { choices?: Array<{ delta?: { content?: string | null }; finish_reason?: string | null }>; error?: { message?: string } };
    if (j.error) throw new Error(j.error.message ?? 'Error del servidor');
    const c = j.choices?.[0];
    return { content: c?.delta?.content ?? '', done: false };
  } catch (e) {
    if (e instanceof SyntaxError) return { content: '', done: false }; // línea parcial o keep-alive
    throw e;
  }
}

const OPEN = '<think>';
const CLOSE = '</think>';

/** Quita los bloques <think>…</think> aunque las etiquetas lleguen partidas entre chunks. */
export class ThinkFilter {
  private buf = '';
  private inThink = false;

  push(text: string): string {
    this.buf += text;
    let out = '';
    for (;;) {
      if (this.inThink) {
        const i = this.buf.indexOf(CLOSE);
        if (i < 0) { this.buf = this.buf.slice(Math.max(0, this.buf.length - (CLOSE.length - 1))); return out; }
        this.buf = this.buf.slice(i + CLOSE.length).replace(/^\s+/, '');
        this.inThink = false;
      } else {
        const i = this.buf.indexOf(OPEN);
        if (i >= 0) { out += this.buf.slice(0, i); this.buf = this.buf.slice(i + OPEN.length); this.inThink = true; continue; }
        // Puede haber un "<thi" al final que se completa en el próximo chunk.
        let keep = 0;
        for (let k = Math.min(OPEN.length - 1, this.buf.length); k > 0; k--) {
          if (OPEN.startsWith(this.buf.slice(this.buf.length - k))) { keep = k; break; }
        }
        out += this.buf.slice(0, this.buf.length - keep);
        this.buf = this.buf.slice(this.buf.length - keep);
        return out;
      }
    }
  }

  flush(): string {
    const rest = this.inThink ? '' : this.buf;
    this.buf = '';
    this.inThink = false;
    return rest;
  }
}

/** Une la base con una ruta sin duplicar barras: ("http://x:1234/v1/", "/models") → "http://x:1234/v1/models". */
export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

/** Modelos de chat de la respuesta de `/models` (se descartan los de embeddings). */
export function chatModels(json: unknown): string[] {
  const data = (json as { data?: Array<{ id?: string }> })?.data;
  if (!Array.isArray(data)) return [];
  return data.map((m) => m.id ?? '').filter((id) => id && !/embed|rerank/i.test(id));
}
