import type { EdgeKind } from '@ajedrez/core';

export const KIND_LABEL: Record<EdgeKind, string> = {
  main: 'Principal', deviation: 'Desvío', trap: 'Trampa', refutation: 'Refutación',
};
const KIND_COLOR: Record<EdgeKind, string> = {
  main: 'var(--accent)', deviation: '#e0a812', trap: '#ca3431', refutation: '#4a90d9',
};

export function KindBadge({ kind }: { kind: EdgeKind }) {
  return (
    <span
      className="chip"
      style={{ background: `color-mix(in srgb, ${KIND_COLOR[kind]} 18%, transparent)`, color: KIND_COLOR[kind] }}
    >
      {KIND_LABEL[kind]}
    </span>
  );
}
