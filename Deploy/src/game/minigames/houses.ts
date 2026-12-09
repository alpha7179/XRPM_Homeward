import { circ, R } from './pixel';

// Village houses: the opening's drawing of Suah's new home and the find-home stage share this art, so the clues always match.
export type Roof = 'red' | 'blue' | 'yellow' | 'green';
export type Door = 'blue' | 'green' | 'brown' | 'yellow';
export type Pot = 'sun' | 'cactus' | 'tulip';
export type HouseLook = { roof: Roof; door: Door; pot: Pot; wall?: string };

const ROOF: Record<Roof, string> = { red: '#e3524f', blue: '#4a7fd6', yellow: '#f2c14e', green: '#5fae6a' };
const ROOF_DARK: Record<Roof, string> = { red: '#b83c3a', blue: '#2f5fae', yellow: '#c9982f', green: '#3f8a4c' };
const DOOR: Record<Door, string> = { blue: '#3d7fd6', green: '#4f9f5a', brown: '#8a5a30', yellow: '#e0b040' };

export const HOME: HouseLook = { roof: 'red', door: 'blue', pot: 'sun', wall: '#fff6e0' };
export const HOUSE_W = 70;

export function pot(g: CanvasRenderingContext2D, x: number, y: number, kind: Pot) {
  R(g, x - 4, y - 7, 9, 7, '#c46a3a'); R(g, x - 5, y - 8, 11, 2, '#d9824f'); R(g, x - 4, y - 3, 9, 1, '#a8542c');
  if (kind === 'sun') {
    R(g, x, y - 20, 1, 12, '#4f8f3a'); R(g, x - 3, y - 14, 3, 1, '#5fa84a'); R(g, x + 1, y - 12, 3, 1, '#5fa84a');
    R(g, x - 3, y - 25, 7, 5, '#ffcf3d'); R(g, x - 2, y - 26, 5, 7, '#ffcf3d'); R(g, x - 1, y - 24, 3, 3, '#7a4a2a');
  } else if (kind === 'cactus') {
    R(g, x - 1, y - 19, 3, 11, '#4f9f5a'); R(g, x - 4, y - 16, 2, 5, '#4f9f5a'); R(g, x - 4, y - 12, 3, 1, '#4f9f5a');
    R(g, x + 3, y - 15, 2, 4, '#4f9f5a'); R(g, x + 2, y - 12, 2, 1, '#4f9f5a'); R(g, x, y - 18, 1, 1, '#8fd88a');
  } else {
    R(g, x, y - 16, 1, 8, '#4f8f3a'); R(g, x - 2, y - 20, 5, 4, '#ff8fb1'); R(g, x - 2, y - 21, 1, 1, '#ff8fb1'); R(g, x + 2, y - 21, 1, 1, '#ff8fb1');
  }
}

// 70 wide with the ground at gy; roof peak at gy-72, chimney top at gy-78.
export function house(g: CanvasRenderingContext2D, x: number, gy: number, h: HouseLook) {
  const wallH = 50; const top = gy - wallH; const roof = ROOF[h.roof]; const roofDark = ROOF_DARK[h.roof];
  R(g, x + 50, top - 26, 8, 14, '#9a8a7a'); R(g, x + 49, top - 28, 10, 3, '#7a6a5a');
  R(g, x + 5, top, HOUSE_W - 10, wallH, h.wall ?? '#fff1d6'); R(g, x + 5, top, HOUSE_W - 10, 3, 'rgba(0,0,0,.10)'); R(g, x + 5, gy - 3, HOUSE_W - 10, 3, 'rgba(0,0,0,.12)');
  for (let i = 0; i < 22; i += 1) { const wd = Math.round(12 + i * (HOUSE_W + 2 - 12) / 21); R(g, Math.round(x + HOUSE_W / 2 - wd / 2), top - 22 + i, wd, 1, i % 5 === 4 ? roofDark : roof); }
  R(g, x - 1, top - 1, HOUSE_W + 2, 2, roofDark);
  [[x + 11, top + 10], [x + HOUSE_W - 25, top + 10]].forEach(([wx, wy]) => {
    R(g, wx - 1, wy - 1, 16, 12, '#5a4a5a'); R(g, wx, wy, 14, 10, '#8fd3ff'); R(g, wx + 6, wy, 2, 10, '#5a4a5a'); R(g, wx + 1, wy + 1, 3, 2, '#d5f3ff');
  });
  const dx = x + HOUSE_W / 2 - 7;
  R(g, dx - 1, gy - 25, 16, 25, '#5a4a5a'); R(g, dx, gy - 24, 14, 24, DOOR[h.door]); R(g, dx + 2, gy - 21, 10, 7, 'rgba(255,255,255,.18)'); R(g, dx + 10, gy - 12, 2, 2, '#ffcf3d');
  R(g, dx - 3, gy - 1, 20, 2, '#cfc6b0');
  pot(g, x + HOUSE_W / 2 + 17, gy, h.pot);
}

// Pulsing corner brackets that point at a clue.
export function highlight(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, t: number) {
  const o = Math.round(Math.sin(t * 8) * 1.5) + 2; const c = '#ffcf3d'; const L = 7;
  x -= o; y -= o; w += o * 2; h += o * 2;
  ([[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]] as const).forEach(([px, py, sx, sy]) => {
    R(g, sx > 0 ? px : px - L, sy > 0 ? py : py - 2, L, 2, c); R(g, sx > 0 ? px : px - 2, sy > 0 ? py : py - L, 2, L, c);
  });
}

export function cloud(g: CanvasRenderingContext2D, x: number, y: number) {
  circ(g, x, y, 6, '#ffffff'); circ(g, x + 7, y + 1, 5, '#ffffff'); circ(g, x - 7, y + 2, 4, '#ffffff'); R(g, x - 11, y + 2, 24, 4, '#ffffff');
}
