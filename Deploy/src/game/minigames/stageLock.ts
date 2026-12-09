import Text from '../../locales/ko.json';
import { sfx } from '../seaAudio';
import { dust, floatText, shake, sparkles, speedLines, squash, sweat } from '../seaJuice';
import { T } from '../adventureConfig';
import { SPRITES } from '../seaScentSprites';
import { SEA_H as H, SEA_W as W } from '../seaScentWorld';
import { highlight } from './houses';
import { actor, circ, R, shadow, tiled } from './pixel';
import type { Stage, StageApi, StageHud, StageSfx, WorldPoint } from './types';

// Internal constants: board size and position. Piece = [x, y, w, h] in cells; piece 0 is the bottle cap.
// `min` is the fewest slides (each straight slide of any length = 1), checked with a BFS solver.
const COLS = 4; const ROWS = 6; const CELL = 32; const BX = 26; const BY = 78;
type Piece = [number, number, number, number];
const LEVELS: Array<{ name: string; min: number; pieces: Piece[] }> = [
  { name: Text.seaStageLockLevel1, min: 9, pieces: [[0, 0, 1, 1], [0, 1, 2, 1], [2, 1, 1, 1], [3, 1, 1, 1], [0, 2, 1, 2], [1, 2, 2, 2], [3, 2, 1, 2], [0, 4, 1, 1], [1, 4, 2, 1], [3, 4, 1, 1]] },
  { name: Text.seaStageLockLevel2, min: 19, pieces: [[0, 0, 1, 1], [1, 0, 2, 2], [0, 1, 1, 2], [3, 1, 1, 2], [1, 2, 1, 2], [2, 2, 1, 2], [0, 3, 1, 2], [1, 4, 1, 1], [2, 4, 1, 1], [3, 4, 1, 2], [0, 5, 1, 1], [1, 5, 2, 1]] },
];
const COLORS = { p: ['#8a6ad8', '#6a4ab8', '#a98af0'], g: ['#5fae6a', '#3f8a4c', '#86d092'], b: ['#4a7fd6', '#2f5fae', '#76a2ee'], t: ['#c9a86a', '#a8864a', '#e0c488'] };

function occupancy(pieces: Piece[], skip: number) {
  const grid = Array.from({ length: ROWS }, () => Array<number>(COLS).fill(-1));
  pieces.forEach((p, i) => { if (i === skip) return; for (let y = 0; y < p[3]; y += 1) for (let x = 0; x < p[2]; x += 1) grid[p[1] + y][p[0] + x] = i; });
  return grid;
}

function freeCells(pieces: Piece[], i: number, dx: number, dy: number, grid = occupancy(pieces, i)) {
  const p = pieces[i]; let n = 0;
  for (;;) {
    const nx = p[0] + dx * (n + 1); const ny = p[1] + dy * (n + 1);
    if (nx < 0 || ny < 0 || nx + p[2] > COLS || ny + p[3] > ROWS) break;
    let ok = true;
    for (let y = 0; y < p[3] && ok; y += 1) for (let x = 0; x < p[2]; x += 1) if (grid[ny + y][nx + x] !== -1) { ok = false; break; }
    if (!ok) break;
    n += 1;
  }
  return n;
}

const solved = (pieces: Piece[]) => pieces[0][0] === COLS - 1 && pieces[0][1] === ROWS - 1;

// BFS from the current board; returns the first slide of a shortest solution as [piece, dx, dy].
function hintMove(pieces: Piece[]): [number, number, number] | null {
  const key = (state: Piece[]) => state.map((p) => p[0] * 8 + p[1]).join(',');
  const start = pieces.map((p) => [...p] as Piece);
  const seen = new Map<string, { prev: string; move: [number, number, number] } | null>([[key(start), null]]);
  let queue = [start];
  while (queue.length) {
    const next: Piece[][] = [];
    for (const state of queue) {
      if (solved(state)) {
        let k = key(state); let move: [number, number, number] | null = null;
        while (seen.get(k)) { const entry = seen.get(k)!; move = entry.move; k = entry.prev; }
        return move;
      }
      const stateKey = key(state);
      for (let i = 0; i < state.length; i += 1) {
        const grid = occupancy(state, i);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const n = freeCells(state, i, dx, dy, grid);
          for (let k = 1; k <= n; k += 1) {
            const moved = state.map((p) => [...p] as Piece); moved[i][0] += dx * k; moved[i][1] += dy * k;
            const movedKey = key(moved);
            if (!seen.has(movedKey)) { seen.set(movedKey, { prev: stateKey, move: [i, dx * k, dy * k] }); next.push(moved); }
          }
        }
      }
    }
    queue = next;
  }
  return null;
}

