import { SEA_H as H, SEA_W as W } from '../seaScentWorld';

// Pixel-art drawing helpers for minigames. Stages are authored on the 180×320 world;
// rects that touch an authored edge (sky, ground, walls, flashes) stretch to the visible screen edge.
let edgeX0 = 0;
let edgeX1 = W;
let edgeY0 = 0;
let edgeY1 = H;
let noExtend = false;

export function setPixelEdges(offX: number, offY: number, logicalW: number, logicalH: number) {
  edgeX0 = -offX; edgeX1 = logicalW - offX;
  edgeY0 = -offY; edgeY1 = logicalH - offY;
}

export function visibleEdges() {
  return { x0: edgeX0, x1: edgeX1, y0: edgeY0, y1: edgeY1 };
}

export function R(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string) {
  let left = Math.round(x); let top = Math.round(y);
  let right = left + Math.round(w); let bottom = top + Math.round(h);
  if (!noExtend) {
    if (left <= 0 && right >= W) { left = Math.min(left, edgeX0); right = Math.max(right, edgeX1); }
    else if (x === 0) left = Math.min(left, edgeX0);
    else if (x + w === W) right = Math.max(right, edgeX1);
    if (top <= 0 && bottom >= H) { top = Math.min(top, edgeY0); bottom = Math.max(bottom, edgeY1); }
    else if (y === 0) top = Math.min(top, edgeY0);
    else if (y + h === H) bottom = Math.max(bottom, edgeY1);
  }
  g.fillStyle = c;
  g.fillRect(left, top, right - left, bottom - top);
}

// Moving props keep their real size even when they touch an authored edge.
export function actor(draw: () => void) {
  const previous = noExtend;
  noExtend = true;
  draw();
  noExtend = previous;
}

// Repeats a horizontal pattern across the whole visible width.
export function tiled(g: CanvasRenderingContext2D, draw: () => void) {
  const previous = noExtend;
  noExtend = true;
  for (let tile = Math.floor(edgeX0 / W); tile * W < edgeX1; tile += 1) {
    g.save(); g.translate(tile * W, 0); draw(); g.restore();
  }
  noExtend = previous;
}

export function circ(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, c: string) {
  g.fillStyle = c;
  for (let y = -r; y <= r; y += 1) { const w = Math.floor(Math.sqrt(r * r - y * y)); g.fillRect(Math.round(cx) - w, Math.round(cy) + y, w * 2 + 1, 1); }
}

export function ell(g: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, c: string) {
  g.fillStyle = c;
  for (let y = -ry; y <= ry; y += 1) { const w = Math.floor(rx * Math.sqrt(1 - (y / ry) * (y / ry))); g.fillRect(Math.round(cx) - w, Math.round(cy) + y, w * 2 + 1, 1); }
}

export function rng(seed: number) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function shadow(g: CanvasRenderingContext2D, x: number, y: number, w: number) {
  g.globalAlpha = 0.28; ell(g, Math.round(x), Math.round(y), w, 2, '#140f28'); g.globalAlpha = 1;
}

export function sparkle(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  R(g, x - s, y, 2 * s + 1, 1, '#ffffff'); R(g, x, y - s, 1, 2 * s + 1, '#ffffff');
}

export function bld(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, body: string, dark: string, seed: number) {
  R(g, x, y, w, h, body); R(g, x, y, w, 3, dark); R(g, x, y + h - 5, w, 5, dark);
  const r = rng(seed);
  for (let wy = y + 14; wy < y + h - 14; wy += 13) for (let wx = x + 5; wx < x + w - 8; wx += 11) {
    const v = r(); R(g, wx, wy, 6, 8, v < 0.42 ? '#ffd36b' : v < 0.58 ? '#8fe3ff' : '#2a2450'); R(g, wx, wy + 8, 6, 1, dark);
  }
}

export function sunflower(g: CanvasRenderingContext2D, x: number, y: number) {
  R(g, x, y, 1, 6, '#4f8f3a'); R(g, x - 2, y + 3, 2, 1, '#5fa84a'); R(g, x - 1, y - 4, 3, 7, '#ffcf3d');
  R(g, x - 3, y - 2, 7, 3, '#ffcf3d'); R(g, x - 2, y - 3, 5, 5, '#ffcf3d'); R(g, x - 1, y - 2, 3, 3, '#7a4a2a');
}

// Tiny 3×5 pixel digits for score pops and on-canvas counters.
const DIGITS: Record<string, string> = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
  5: '111100111001111', 6: '111100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001111', '+': '000010111010000', m: '000000111111101',
};

export function pxText(g: CanvasRenderingContext2D, str: string, x: number, y: number, c: string, outline = false) {
  const pass = (ox: number, oy: number, color: string) => {
    let cx = x;
    for (const ch of str) {
      const mask = DIGITS[ch];
      if (mask) for (let i = 0; i < 15; i += 1) if (mask[i] === '1') R(g, cx + (i % 3) + ox, y + Math.floor(i / 3) + oy, 1, 1, color);
      cx += 4;
    }
  };
  if (outline) { pass(-1, 0, '#2b2140'); pass(1, 0, '#2b2140'); pass(0, -1, '#2b2140'); pass(0, 1, '#2b2140'); }
  pass(0, 0, c);
}

type Particle = { x: number; y: number; vx: number; vy: number; life: number; c: string };
type Pop = { x: number; y: number; txt: string; c: string; life: number };

// Burst particles and floating score pops shared by every stage.
export class Fx {
  parts: Particle[] = [];
  pops: Pop[] = [];

  clear() { this.parts = []; this.pops = []; }

  burst(x: number, y: number, c: string, n: number) {
    for (let i = 0; i < n; i += 1) {
      const angle = Math.random() * Math.PI * 2; const speed = 20 + Math.random() * 30;
      this.parts.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 15, life: 0.7, c });
    }
  }

  pop(x: number, y: number, txt: string, c: string) { this.pops.push({ x, y, txt, c, life: 0.9 }); }

  step(dt: number) {
    for (const p of this.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 60 * dt; p.life -= dt; }
    this.parts = this.parts.filter((p) => p.life > 0);
    for (const p of this.pops) { p.y -= 18 * dt; p.life -= dt; }
    this.pops = this.pops.filter((p) => p.life > 0);
  }

  draw(g: CanvasRenderingContext2D, ox = 0) {
    actor(() => {
      for (const p of this.parts) { g.globalAlpha = Math.max(0, p.life / 0.7); R(g, p.x - ox, p.y, 2, 2, p.c); }
      for (const p of this.pops) { g.globalAlpha = Math.min(1, p.life * 2); pxText(g, p.txt, Math.round(p.x - ox - p.txt.length * 2), Math.round(p.y), p.c, true); }
    });
    g.globalAlpha = 1;
  }
}
