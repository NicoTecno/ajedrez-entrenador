import { winPercent, whiteCp, type PositionAnalysis } from '@ajedrez/core';

interface Props { analyses: PositionAnalysis[]; ply: number; onSelect: (ply: number) => void }

export function EvalGraph({ analyses, ply, onSelect }: Props) {
  const n = analyses.length - 1;
  if (n < 1) return null;
  const pts = analyses.map((a, i) => [(i / n) * 100, 40 - (winPercent(whiteCp(a)) / 100) * 40] as const);
  const line = pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const area = `0,40 ${line} 100,40`;
  return (
    <svg
      viewBox="0 0 100 40" preserveAspectRatio="none"
      className="h-20 w-full cursor-pointer rounded-lg"
      style={{ background: '#403d39', border: '1px solid var(--border)' }}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onSelect(Math.round(((e.clientX - r.left) / r.width) * n));
      }}
      role="img" aria-label="Gráfico de evaluación de la partida"
    >
      <polygon points={area} fill="#f1f1f0" opacity=".92" />
      <line x1="0" x2="100" y1="20" y2="20" stroke="#808080" strokeWidth=".4" strokeDasharray="1.5 1.5" vectorEffect="non-scaling-stroke" />
      <line x1={(ply / n) * 100} x2={(ply / n) * 100} y1="0" y2="40" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
