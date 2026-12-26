import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface Progress { attempts: number; successes: number }

interface EndgameState {
  progress: Record<string, Progress>;
  record: (id: string, success: boolean) => void;
}

export const useEndgames = create<EndgameState>()(
  persist(
    (set) => ({
      progress: {},
      record: (id, success) =>
        set((s) => {
          const cur = s.progress[id] ?? { attempts: 0, successes: 0 };
          return { progress: { ...s.progress, [id]: { attempts: cur.attempts + 1, successes: cur.successes + (success ? 1 : 0) } } };
        }),
    }),
    { name: 'ajedrez.endgames.v1', version: 1 },
  ),
);
