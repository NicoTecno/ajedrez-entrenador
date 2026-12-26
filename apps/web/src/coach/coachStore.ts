import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CoachAction } from '@ajedrez/core';

export interface CoachConfig {
  /** Servidor compatible con OpenAI. LM Studio: http://localhost:1234/v1 · Ollama: http://localhost:11434/v1 */
  baseUrl: string;
  model: string;
  /** Opcional: LM Studio y Ollama no la piden. Se guarda sólo en este navegador. */
  apiKey: string;
  /** Buscar fragmentos en tu base de conocimiento (`ajedrez-ingest serve`). */
  useKb: boolean;
  kbUrl: string;
}

export interface CoachMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Referencia corta a la posición de la que se habló, p. ej. "tras 4.Qxf7+". */
  label?: string;
  streaming?: boolean;
  error?: boolean;
  /** Jugadas citadas que no son legales en ninguna posición de los hechos del motor. */
  unverified?: string[];
  sources?: string[];
}

interface State {
  config: CoachConfig;
  messages: CoachMsg[];
  busy: boolean;
  /** Pregunta rápida a lanzar apenas el motor tenga la posición (la deja, p. ej., el informe del chequeo). */
  pending: CoachAction | null;
  setConfig: (c: Partial<CoachConfig>) => void;
  setPending: (a: CoachAction | null) => void;
  clear: () => void;
}

export const useCoach = create<State>()(
  persist(
    (set) => ({
      config: { baseUrl: 'http://localhost:1234/v1', model: '', apiKey: '', useKb: false, kbUrl: 'http://127.0.0.1:8765' },
      messages: [],
      busy: false,
      pending: null,
      setConfig: (c) => set((s) => ({ config: { ...s.config, ...c } })),
      setPending: (pending) => set({ pending }),
      clear: () => set({ messages: [] }),
    }),
    { name: 'ajedrez.coach.v1', version: 1, partialize: (s) => ({ config: s.config }) },
  ),
);
