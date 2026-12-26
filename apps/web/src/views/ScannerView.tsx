import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildFen, checkPosition, detectBoard, guessBottom, guessCastling, guessTurn, perspectiveCoeffs, rgbaToGray, rotateGrid,
  type Color, type Gray, type Grid, type Quad,
} from '@ajedrez/core';
import { PositionEditor } from '../components/PositionEditor';
import { scanBoard } from '../scanner/recognize';
import { useCoach } from '../coach/coachStore';
import { useStore } from '../store';

interface Loaded { url: string; gray: Gray; w: number; h: number }
type Phase = 'pick' | 'corners' | 'result';

const MAX_SIDE = 2400;
const DOUBT = 0.9;

const insetQuad = (w: number, h: number): Quad => {
  const m = Math.min(w, h) * 0.06;
  return [[m, m], [w - m, m], [w - m, h - m], [m, h - m]];
};

/** Líneas del tablero (9 horizontales y 9 verticales) proyectadas sobre las esquinas. */
function gridLines(quad: Quad): Array<[number, number, number, number]> {
  const [a, b, c, d, e, f, g, h] = perspectiveCoeffs(quad, 8) as [number, number, number, number, number, number, number, number];
  const P = (x: number, y: number) => { const den = g * x + h * y + 1; return [(a * x + b * y + c) / den, (d * x + e * y + f) / den] as const; };
  const out: Array<[number, number, number, number]> = [];
  for (let i = 0; i <= 8; i++) {
    out.push([...P(0, i), ...P(8, i)]);
    out.push([...P(i, 0), ...P(i, 8)]);
  }
  return out;
}

