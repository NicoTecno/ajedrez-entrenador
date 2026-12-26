import { Chess } from 'chess.js';
import { epd } from './epd';

export type Side = 'w' | 'b';
/** main: línea principal · deviation: desvío del rival · trap: error/trampa del rival · refutation: jugada tuya que lo castiga */
export type EdgeKind = 'main' | 'deviation' | 'trap' | 'refutation';

/** Una línea de repertorio. `moves` en SAN separado por espacios (los números de jugada son opcionales). */
export interface LineDef {
  id: string;
  name: string;
  side: Side;
  moves: string;
  /** Marca la jugada en el ply indicado (1 = primera jugada de blancas). */
  marks?: Record<number, EdgeKind>;
  /** Nota explicativa de la jugada en el ply indicado. */
  notes?: Record<number, string>;
  custom?: boolean;
}

export interface RepEdge {
  san: string;
  uci: string;
  to: string;
  kind: EdgeKind;
  note?: string;
  lines: string[];
}

export interface RepNode {
  epd: string;
  fen: string;
  turn: Side;
  depth: number;
  /** Camino más corto conocido desde la posición inicial (SAN). */
  path: string[];
  /** Tipos especiales (trampa/desvío) recorridos hasta llegar aquí. */
  flags: EdgeKind[];
  edges: RepEdge[];
}

export interface Repertoire {
  id: string;
  name: string;
  side: Side;
  root: string;
  nodes: Record<string, RepNode>;
  lines: LineDef[];
  issues: string[];
}

export interface DrillCard {
  id: string;
  repId: string;
  epd: string;
  fen: string;
  depth: number;
  path: string[];
  flags: EdgeKind[];
  /** Respuestas aceptadas; la primera es la principal. */
  answers: RepEdge[];
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const KIND_RANK: Record<EdgeKind, number> = { main: 0, refutation: 1, deviation: 2, trap: 3 };

export function parseSanTokens(moves: string): string[] {
  return moves
    .split(/\s+/)
    .map((t) => t.replace(/^\d+\.+/, '').replace(/[!?]+$/, '').trim())
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
}

export function buildRepertoire(id: string, name: string, side: Side, lines: LineDef[]): Repertoire {
  const nodes: Record<string, RepNode> = {};
  const issues: string[] = [];
  const rootEpd = epd(START);
  nodes[rootEpd] = { epd: rootEpd, fen: START, turn: 'w', depth: 0, path: [], flags: [], edges: [] };

  for (const line of lines) {
    const chess = new Chess();
    let parent = nodes[rootEpd]!;
    const tokens = parseSanTokens(line.moves);
    for (let i = 0; i < tokens.length; i++) {
      const ply = i + 1;
      let mv;
      try {
        mv = chess.move(tokens[i]!);
      } catch {
        issues.push(`${line.name}: jugada ilegal "${tokens[i]}" en el ply ${ply}`);
        break;
      }
      const uci = mv.from + mv.to + (mv.promotion ?? '');
      const kind = line.marks?.[ply] ?? 'main';
      const note = line.notes?.[ply];
      const childEpd = epd(chess.fen());

      let edge = parent.edges.find((e) => e.uci === uci);
      if (!edge) {
        edge = { san: mv.san, uci, to: childEpd, kind, note, lines: [] };
        parent.edges.push(edge);
      } else {
        if (KIND_RANK[kind] > KIND_RANK[edge.kind]) edge.kind = kind;
        if (!edge.note && note) edge.note = note;
      }
      if (!edge.lines.includes(line.name)) edge.lines.push(line.name);

      let child = nodes[childEpd];
      if (!child) {
        const flags = [...parent.flags];
        if ((edge.kind === 'trap' || edge.kind === 'deviation') && !flags.includes(edge.kind)) flags.push(edge.kind);
        child = {
          epd: childEpd, fen: chess.fen(), turn: chess.turn(), depth: parent.depth + 1,
          path: [...parent.path, mv.san], flags, edges: [],
        };
        nodes[childEpd] = child;
      }
      parent = child;
    }
  }
  // Principal primero en cada nodo.
  for (const n of Object.values(nodes)) n.edges.sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind]);
  return { id, name, side, root: rootEpd, nodes, lines, issues };
}

/** Una tarjeta por cada posición en la que te toca mover y existe respuesta en el repertorio. */
export function drillCards(rep: Repertoire): DrillCard[] {
  return Object.values(rep.nodes)
    .filter((n) => n.turn === rep.side && n.edges.length > 0)
    .sort((a, b) => a.depth - b.depth)
    .map((n) => ({
      id: `${rep.id}:${n.epd}`,
      repId: rep.id,
      epd: n.epd,
      fen: n.fen,
      depth: n.depth,
      path: n.path,
      flags: n.flags,
      answers: n.edges,
    }));
}

/** "1. e4 e5 2. Nf3" a partir de una lista SAN. */
export function formatPath(path: string[]): string {
  return path.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(' ');
}