function block(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, kind: keyof typeof COLORS) {
  const c = COLORS[kind];
  R(g, x + 1, y + 1, w - 2, h - 2, c[0]); R(g, x + 1, y + 1, w - 2, 2, c[2]); R(g, x + 1, y + h - 3, w - 2, 2, c[1]); R(g, x + 1, y + 1, 2, h - 2, c[2]); R(g, x + w - 3, y + 1, 2, h - 2, c[1]);
  [[x + 4, y + 4], [x + w - 6, y + 4], [x + 4, y + h - 6], [x + w - 6, y + h - 6]].forEach(([rx, ry]) => R(g, rx, ry, 2, 2, c[1]));
  if (kind === 't') for (let i = 8; i < h - 8; i += 8) R(g, x + 7, y + i, w - 14, 1, c[1]);
}

function cap(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  cx = Math.round(cx); cy = Math.round(cy); if (r < 2) return;
  circ(g, cx, cy, r + 1, '#7a2a2a'); circ(g, cx, cy, r, '#e04848'); circ(g, cx, cy, Math.round(r * 0.62), '#ffd35c'); circ(g, cx, cy, Math.round(r * 0.4), '#e04848');
  R(g, cx - Math.round(r * 0.6), cy - Math.round(r * 0.7), Math.max(2, Math.round(r * 0.4)), 2, '#ffffff');
}

// Sewer tunnel: brick walls, the barred iron gate with its cap lock, the drain stream and 두둑 the mole.
export function drawSewer(g: CanvasRenderingContext2D, t: number, withMole: boolean) {
  R(g, 0, 0, W, H, '#1b1830');
  tiled(g, () => { for (let y = -320; y < H + 320; y += 10) { R(g, 0, y, W, 1, '#26213f'); for (let x = ((y / 10) & 1) * 10; x < W; x += 20) R(g, x, y, 1, 10, '#26213f'); } });
  if (!withMole) return;
  R(g, 0, 40, W, 7, '#4a4568'); R(g, 0, 40, W, 1, '#6a6490');
  tiled(g, () => { for (let x = 14; x < W; x += 46) R(g, x, 38, 4, 11, '#6a6490'); });
  actor(() => {
    R(g, 40, 70, 100, 130, '#3a3552'); R(g, 44, 74, 92, 122, '#14111f'); for (let x = 52; x < 132; x += 10) R(g, x, 74, 3, 122, '#5a5470'); R(g, 44, 120, 92, 3, '#5a5470');
    circ(g, 90, 98, 9, '#e3524f'); circ(g, 90, 98, 5, '#ff9a8a');
  });
  R(g, 0, 236, W, H - 236, '#2c2848'); R(g, 0, 262, W, 26, '#2f6a6a'); R(g, 0, 262, W, 2, '#4f9a8a');
  tiled(g, () => { for (let k = 0; k < 6; k += 1) if (Math.sin(t * 3 + k) > 0.1) R(g, (k * 31 + Math.round(t * 10)) % W, 270 + (k % 3) * 6, 8, 1, '#8fd8c8'); });
  actor(() => {
    g.globalAlpha = 0.16 + 0.05 * Math.sin(t * 3); circ(g, 30, 60, 28, '#ffe9a8'); g.globalAlpha = 1; R(g, 28, 38, 4, 22, '#8a83b8'); R(g, 24, 58, 12, 6, '#ffe9a8');
    shadow(g, 140, 236, 10); g.drawImage(SPRITES.mole, 124, 206, 32, 32);
  });
}