export default function ScannerView() {
  const [phase, setPhase] = useState<Phase>('pick');
  const [img, setImg] = useState<Loaded | null>(null);
  const [quad, setQuad] = useState<Quad>([[0, 0], [1, 0], [1, 1], [0, 1]]);
  const [auto, setAuto] = useState<number | null>(null); // puntaje de la detección automática
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState<Grid>(Array(64).fill('.'));
  const [conf, setConf] = useState<number[]>([]);
  const [bottom, setBottom] = useState<Color>('w');
  const [turn, setTurn] = useState<Color>('w');
  const [castle, setCastle] = useState<string | null>(null); // null = automático
  const dragging = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  const loadBlob = useCallback(async (blob: Blob) => {
    setError(null);
    setBusy(true);
    try {
      const bmp = await createImageBitmap(blob);
      const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close();
      const gray = rgbaToGray(ctx.getImageData(0, 0, w, h).data, w, h);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(blob);
      await new Promise((r) => setTimeout(r, 0)); // deja pintar antes de la búsqueda
      const det = detectBoard(gray);
      setImg({ url: urlRef.current, gray, w, h });
      if (det && det.score >= 8) { setQuad(det.quad); setAuto(det.score); } else { setQuad(insetQuad(w, h)); setAuto(null); }
      setPhase('corners');
    } catch {
      setError('No pude abrir esa imagen. Probá con un PNG o JPG.');
    } finally {
      setBusy(false);
    }
  }, []);

  // Pegar una captura con Ctrl+V.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))?.getAsFile();
      if (f) { e.preventDefault(); void loadBlob(f); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [loadBlob]);

  const onFiles = (files: FileList | null) => { const f = files?.[0]; if (f) void loadBlob(f); };

  /* ---------- esquinas ---------- */
  const toImage = (e: React.PointerEvent): [number, number] => {
    const r = svgRef.current!.getBoundingClientRect();
    return [Math.max(0, Math.min(img!.w, ((e.clientX - r.left) / r.width) * img!.w)), Math.max(0, Math.min(img!.h, ((e.clientY - r.top) / r.height) * img!.h))];
  };
  const onMove = (e: React.PointerEvent) => {
    if (dragging.current === null || !img) return;
    const p = toImage(e);
    setQuad((q) => q.map((c, i) => (i === dragging.current ? p : c)) as Quad);
  };

  const redetect = () => {
    if (!img) return;
    const det = detectBoard(img.gray);
    if (det && det.score >= 8) { setQuad(det.quad); setAuto(det.score); } else { setQuad(insetQuad(img.w, img.h)); setAuto(null); }
  };

  const recognize = async () => {
    if (!img) return;
    setBusy(true);
    setError(null);
    try {
      const s = await scanBoard(img.gray, quad);
      const b = guessBottom(s.grid);
      const canon = b === 'w' ? s.grid : rotateGrid(s.grid);
      setSeen(s.grid); setConf(s.conf); setBottom(b); setTurn(guessTurn(canon)); setCastle(null);
      setPhase('result');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pude reconocer la posición.');
    } finally {
      setBusy(false);
    }
  };

  /* ---------- resultado ---------- */
  const canon = bottom === 'w' ? seen : rotateGrid(seen);
  const castling = castle ?? guessCastling(canon);
  const fen = useMemo(() => buildFen(canon, turn, castling), [canon, turn, castling]);
  const issues = useMemo(() => checkPosition(fen), [fen]);
  const blocking = issues.some((i) => i.level === 'error');
  const doubtful = useMemo(() => new Set(conf.map((c, i) => (c < DOUBT && seen[i] !== undefined ? i : -1)).filter((i) => i >= 0)), [conf, seen]);
  const [copied, setCopied] = useState(false);

  const toggleCastle = (ch: string) => {
    const cur = new Set(castling === '-' ? [] : castling.split(''));
    cur.has(ch) ? cur.delete(ch) : cur.add(ch);
    setCastle(['K', 'Q', 'k', 'q'].filter((c) => cur.has(c)).join('') || '-');
  };

  const analyze = (coach: boolean) => {
    useStore.getState().loadFen(fen, bottom);
    if (coach) {
      useStore.getState().setAnalyzeTab('coach');
      useCoach.getState().clear();
      useCoach.getState().setPending('explain');
    } else {
      useStore.getState().setAnalyzeTab('moves');
    }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(fen); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* sin permiso de portapapeles */ }
  };

  const lines = useMemo(() => (phase === 'corners' && img ? gridLines(quad) : []), [phase, img, quad]);
  const hr = img ? Math.max(img.w, img.h) * 0.014 : 10;

  return (
    <main className="app-main min-h-0 overflow-auto">
      <div className="mx-auto flex min-h-full max-w-[1280px] flex-col gap-3 p-5">
        <header>
          <h1 className="text-xl font-extrabold tracking-tight">Escáner de tablero</h1>
          <p className="text-xs text-muted">Convertí una captura, un diagrama de un libro o una foto en una posición para analizar. Todo se procesa en tu máquina.</p>
        </header>

        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
        <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />

        {phase === 'pick' && (
          <section
            className="card flex flex-col items-center gap-4 p-10 text-center"
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFiles(e.dataTransfer.files); }}
          >
            <p className="text-lg font-bold">Arrastrá una imagen acá</p>
            <p className="max-w-[520px] text-sm leading-relaxed text-muted">
              También podés pegarla con <span className="kbd">Ctrl</span> + <span className="kbd">V</span> o elegir un archivo. Funciona mejor con tableros en 2D
              (capturas de pantalla, diagramas de libros, frames de un video). Con fotos de un tablero físico es menos preciso: revisá siempre el resultado.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button className="btn btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Abriendo…' : 'Elegir imagen'}</button>
              <button className="btn" disabled={busy} onClick={() => camRef.current?.click()}>Sacar foto</button>
            </div>
            {error && <p className="text-sm" style={{ color: 'var(--c-blunder)' }}>{error}</p>}
          </section>
        )}

        {phase === 'corners' && img && (
          <div className="main-grid flex items-start gap-5">
            <section aria-label="Imagen" className="relative select-none" style={{ width: 'min(var(--board), 100%)', minWidth: 280 }}>
              <img src={img.url} alt="Imagen a escanear" className="block w-full rounded-lg" draggable={false} />
              <svg
                ref={svgRef} viewBox={`0 0 ${img.w} ${img.h}`} className="absolute inset-0 h-full w-full touch-none"
                onPointerMove={onMove} onPointerUp={() => { dragging.current = null; }} onPointerCancel={() => { dragging.current = null; }}
              >
                <polygon points={quad.map((p) => p.join(',')).join(' ')} fill="rgba(129,182,76,0.12)" stroke="#81b64c" strokeWidth={hr * 0.18} />
                {lines.map(([x1, y1, x2, y2], i) => <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#81b64c" strokeOpacity={0.7} strokeWidth={hr * 0.07} />)}
                {quad.map(([x, y], i) => (
                  <g key={i}>
                    <circle cx={x} cy={y} r={hr * 1.6} fill="transparent" style={{ cursor: 'grab' }}
                      onPointerDown={(e) => { dragging.current = i; (e.target as Element).setPointerCapture(e.pointerId); }} />
                    <circle cx={x} cy={y} r={hr} fill="#81b64c" stroke="#fff" strokeWidth={hr * 0.2} pointerEvents="none" />
                  </g>
                ))}
              </svg>
            </section>
            <aside className="right-panel flex flex-col gap-3">
              <section className="card flex flex-col gap-2 p-4">
                <h2 className="text-sm font-bold">1. Ajustá las esquinas</h2>
                <p className="text-sm leading-snug text-muted">
                  {auto !== null
                    ? 'Detecté el tablero solo. Si la cuadrícula verde no coincide con las casillas, arrastrá las esquinas.'
                    : 'No pude detectar el tablero solo. Arrastrá las 4 esquinas hasta los bordes del tablero (sólo las casillas, sin los números).'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button className="btn" onClick={() => setQuad(([a, b, c, d]) => [d, a, b, c])} title="Si el tablero está girado 90° en la imagen">Girar esquinas ↻</button>
                  <button className="btn" onClick={redetect}>Detectar de nuevo</button>
                </div>
              </section>
              <section className="card flex flex-col gap-2 p-4">
                <h2 className="text-sm font-bold">2. Reconocer</h2>
                <div className="flex flex-wrap gap-2">
                  <button className="btn btn-primary" disabled={busy} onClick={() => void recognize()}>{busy ? 'Reconociendo…' : 'Reconocer posición'}</button>
                  <button className="btn" onClick={() => { setPhase('pick'); setImg(null); }}>Otra imagen</button>
                </div>
                {error && <p className="text-sm" style={{ color: 'var(--c-blunder)' }}>{error}</p>}
              </section>
            </aside>
          </div>
        )}

        {phase === 'result' && (
          <div className="main-grid flex items-start gap-5">
            <section aria-label="Posición reconocida">
              <PositionEditor grid={seen} onChange={setSeen} doubtful={doubtful} />
            </section>
            <aside className="right-panel flex flex-col gap-3">
              <section className="card flex flex-col gap-3 p-4">
                <h2 className="text-sm font-bold">Revisá el resultado</h2>
                <p className="text-sm leading-snug text-muted">
                  {doubtful.size > 0
                    ? <>Marqué en amarillo <b className="text-ink">{doubtful.size}</b> casilla{doubtful.size > 1 ? 's' : ''} donde dudé. Corregí lo que esté mal antes de analizar.</>
                    : 'No dudé de ninguna casilla, pero igual conviene mirar el tablero.'}
                </p>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={bottom === 'b'} onChange={(e) => setBottom(e.target.checked ? 'b' : 'w')} />
                  Las negras están abajo en la imagen
                </label>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                  <span className="font-semibold">Mueven</span>
                  {(['w', 'b'] as const).map((c) => (
                    <label key={c} className="flex items-center gap-1.5"><input type="radio" name="turn" checked={turn === c} onChange={() => setTurn(c)} />{c === 'w' ? 'blancas' : 'negras'}</label>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                  <span className="font-semibold">Enroque</span>
                  {([['K', 'O-O blancas'], ['Q', 'O-O-O blancas'], ['k', 'O-O negras'], ['q', 'O-O-O negras']] as const).map(([k, label]) => (
                    <label key={k} className="flex items-center gap-1.5" title={label}>
                      <input type="checkbox" checked={castling.includes(k)} onChange={() => toggleCastle(k)} />{label.replace('O-O', '0-0').replace('0-0-O', '0-0-0')}
                    </label>
                  ))}
                </div>
              </section>

              {issues.length > 0 && (
                <ul className="card flex flex-col gap-1.5 p-4 text-sm" role="alert">
                  {issues.map((i) => <li key={i.text} style={{ color: i.level === 'error' ? 'var(--c-blunder)' : '#f7c631' }}>{i.level === 'error' ? '✕ ' : '⚠ '}{i.text}</li>)}
                </ul>
              )}

              <section className="card flex flex-col gap-2 p-4">
                <p className="tabular break-all text-[12px] text-muted">{fen}</p>
                <div className="flex flex-wrap gap-2">
                  <button className="btn btn-primary" disabled={blocking} onClick={() => analyze(false)}>Analizar</button>
                  <button className="btn" disabled={blocking} onClick={() => analyze(true)}>Explicar con el Coach</button>
                  <button className="btn" onClick={() => void copy()}>{copied ? '¡Copiado!' : 'Copiar FEN'}</button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button className="btn" onClick={() => setPhase('corners')}>← Ajustar esquinas</button>
                  <button className="btn" onClick={() => { setPhase('pick'); setImg(null); }}>Otra imagen</button>
                </div>
              </section>
            </aside>
          </div>
        )}
      </div>
    </main>
  );
}
