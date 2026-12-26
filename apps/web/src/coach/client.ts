import { SseDecoder, ThinkFilter, chatModels, joinUrl, parseDelta, type ChatMessage } from '@ajedrez/core';
import type { CoachConfig } from './coachStore';

const headers = (cfg: CoachConfig): Record<string, string> => ({
  'Content-Type': 'application/json',
  ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
});

function friendly(e: unknown, cfg: CoachConfig): Error {
  if (e instanceof DOMException && e.name === 'AbortError') return e;
  if (e instanceof TypeError) {
    return new Error(`No pude conectar con ${cfg.baseUrl}. Abrí LM Studio, andá a la pestaña "Developer" y activá el servidor (con CORS habilitado).`);
  }
  return e instanceof Error ? e : new Error(String(e));
}

/** Modelos de chat disponibles en el servidor (sin los de embeddings). */
export async function fetchModels(cfg: CoachConfig, signal?: AbortSignal): Promise<string[]> {
  try {
    const res = await fetch(joinUrl(cfg.baseUrl, 'models'), { headers: headers(cfg), signal });
    if (!res.ok) throw new Error(`El servidor respondió ${res.status}.`);
    return chatModels(await res.json());
  } catch (e) {
    throw friendly(e, cfg);
  }
}

/** Chat con streaming. Llama a `onText` con el texto acumulado (sin razonamiento) y devuelve el final. */
export async function streamChat(
  cfg: CoachConfig,
  messages: ChatMessage[],
  opts: { signal: AbortSignal; onText: (full: string) => void },
): Promise<string> {
  let res: Response;
  try {
    res = await fetch(joinUrl(cfg.baseUrl, 'chat/completions'), {
      method: 'POST',
      headers: headers(cfg),
      signal: opts.signal,
      body: JSON.stringify({ model: cfg.model, messages, stream: true, temperature: 0.4, max_tokens: 1500 }),
    });
  } catch (e) {
    throw friendly(e, cfg);
  }
  if (!res.ok || !res.body) {
    let detail = '';
    try { detail = ((await res.json()) as { error?: { message?: string } | string }).error as string; } catch { /* sin cuerpo */ }
    const msg = typeof detail === 'object' && detail ? (detail as { message?: string }).message : detail;
    throw new Error(`El servidor respondió ${res.status}${msg ? `: ${msg}` : '.'}`);
  }

  const reader = res.body.getReader();
  const text = new TextDecoder();
  const sse = new SseDecoder();
  const think = new ThinkFilter();
  let full = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const payload of sse.push(text.decode(value, { stream: true }))) {
        const d = parseDelta(payload);
        if (d.content) { full += think.push(d.content); opts.onText(full); }
      }
    }
    full += think.flush();
    opts.onText(full);
    return full;
  } catch (e) {
    throw friendly(e, cfg);
  }
}
