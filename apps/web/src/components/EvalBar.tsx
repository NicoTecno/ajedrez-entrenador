import { winPercent } from '@ajedrez/core';
import { formatScore } from '../lib/game';

interface Props { cp: number | null; mate: number | null; orientation: 'w' | 'b' }

export function EvalBar({ cp, mate, orientation }: Props) {
  const white = cp === null ? 50 : mate ? (mate > 0 ? 100 : 0) : winPercent(cp);
  const flipped = orientation === 'b';
  const whiteWinning = (cp ?? 0) >= 0;
  const label = formatScore(cp, mate).replace('+', '');
  const labelAtWhiteSide = whiteWinning;
  // Con orientación blanca, blancas abajo: el relleno blanco crece desde abajo.
  const labelPos = (labelAtWhiteSide !== flipped) ? 'bottom' : 'top';
  return (
    <div
      className="relative h-full w-7 shrink-0 overflow-hidden rounded-md"
      style={{ background: '#403d39', boxShadow: 'inset 0 0 0 1px var(--border)' }}
      role="meter" aria-label="Evaluación" aria-valuenow={Math.round(white)} aria-valuemin={0} aria-valuemax={100}
      title={`Evaluación: ${formatScore(cp, mate)}`}
    >
      <div
        className="eval-fill absolute left-0 w-full"
        style={{ background: '#f1f1f0', height: `${white}%`, [flipped ? 'top' : 'bottom']: 0 }}
      />
      <span
        className="tabular absolute left-0 w-full text-center text-[11px] font-bold"
        style={{
          [labelPos]: 4,
          color: (labelAtWhiteSide ? '#262421' : '#f1f1f0'),
        }}
      >
        {cp === null ? '' : label}
      </span>
    </div>
  );
}
