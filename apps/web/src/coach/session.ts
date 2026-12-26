import { COACH_ACTIONS, COACH_SYSTEM_PROMPT, buildFacts, unverifiedMoves, type ChatMessage, type CoachContext } from '@ajedrez/core';
import { streamChat } from './client';
import { searchKnowledge } from './knowledge';
import { useCoach, type CoachMsg } from './coachStore';

let controller: AbortController | null = null;
let seq = 0;
const newId = () => `m${Date.now()}-${seq++}`;

const patch = (id: string, p: Partial<CoachMsg>) =>
  useCoach.setState((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...p } : m)) }));

export function stopCoach() { controller?.abort(); }

/**
 * Le hace una pregunta al coach sobre la posición `ctx`.
 * Stockfish ya calculó (`ctx.analysis`); el modelo sólo recibe esos hechos y explica.
 */
export async function askCoach(prompt: string, ctx: CoachContext, label?: string): Promise<void> {
  const st = useCoach.getState();
  if (st.busy) return;
  const cfg = st.config;
  const history: ChatMessage[] = st.messages
    .filter((m) => !m.error && !m.streaming && m.content)
    .slice(-6)
    .map((m) => ({ role: m.role, content: m.content }));

  const userMsg: CoachMsg = { id: newId(), role: 'user', content: prompt, label };
  const botMsg: CoachMsg = { id: newId(), role: 'assistant', content: '', streaming: true };
  useCoach.setState((s) => ({ messages: [...s.messages, userMsg, botMsg], busy: true }));

  const ac = (controller = new AbortController());
  try {
    let passages = ctx.passages;
    if (cfg.useKb) {
      const found = await searchKnowledge(cfg.kbUrl, ctx.fen, [ctx.opening?.name, prompt].filter(Boolean).join(' '), ac.signal);
      if (found?.length) passages = found;
    }
    const facts = buildFacts({ ...ctx, passages });
    const content = `HECHOS (calculados por Stockfish; son la verdad):\n${facts.text}\n\nPREGUNTA: ${prompt}`;
    const text = await streamChat(cfg, [{ role: 'system', content: COACH_SYSTEM_PROMPT }, ...history, { role: 'user', content }], {
      signal: ac.signal,
      onText: (full) => patch(botMsg.id, { content: full }),
    });
    patch(botMsg.id, {
      content: text.trim() || '(El modelo no devolvió texto. Probá de nuevo.)',
      streaming: false,
      unverified: unverifiedMoves(text, facts.fens),
      sources: passages?.map((p) => `${p.source} · ${p.loc}`),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') {
      patch(botMsg.id, { streaming: false, content: useCoach.getState().messages.find((m) => m.id === botMsg.id)?.content || '(Detenido)' });
    } else {
      patch(botMsg.id, { streaming: false, error: true, content: e instanceof Error ? e.message : String(e) });
    }
  } finally {
    useCoach.setState({ busy: false });
    if (controller === ac) controller = null;
  }
}

export { COACH_ACTIONS };