export function createLockStage(): Stage {
  let api: StageApi;
  let level = 0; let hints = 0; let stars: number[] = []; let counts: number[] = [];
  let pieces: Piece[] = []; let moves = 0; let win = 0; let banner = 0;
  let drag: { i: number; sx: number; sy: number; axis: 'x' | 'y' | null; off: number; neg: number; pos: number } | null = null;
  let hint: [number, number, number] | null = null; let hintTime = 0;

  const load = () => { pieces = LEVELS[level].pieces.map((p) => [...p] as Piece); moves = 0; drag = null; hint = null; hintTime = 0; win = 0; banner = 1.8; };
  const pieceAt = (p: WorldPoint) => {
    const cx = Math.floor((p.x - BX) / CELL); const cy = Math.floor((p.y - BY) / CELL);
    if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) return -1;
    return pieces.findIndex((q) => cx >= q[0] && cx < q[0] + q[2] && cy >= q[1] && cy < q[1] + q[3]);
  };
  const next = () => {
    level += 1;
    if (level >= LEVELS.length) {
      const total = stars.reduce((a, b) => a + b, 0);
      api.finish(true, Text.seaStageLockWin.replace('{counts}', counts.join('번 · ')).replace('{stars}', String(total)).replace('{max}', String(LEVELS.length * 3)));
      return;
    }
    load(); api.toast(Text.seaStageLockNext);
  };

  const stage: Stage = {
    text: {
      title: Text.seaStageLockTitle, tutorial: Text.seaStageLockTutorial.replace('{hints}', String(T.seaStages.lockHints)),
      ctrlKeys: Text.seaStageLockCtrlKeys, ctrlTouch: Text.seaStageLockCtrlTouch, chipKeys: Text.seaStageLockChipKeys, chipTouch: Text.seaStageLockChipTouch,
    },
    pad: 'puz',
    over: false,
    hold: {},
    start(nextApi) { api = nextApi; stage.over = false; level = 0; hints = T.seaStages.lockHints; stars = []; counts = []; load(); },
    update(dt) {
      hintTime = Math.max(0, hintTime - dt); banner = Math.max(0, banner - dt);
      if (win > 0) { win -= dt; if (win <= 0) next(); }
    },
    onDown(p) { if (stage.over || win > 0) return; const i = pieceAt(p); drag = i < 0 ? null : { i, sx: p.x, sy: p.y, axis: null, off: 0, neg: 0, pos: 0 }; },
    onDrag(p) {
      if (!drag) return;
      const dx = p.x - drag.sx; const dy = p.y - drag.sy;
      if (!drag.axis) {
        if (Math.hypot(dx, dy) < 4) return;
        drag.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        const ax = drag.axis === 'x' ? 1 : 0; const ay = 1 - ax; const grid = occupancy(pieces, drag.i);
        drag.neg = freeCells(pieces, drag.i, -ax, -ay, grid); drag.pos = freeCells(pieces, drag.i, ax, ay, grid);
      }
      drag.off = Math.max(-drag.neg * CELL, Math.min(drag.pos * CELL, drag.axis === 'x' ? dx : dy));
    },
    onUp() {
      const d = drag; drag = null;
      if (!d || !d.axis) return;
      const n = Math.round(d.off / CELL); if (!n) return;
      const p = pieces[d.i]; if (d.axis === 'x') p[0] += n; else p[1] += n;
      moves += 1; hint = null; hintTime = 0;
      sfx.land(); shake(0.15); dust(BX + (p[0] + p[2] / 2) * CELL, BY + (p[1] + p[3] / 2) * CELL, 4);
      if (solved(pieces)) {
        win = 1.2;
        const min = LEVELS[level].min; const s = moves <= min ? 3 : moves <= Math.ceil(min * 1.4) ? 2 : 1;
        stars.push(s); counts.push(moves);
        sfx.fanfare(); shake(0.4); floatText(90, 140, Text.seaFloatUnlocked, '#ffcf3d', 1.25);
        api.fx.burst(BX + (COLS - 0.5) * CELL, BY + (ROWS - 0.5) * CELL, '#ffd35c', 18);
        api.toast(Text.seaStageLockSolved.replace('{stars}', '★'.repeat(s) + '☆'.repeat(3 - s)).replace('{moves}', String(moves)).replace('{min}', String(min)));
      }
    },
    onReset() { if (stage.over || win > 0) return; load(); banner = 0; api.toast(Text.seaStageLockReset); },
    onHint() {
      if (stage.over || win > 0) return;
      if (hints <= 0) { api.toast(Text.seaStageLockNoHints); return; }
      const move = hintMove(pieces); if (!move) return;
      hints -= 1; hint = move; hintTime = 3.2; api.toast(Text.seaStageLockHintTip);
    },
    padLabels(keys) { return { hint: (keys ? Text.seaStageLockHintKey : Text.seaStageLockHint).replace('{n}', String(hints)), go: null }; },
    hud(): StageHud {
      return {
        chapter: Text.seaStageLockChapter, stat: Text.seaStageLockStat.replace('{moves}', String(moves)).replace('{min}', String(LEVELS[level]?.min ?? 0)), quest: Text.seaStageLockQuest,
        meters: [],
        tags: [{ label: Text.seaStageLockTagLevel.replace('{n}', String(Math.min(level + 1, LEVELS.length))).replace('{total}', String(LEVELS.length)), on: true, color: '#e04848' }, { label: Text.seaStageLockTagHints.replace('{n}', String(hints)), on: false }],
      };
    },
    draw(g, t): StageSfx | null {
      drawSewer(g, t, false);
      actor(() => {
        const bw = COLS * CELL; const bh = ROWS * CELL;
        R(g, BX - 7, BY - 7, bw + 14, bh + 14, '#5a5470'); R(g, BX - 7, BY - 7, bw + 14, 2, '#8a83b8'); R(g, BX - 5, BY - 5, bw + 10, bh + 10, '#2b2640');
        for (let cy = 0; cy < ROWS; cy += 1) for (let cx = 0; cx < COLS; cx += 1) R(g, BX + cx * CELL, BY + cy * CELL, CELL, CELL, (cx + cy) & 1 ? '#3a3556' : '#34304e');
        const hx = Math.round(BX + (COLS - 0.5) * CELL); const hy = Math.round(BY + (ROWS - 0.5) * CELL);
        circ(g, hx, hy, 14, '#6a6490'); circ(g, hx, hy, 12, '#07050d'); for (let k = -8; k <= 8; k += 4) R(g, hx + k, hy - 10, 1, 20, '#2a2545');
        if (Math.sin(t * 5) > 0 && win <= 0) { g.globalAlpha = 0.5; R(g, hx - 14, hy - 16, 28, 1, '#ffcf3d'); R(g, hx - 14, hy + 15, 28, 1, '#ffcf3d'); R(g, hx - 14, hy - 16, 1, 32, '#ffcf3d'); R(g, hx + 13, hy - 16, 1, 32, '#ffcf3d'); g.globalAlpha = 1; }
        pieces.forEach((p, i) => {
          let x = BX + p[0] * CELL; let y = BY + p[1] * CELL; const w = p[2] * CELL; const h = p[3] * CELL;
          if (drag && drag.i === i && drag.axis) { if (drag.axis === 'x') x += drag.off; else y += drag.off; }
          x = Math.round(x); y = Math.round(y);
          if (i === 0) { const r = win > 0 ? Math.round(12 * Math.max(0, win / 1.2)) : 12; cap(g, x + CELL / 2, y + CELL / 2 + (win > 0 ? (1 - win / 1.2) * 2 : 0), r); return; }
          block(g, x, y, w, h, w > CELL && h > CELL ? 't' : w > CELL ? 'b' : h > CELL ? 'g' : 'p');
          if (hint && hint[0] === i && hintTime > 0) {
            highlight(g, x, y, w, h, t);
            const sx = Math.sign(hint[1]); const sy = Math.sign(hint[2]); const o = Math.round(Math.sin(t * 10) * 2);
            const ax = Math.round(x + w / 2 + sx * (w / 2 + 6 + o)); const ay = Math.round(y + h / 2 + sy * (h / 2 + 6 + o));
            for (let q = 0; q < 4; q += 1) { if (sx) R(g, ax + sx * q, ay - 3 + q, 1, 7 - q * 2, '#ffcf3d'); else R(g, ax - 3 + q, ay + sy * q, 7 - q * 2, 1, '#ffcf3d'); }
          }
        });
        if (hint && hintTime > 0 && hint[0] === 0) { const p = pieces[0]; highlight(g, BX + p[0] * CELL, BY + p[1] * CELL, CELL, CELL, t); }
      });
      api.fx.draw(g);
      return banner > 0 ? { text: LEVELS[level]?.name ?? '', size: 'small', y: 128 } : null;
    },
  };
  return stage;
}
