import { useEffect, useRef, useState } from 'react';
import { COACH_ACTIONS, type CoachAction, type CoachContext, type OpeningInfo, type PositionAnalysis } from '@ajedrez/core';
import { Md } from './Md';
import { fetchModels } from '../coach/client';
import { useCoach } from '../coach/coachStore';
import { askCoach, stopCoach } from '../coach/session';
import { currentFen, useStore } from '../store';

interface Props { analysis: PositionAnalysis | null; opening?: OpeningInfo }

type Conn = { state: 'checking' } | { state: 'ok'; models: string[] } | { state: 'error'; message: string };

export function CoachPanel({ analysis, opening }: Props) {
  const game = useStore((s) => s.game);
  const ply = useStore((s) => s.ply);
  const review = useStore((s) => s.review);
  const { config, messages, busy, pending } = useCoach();
  const { setConfig, setPending, clear } = useCoach.getState();
  const [input, setInput] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [conn, setConn] = useState<Conn>({ state: 'checking' });
  const endRef = useRef<HTMLDivElement>(null);

  // Estado de la conexión y modelos disponibles.
  useEffect(() => {
    const ac = new AbortController();
    setConn({ state: 'checking' });
    fetchModels(config, ac.signal)
      .then((models) => {
        setConn({ state: 'ok', models });
        if (models.length && !models.includes(config.model)) setConfig({ model: models[0]! });
      })
      .catch((e: unknown) => { if (!ac.signal.aborted) setConn({ state: 'error', message: e instanceof Error ? e.message : String(e) }); });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.baseUrl, config.apiKey]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages]);

  const fen = currentFen({ game, ply });
  const last = ply > 0 ? game.moves[ply - 1] : undefined;
  const lastReview = review.result?.moves[ply - 1];
  const ready = conn.state === 'ok' && !!config.model && analysis !== null && !busy;
  const label = last ? `tras ${Math.ceil(last.ply / 2)}${last.color === 'w' ? '.' : '...'}${last.san}` : 'posición inicial';

  const ctx = (): CoachContext | null => analysis && ({
    fen, analysis, opening,
    lastMove: last && { ply: last.ply, san: last.san, color: last.color, fenBefore: last.fenBefore },
    review: lastReview,
  });

  const ask = (prompt: string) => { const c = ctx(); if (c) void askCoach(prompt, c, label); };

  // Pregunta rápida pendiente (p. ej. "¿por qué fue error?" desde el informe del chequeo).
  useEffect(() => {
    if (pending && ready) { setPending(null); ask(COACH_ACTIONS[pending].prompt); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, ready]);

  const send = () => {
    const q = input.trim();
    if (!q || !ready) return;
    setInput('');
    ask(q);
  };

  const actions: CoachAction[] = lastReview && lastReview.cls !== 'best' && lastReview.cls !== 'excellent' && lastReview.cls !== 'good'
    ? ['why', 'explain', 'plan'] : ['explain', 'plan'];

  const dot = conn.state === 'ok' ? 'var(--accent)' : conn.state === 'checking' ? '#f7c631' : 'var(--c-blunder)';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-xs">
        <span aria-hidden className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: dot }} />
        <span className="min-w-0 flex-1 truncate text-muted">
          {conn.state === 'ok' ? (config.model || 'Sin modelo') : conn.state === 'checking' ? 'Conectando…' : 'Sin conexión'}
        </span>
        {messages.length > 0 && <button className="text-muted underline" onClick={clear} disabled={busy}>Nueva conversación</button>}
        <button className="btn h-7 px-2 text-xs" aria-expanded={showSettings} onClick={() => setShowSettings((v) => !v)}>Ajustes</button>
      </div>

      {showSettings && (
        <div className="flex flex-col gap-2 border-b border-line bg-surface-2 p-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Servidor (compatible con OpenAI)</span>
            <input className="input" value={config.baseUrl} onChange={(e) => setConfig({ baseUrl: e.target.value })} spellCheck={false} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Modelo</span>
            {conn.state === 'ok' && conn.models.length > 0 ? (
              <select className="input" value={config.model} onChange={(e) => setConfig({ model: e.target.value })}>
                {conn.models.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            ) : (
              <input className="input" value={config.model} onChange={(e) => setConfig({ model: e.target.value })} placeholder="nombre del modelo" spellCheck={false} />
            )}
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">API key (opcional)</span>
            <input className="input" type="password" value={config.apiKey} onChange={(e) => setConfig({ apiKey: e.target.value })} autoComplete="off" placeholder="LM Studio no la necesita" />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={config.useKb} onChange={(e) => setConfig({ useKb: e.target.checked })} />
            <span className="font-semibold">Usar mis libros y videos como apoyo</span>
          </label>
          {config.useKb && (
            <input className="input" value={config.kbUrl} onChange={(e) => setConfig({ kbUrl: e.target.value })} spellCheck={false} aria-label="Servidor de la base de conocimiento" />
          )}
          <p className="text-[11px] leading-snug text-muted">
            El modelo sólo explica: la evaluación y las variantes las calcula Stockfish. Todo corre en tu máquina.
            {config.useKb && <> Para los libros, levantá <code>ajedrez-ingest serve</code>.</>}
          </p>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto p-3" aria-live="polite">
        {conn.state === 'error' && (
          <p className="mb-3 rounded-lg border border-line p-3 text-[13px] leading-snug" style={{ color: 'var(--c-blunder)' }}>{conn.message}</p>
        )}
        {messages.length === 0 ? (
          <div className="flex flex-col gap-2 text-[13px] leading-relaxed text-muted">
            <p className="font-semibold text-ink">Coach</p>
            <p>Preguntale por la posición que estás viendo. Stockfish la calcula y el modelo te explica las ideas con sus palabras.</p>
            <p>Si citara una jugada imposible, te lo marco.</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {messages.map((m) => (
              <li key={m.id} className={m.role === 'user' ? 'self-end max-w-[88%]' : 'max-w-full'}>
                {m.role === 'user' ? (
                  <div className="rounded-xl rounded-br-sm bg-surface-3 px-3 py-2 text-[13.5px]">
                    {m.content}
                    {m.label && <div className="mt-0.5 text-[11px] text-muted">{m.label}</div>}
                  </div>
                ) : m.error ? (
                  <p className="rounded-lg border border-line p-3 text-[13px] leading-snug" style={{ color: 'var(--c-blunder)' }}>{m.content}</p>
                ) : (
                  <div>
                    {m.content ? <Md text={m.content} /> : <p className="text-[13px] text-muted">Pensando…</p>}
                    {m.streaming && m.content && <span aria-hidden className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-accent align-middle" />}
                    {m.unverified && m.unverified.length > 0 && (
                      <p className="mt-2 rounded-md px-2 py-1.5 text-[12px] leading-snug" style={{ background: 'color-mix(in srgb, #f7c631 14%, transparent)', color: '#f7c631' }}>
                        Ojo: citó jugadas que no son legales en las posiciones del análisis ({m.unverified.join(', ')}). No te fíes de esa parte.
                      </p>
                    )}
                    {m.sources && m.sources.length > 0 && <p className="mt-1.5 text-[11px] text-muted">Fuentes: {m.sources.join(' · ')}</p>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <div ref={endRef} />
      </div>

      <div className="flex flex-col gap-2 border-t border-line p-2">
        <div className="flex flex-wrap gap-1.5">
          {actions.map((a) => (
            <button key={a} className="btn h-7 px-2.5 text-xs" disabled={!ready} onClick={() => ask(COACH_ACTIONS[a].prompt)}>{COACH_ACTIONS[a].label}</button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <textarea
            className="input min-h-[38px] flex-1 resize-none py-2" rows={2} value={input} placeholder="Preguntale algo sobre esta posición…"
            onChange={(e) => setInput(e.target.value)} aria-label="Pregunta para el coach"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          />
          {busy
            ? <button className="btn" onClick={stopCoach}>Detener</button>
            : <button className="btn btn-primary" disabled={!ready || !input.trim()} onClick={send}>Enviar</button>}
        </div>
        {!analysis && <p className="text-[11px] text-muted">Esperando el análisis de Stockfish…</p>}
      </div>
    </div>
  );
}
