import type { CoachPassage } from '@ajedrez/core';

interface Hit { source: string; loc: string; text: string; via?: string[] }

/**
 * Fragmentos de tu base de conocimiento (apps/ingest → `ajedrez-ingest serve`).
 * Si el servidor no está levantado devuelve `null` y el coach sigue sin libros.
 */
export async function searchKnowledge(kbUrl: string, fen: string, query: string, signal?: AbortSignal): Promise<CoachPassage[] | null> {
  try {
    const url = `${kbUrl.replace(/\/+$/, '')}/api/search?${new URLSearchParams({ q: query, fen, k: '4' })}`;
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const hits = (await res.json()) as Hit[];
    return hits.map((h) => ({ source: h.source, loc: h.loc, text: h.text }));
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    return null;
  }
}
