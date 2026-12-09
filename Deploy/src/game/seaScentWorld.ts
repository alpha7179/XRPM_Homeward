import { SPRITES } from './seaScentSprites';
import { drawCat } from './seaCatActor';
import { T } from './adventureConfig';
import type { ViewportLayout } from './seaScentViewport';

export const BASE_W = 180;
export const BASE_H = 320;
export const SEA_W = BASE_W;
export const SEA_H = BASE_H;
export type Point = { x: number; y: number };
export type Rect = [number, number, number, number];
export type Area = {
  title: string;
  npc: 'gugu' | 'mongsil' | 'chizu' | 'kkwak' | 'kkiruk';
  npcAt: Point;
  item: 'cap' | 'ball' | 'cheese' | 'duck' | 'shell';
  items: Point[];
  start: Point;
  exit: Rect;
  obstacles: Rect[];
};

// Internal authored geometry and pixel colors from the supplied world fragment.
export const AREAS: Area[] = [
  { title: 'scene1', npc: 'gugu', npcAt: { x: 132, y: 126 }, item: 'cap', items: [{ x: 62, y: 224 }, { x: 22, y: 130 }, { x: 164, y: 116 }], start: { x: 90, y: 300 }, exit: [78, 22, 24, 16], obstacles: [[0, 0, 75, 96], [105, 0, 75, 96], [0, 232, 40, 88], [140, 244, 40, 76], [118, 208, 20, 13], [48, 292, 28, 7]] },
  { title: 'scene2', npc: 'mongsil', npcAt: { x: 136, y: 152 }, item: 'ball', items: [{ x: 30, y: 206 }, { x: 160, y: 288 }, { x: 60, y: 84 }], start: { x: 90, y: 300 }, exit: [76, 22, 28, 16], obstacles: [[16, 134, 60, 34], [146, 74, 8, 8], [21, 49, 8, 8], [156, 199, 8, 8], [24, 244, 8, 8], [121, 24, 8, 8], [118, 262, 26, 8]] },
  { title: 'scene3', npc: 'chizu', npcAt: { x: 74, y: 240 }, item: 'cheese', items: [{ x: 14, y: 102 }, { x: 104, y: 196 }, { x: 50, y: 150 }], start: { x: 60, y: 300 }, exit: [110, 44, 22, 30], obstacles: [[132, 0, 48, 320], [16, 62, 10, 10], [16, 172, 10, 10], [86, 112, 10, 10], [34, 226, 26, 18], [52, 38, 26, 8]] },
  { title: 'scene4', npc: 'kkwak', npcAt: { x: 70, y: 166 }, item: 'duck', items: [{ x: 24, y: 292 }, { x: 162, y: 172 }, { x: 116, y: 84 }], start: { x: 95, y: 300 }, exit: [82, 22, 26, 16], obstacles: [[0, 128, 82, 20], [108, 128, 72, 20], [0, 176, 56, 52], [132, 196, 48, 60], [0, 30, 50, 60], [136, 24, 44, 66]] },
  { title: 'scene5', npc: 'kkiruk', npcAt: { x: 118, y: 176 }, item: 'shell', items: [{ x: 112, y: 262 }, { x: 126, y: 108 }, { x: 104, y: 302 }], start: { x: 60, y: 305 }, exit: [34, 60, 24, 10], obstacles: [[8, 16, 74, 44], [8, 150, 44, 36], [108, 20, 18, 40], [136, 0, 44, 320]] },
];

const COLORS = {
  ink: '#2b2140', paper: '#fff4dc', cream: '#fff1d6', night: '#1b1830',
  green: '#79b24f', greenDark: '#3f8f4f', road: '#24213d', dirt: '#efd9a0',
};

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy += 1) {
    const width = Math.floor(Math.sqrt(r * r - dy * dy));
    ctx.fillRect(x - width, y + dy, width * 2 + 1, 1);
  }
}

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string) {
  ctx.fillStyle = color;
  for (let dy = -ry; dy <= ry; dy += 1) {
    const width = Math.floor(rx * Math.sqrt(1 - (dy / ry) ** 2));
    ctx.fillRect(x - width, y + dy, width * 2 + 1, 1);
  }
}

function building(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, shade: string, seed: number) {
  rect(ctx, x, y, w, h, color); rect(ctx, x, y, w, 3, shade); rect(ctx, x, y + h - 5, w, 5, shade);
  for (let wy = y + 14; wy < y + h - 14; wy += 13) for (let wx = x + 5; wx < x + w - 8; wx += 11) {
    const lit = ((wx * 13 + wy * 7 + seed) % 9);
    rect(ctx, wx, wy, 6, 8, lit < 4 ? '#ffd36b' : lit < 6 ? '#8fe3ff' : '#2a2450');
    rect(ctx, wx, wy + 8, 6, 1, shade);
  }
}

function tree(ctx: CanvasRenderingContext2D, x: number, y: number) {
  rect(ctx, x - 2, y - 7, 4, 8, '#7a5230');
  circle(ctx, x, y - 15, 11, '#3f8f4f'); circle(ctx, x - 3, y - 18, 6, '#5fb35f'); circle(ctx, x + 4, y - 12, 4, '#4ea457');
  rect(ctx, x - 6, y - 21, 2, 2, '#8fd88a');
}

function sunflower(ctx: CanvasRenderingContext2D, x: number, y: number) {
  rect(ctx, x, y, 1, 6, '#4f8f3a'); rect(ctx, x - 2, y + 3, 2, 1, '#5fa84a');
  rect(ctx, x - 1, y - 4, 3, 7, '#ffcf3d'); rect(ctx, x - 3, y - 2, 7, 3, '#ffcf3d');
  rect(ctx, x - 2, y - 3, 5, 5, '#ffcf3d'); rect(ctx, x - 1, y - 2, 3, 3, '#7a4a2a');
}

function fieldPatch(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number) {
  rect(ctx, x, y, w, h, '#79b24f');
  for (let yy = y + 5; yy < y + h - 4; yy += 8) for (let xx = x + 4; xx < x + w - 3; xx += 7) {
    sunflower(ctx, xx + ((xx * 7 + yy * 3 + seed) % 3), yy + ((xx + yy + seed) % 3));
  }
}

function grass(ctx: CanvasRenderingContext2D, base: string, fleck: string, seed: number, width = SEA_W, height = SEA_H) {
  rect(ctx, 0, 0, width, height, base);
  for (let i = 0; i < Math.ceil(260 * width * height / (SEA_W * SEA_H)); i += 1) {
    const x = (i * 73 + seed * 17) % width;
    const y = (i * 127 + seed * 31) % height;
    rect(ctx, x, y, 2, 1, fleck);
  }
}

function drawNight(ctx: CanvasRenderingContext2D) {
  rect(ctx, 0, 0, SEA_W, SEA_H, '#3b3566');
  for (let y = 100; y < 148; y += 10) rect(ctx, 0, y, SEA_W, 1, '#342f5c');
  for (let y = 206; y < SEA_H; y += 10) rect(ctx, 0, y, SEA_W, 1, '#342f5c');
  for (let x = 6; x < SEA_W; x += 14) { rect(ctx, x, 96, 1, 52, '#37315f'); rect(ctx, x, 202, 1, 118, '#37315f'); }
  rect(ctx, 0, 150, SEA_W, 50, COLORS.road); rect(ctx, 0, 148, SEA_W, 2, '#6a62a3'); rect(ctx, 0, 200, SEA_W, 2, '#6a62a3');
  for (let x = 0; x < SEA_W; x += 16) rect(ctx, x + 2, 174, 8, 2, '#6c6699');
  for (let x = 70; x < 110; x += 8) rect(ctx, x, 153, 5, 44, '#cfc9ee');
  rect(ctx, 75, 0, 30, 96, '#2c284f'); ellipse(ctx, 88, 70, 7, 3, '#3d3a72');
  building(ctx, 0, 0, 75, 96, '#4a3f7d', '#3a3166', 7); building(ctx, 105, 0, 75, 96, '#5d3f73', '#48305a', 11);
  rect(ctx, 0, 232, 40, 88, '#7a4a6a');
  for (let x = 0; x < 40; x += 6) { rect(ctx, x, 232, 3, 9, '#ff6f7d'); rect(ctx, x + 3, 232, 3, 9, '#fff1e0'); }
  rect(ctx, 4, 250, 32, 20, '#ffd36b'); rect(ctx, 6, 252, 10, 16, '#ffe9a8'); rect(ctx, 14, 290, 12, 30, '#4a2a40');
  rect(ctx, 140, 244, 40, 76, '#3f5a8a');
  for (let y = 256; y < 310; y += 14) { rect(ctx, 146, y, 10, 8, '#8fe3ff'); rect(ctx, 164, y, 10, 8, '#2a2450'); }
  rect(ctx, 118, 208, 20, 13, '#3f8f6a'); rect(ctx, 118, 208, 20, 3, '#2f6f52');
  rect(ctx, 48, 292, 28, 3, '#a8743f'); rect(ctx, 48, 296, 28, 2, '#8a5a30'); rect(ctx, 50, 298, 2, 2, '#5a3a20'); rect(ctx, 72, 298, 2, 2, '#5a3a20');
  rect(ctx, 62, 100, 2, 24, '#8a83b8'); rect(ctx, 152, 206, 2, 24, '#8a83b8');
}

function drawPark(ctx: CanvasRenderingContext2D) {
  grass(ctx, '#86d06f', '#6fbb5d', 3);
  rect(ctx, 78, 0, 26, SEA_H, '#efd9a0'); rect(ctx, 104, 142, 76, 18, '#efd9a0');
  for (let i = 0; i < 70; i += 1) rect(ctx, 78 + ((i * 7) % 24), (i * 47) % SEA_H, 2, 1, '#dcc183');
  ellipse(ctx, 46, 150, 32, 20, '#3b8fc0'); ellipse(ctx, 46, 150, 29, 17, '#5ab6e0');
  ellipse(ctx, 40, 145, 6, 3, '#9fe0f5'); circle(ctx, 60, 158, 3, '#5fb35f'); circle(ctx, 30, 156, 2, '#5fb35f');
  for (let i = 0; i < 40; i += 1) {
    const x = (i * 67 + 19) % SEA_W; const y = 28 + ((i * 89 + 37) % 280);
    if (x < 76 || x > 106) rect(ctx, x, y, 2, 2, i % 2 ? '#ff9fc0' : '#fff3a0');
  }
  [[150, 80], [25, 55], [160, 205], [28, 250], [125, 30]].forEach(([x, y]) => tree(ctx, x, y));
  rect(ctx, 118, 262, 26, 3, '#a8743f'); rect(ctx, 118, 266, 26, 2, '#8a5a30');
}

function drawStation(ctx: CanvasRenderingContext2D) {
  rect(ctx, 0, 0, 128, SEA_H, '#d8c7b0');
  for (let y = 0; y < SEA_H; y += 12) rect(ctx, 0, y, 128, 1, '#c7b499');
  for (let x = 0; x < 128; x += 12) rect(ctx, x, 0, 1, SEA_H, '#c7b499');
  rect(ctx, 118, 0, 5, SEA_H, '#f2c94c');
  for (let y = 2; y < SEA_H; y += 4) rect(ctx, 119, y, 3, 1, '#d9a92f');
  rect(ctx, 124, 0, 4, SEA_H, '#9b8a74'); rect(ctx, 128, 0, 52, SEA_H, '#6d6259');
  for (let y = 0; y < SEA_H; y += 9) rect(ctx, 130, y, 48, 3, '#5a4636');
  rect(ctx, 138, 0, 2, SEA_H, '#b8b8c8'); rect(ctx, 170, 0, 2, SEA_H, '#b8b8c8');
  rect(ctx, 132, 6, 46, 116, '#c45a4a'); rect(ctx, 132, 6, 46, 4, '#a0443a'); rect(ctx, 132, 118, 46, 4, '#a0443a');
  for (let y = 14; y < 112; y += 8) rect(ctx, 134, y, 42, 1, '#a8483c');
  rect(ctx, 128, 42, 10, 34, '#2a1a1a'); rect(ctx, 130, 46, 6, 26, '#ffb76b'); rect(ctx, 131, 62, 4, 6, '#b98a52');
  rect(ctx, 132, 128, 46, 124, '#3f7cc4'); rect(ctx, 132, 128, 46, 4, '#2f5f9a');
  for (let y = 140; y < 244; y += 20) rect(ctx, 136, y, 38, 10, '#ffe2a8');
  [[16, 62], [16, 172], [86, 112]].forEach(([x, y]) => { rect(ctx, x, y, 10, 10, '#a0907c'); rect(ctx, x + 1, y + 1, 8, 3, '#b8a892'); rect(ctx, x, y + 8, 10, 2, '#7d6f5e'); });
  rect(ctx, 34, 226, 26, 18, '#b98a52'); rect(ctx, 34, 226, 26, 2, '#d9a86c'); rect(ctx, 46, 226, 2, 18, '#8a6338'); rect(ctx, 34, 234, 26, 1, '#8a6338');
  rect(ctx, 52, 38, 26, 3, '#6a5040'); rect(ctx, 52, 42, 26, 2, '#4f3a2e');
  rect(ctx, 8, 8, 40, 12, '#2f5f9a'); rect(ctx, 10, 10, 36, 8, '#fff4dc'); rect(ctx, 13, 12, 4, 4, '#2f5f9a'); rect(ctx, 20, 13, 20, 2, '#2f5f9a');
}

function drawFields(ctx: CanvasRenderingContext2D) {
  grass(ctx, '#a8d86e', '#93c75c', 21);
  rect(ctx, 82, 0, 26, SEA_H, '#d8b07a');
  for (let i = 0; i < 60; i += 1) rect(ctx, 82 + ((i * 13) % 24), (i * 59) % SEA_H, 2, 1, '#c49a62');
  rect(ctx, 0, 128, SEA_W, 20, '#6cc3e8'); rect(ctx, 0, 128, SEA_W, 2, '#4fa3cc'); rect(ctx, 0, 146, SEA_W, 2, '#9fe0f5');
  rect(ctx, 80, 126, 30, 24, '#a8743f');
  for (let x = 82; x < 108; x += 5) rect(ctx, x, 127, 1, 22, '#8a5a30');
  rect(ctx, 80, 126, 30, 2, '#6a4422'); rect(ctx, 80, 148, 30, 2, '#6a4422');
  fieldPatch(ctx, 0, 176, 56, 52, 1); fieldPatch(ctx, 132, 196, 48, 60, 2);
  fieldPatch(ctx, 0, 30, 50, 60, 3); fieldPatch(ctx, 136, 24, 44, 66, 4);
  for (let y = 160; y < SEA_H; y += 16) rect(ctx, 112, y, 2, 6, '#a8743f');
}

function drawVillage(ctx: CanvasRenderingContext2D) {
  grass(ctx, '#9fd98a', '#8bc877', 31); rect(ctx, 100, 0, 36, SEA_H, '#f3dca2');
  for (let i = 0; i < 80; i += 1) rect(ctx, 100 + ((i * 11) % 36), (i * 43) % SEA_H, 1, 1, '#e2c27f');
  rect(ctx, 136, 0, 44, SEA_H, '#3fa7d6'); rect(ctx, 160, 0, 20, SEA_H, '#2f86c4');
  for (let y = 64; y < SEA_H; y += 10) rect(ctx, 38, y, 20, 1, '#cfc6b0');
  rect(ctx, 38, 60, 20, 260, '#e3dccb'); rect(ctx, 47, 60, 1, 260, '#cfc6b0');
  rect(ctx, 8, 16, 74, 20, '#e86a5a');
  for (let y = 19; y < 36; y += 4) rect(ctx, 8, y, 74, 1, '#c9524a');
  rect(ctx, 8, 16, 74, 2, '#a8403a'); rect(ctx, 12, 36, 66, 24, '#fff1d6');
  rect(ctx, 18, 40, 12, 9, '#8fd3ff'); rect(ctx, 60, 40, 12, 9, '#8fd3ff');
  rect(ctx, 18, 44, 12, 1, '#fff1d6'); rect(ctx, 60, 44, 12, 1, '#fff1d6');
  rect(ctx, 37, 44, 18, 16, '#3d7fd6');
  for (let x = 40; x < 54; x += 4) rect(ctx, x, 46, 2, 14, '#2f62ad');
  rect(ctx, 37, 44, 18, 2, '#2f62ad');
  for (let x = 8; x < 82; x += 5) if (x < 34 || x > 58) rect(ctx, x, 58, 2, 5, '#fff8ec');
  rect(ctx, 8, 59, 26, 1, '#fff8ec'); rect(ctx, 58, 59, 24, 1, '#fff8ec');
  rect(ctx, 8, 150, 44, 16, '#6a8fd0');
  for (let y = 153; y < 166; y += 4) rect(ctx, 8, y, 44, 1, '#5476b8');
  rect(ctx, 12, 166, 36, 20, '#fff1d6'); rect(ctx, 26, 172, 8, 14, '#a8743f');
  for (let i = 0; i < 7; i += 1) { rect(ctx, 108, 20 + i * 6, 18, 3, i % 2 ? '#ffffff' : '#e3524f'); rect(ctx, 108, 23 + i * 6, 18, 3, i % 2 ? '#e3524f' : '#ffffff'); }
  rect(ctx, 106, 16, 22, 5, '#3a3340'); rect(ctx, 110, 10, 14, 7, '#3a3340');
  for (let i = 0; i < 34; i += 1) {
    const x = (i * 41 + 7) % 96; const y = 70 + ((i * 67 + 9) % 240);
    if (x < 34 || x > 60) rect(ctx, x, y, 2, 2, i % 2 ? '#ff9fc0' : '#ffffff');
  }
}

const backgroundDrawers = [drawNight, drawPark, drawStation, drawFields, drawVillage];
const backgroundCache: HTMLCanvasElement[] = [];

function background(index: number) {
  if (!backgroundCache[index]) {
    const canvas = document.createElement('canvas'); canvas.width = SEA_W; canvas.height = SEA_H;
    backgroundDrawers[index](canvas.getContext('2d')!); backgroundCache[index] = canvas;
  }
  return backgroundCache[index];
}

export type Car = { x: number; y: number; w: number; h: number; speed: number; color: string };
export const makeCars = (): Car[] => [
  { x: -30, y: 156, w: 30, h: 14, speed: T.advanced.seaCarSpeedOne, color: '#ff7a59' },
  { x: 200, y: 180, w: 30, h: 14, speed: T.advanced.seaCarSpeedTwo, color: '#4fc3f7' },
];

export type DrawState = {
  x: number; y: number; facing: number; moving: boolean; taken: number[]; quest: 'new' | 'active' | 'ready' | 'done';
  cars: Car[]; showSuah: boolean; elapsed: number; catName: string;
  // Cat animation: step phase, walking sideways, squashed after a bump/turn, idle blink.
  walk: number; side: boolean; squashed: boolean; blinking: boolean;
};

function drawExit(ctx: CanvasRenderingContext2D, area: Area, elapsed: number, open: boolean) {
  const [x, y, w, h] = area.exit;
  rect(ctx, x - 2, y - 2, w + 4, h + 4, open ? '#ffe9a8' : '#2b2140');
  rect(ctx, x, y, w, h, open ? '#fff6a0' : '#60435f');
  if (open) {
    for (let k = 0; k < 5; k += 1) rect(ctx, x + Math.floor(w / 2) - k, y + k, k * 2 + 1, 1, '#ffffff');
  } else {
    rect(ctx, x + Math.floor(w / 2) - 1, y + 3, 2, h - 6, '#2b2140');
  }
}

function drawCar(ctx: CanvasRenderingContext2D, car: Car) {
  rect(ctx, car.x, car.y, car.w, car.h, car.color);
  rect(ctx, car.x + 8, car.y + 2, car.w - 16, car.h - 4, '#2a2450');
  const front = car.speed > 0 ? car.x + car.w - 2 : car.x;
  rect(ctx, front, car.y + 2, 2, 3, '#fff3a0'); rect(ctx, front, car.y + car.h - 5, 2, 3, '#fff3a0');
  rect(ctx, car.x + 5, car.y + car.h - 1, 6, 2, '#2b2140'); rect(ctx, car.x + car.w - 11, car.y + car.h - 1, 6, 2, '#2b2140');
}

function drawBubble(ctx: CanvasRenderingContext2D, x: number, y: number, elapsed: number, excited: boolean) {
  const bob = Math.round(Math.sin(elapsed * 5));
  rect(ctx, x - 5, y - 10 + bob, 11, 10, '#2b2140'); rect(ctx, x - 4, y - 9 + bob, 9, 8, excited ? '#ffcf3d' : '#fff4dc');
  rect(ctx, x - 1, y + bob, 3, 2, '#2b2140');
  if (excited) { rect(ctx, x, y - 8 + bob, 1, 4, '#2b2140'); rect(ctx, x, y - 3 + bob, 1, 1, '#2b2140'); }
  else { rect(ctx, x - 3, y - 5 + bob, 1, 1, '#2b2140'); rect(ctx, x, y - 5 + bob, 1, 1, '#2b2140'); rect(ctx, x + 3, y - 5 + bob, 1, 1, '#2b2140'); }
}

export function drawScene(ctx: CanvasRenderingContext2D, areaIndex: number, state: DrawState) {
  const area = AREAS[areaIndex];
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(background(areaIndex), 0, 0);
  const { elapsed } = state;
  if (areaIndex === 0) {
    if (Math.sin(elapsed * 9) > -0.85) { rect(ctx, 14, 84, 36, 9, '#ff5fa2'); rect(ctx, 16, 86, 32, 5, '#ffd0e6'); }
    state.cars.forEach((car) => drawCar(ctx, car));
  }
  if (areaIndex === 1) {
    for (let k = 0; k < 3; k += 1) rect(ctx, 30 + k * 6 + Math.sin(elapsed + k) * 4, 140 + k * 8 + Math.sin(elapsed * 1.5 + k) * 2, 8, 1, '#d5f3ff');
  }
  if (areaIndex === 2) { ctx.globalAlpha = 0.6 + 0.3 * Math.sin(elapsed * 6); rect(ctx, 130, 46, 6, 26, '#ffd08a'); ctx.globalAlpha = 1; }
  if (areaIndex === 3) for (let k = 0; k < 8; k += 1) rect(ctx, (elapsed * 14 + k * 24) % (SEA_W + 10) - 5, 133 + (k % 3) * 4, 5, 1, '#bdeaf8');
  if (areaIndex === 4) {
    for (let y = 0; y < SEA_H; y += 4) rect(ctx, 134 + Math.round(Math.sin(elapsed * 2 + y * 0.15) * 2), y, 3, 2, '#e9f8ff');
    for (let k = 0; k < 10; k += 1) rect(ctx, 144 + (k * 13) % 32, (k * 37 + elapsed * 6) % SEA_H, 4, 1, '#7cc8ea');
    const by = 236 + Math.round(Math.sin(elapsed * 1.6));
    rect(ctx, 152, by, 18, 5, '#a8743f'); rect(ctx, 154, by + 5, 14, 2, '#7a5230'); rect(ctx, 160, by - 10, 1, 10, '#fff'); rect(ctx, 161, by - 9, 6, 7, '#fff4dc');
  }

  drawExit(ctx, area, elapsed, state.quest === 'done' && (areaIndex !== 4 || state.showSuah));
  if (areaIndex === 1) {
    // A small park bench sits in the lower-right clearing.
    rect(ctx, 118, 262, 26, 3, '#a8743f'); rect(ctx, 118, 266, 3, 8, '#8a5a30'); rect(ctx, 141, 266, 3, 8, '#8a5a30');
  }

  const drawables: Array<{ y: number; draw: () => void }> = [];
  const npcSprite = areaIndex === 4 && state.showSuah ? SPRITES.suah : SPRITES[area.npc];
  const npcPoint = areaIndex === 4 && state.showSuah ? { x: 46, y: 78 } : area.npcAt;
  drawables.push({ y: npcPoint.y, draw: () => ctx.drawImage(npcSprite, Math.round(npcPoint.x - 8), Math.round(npcPoint.y - 16 + (Math.sin(elapsed * 2.5) > 0 ? -1 : 0))) });
  if (state.quest === 'active') area.items.forEach((point, index) => {
    if (state.taken.includes(index)) return;
    drawables.push({ y: point.y + 4, draw: () => {
      ellipse(ctx, point.x, point.y + 5, 3, 1, '#140f28');
      ctx.drawImage(SPRITES[area.item], Math.round(point.x - 4), Math.round(point.y - 4 + Math.sin(elapsed * 4 + index) * 1.5));
      if (Math.sin(elapsed * 6 + index * 2) > 0.7) rect(ctx, point.x + 3, point.y - 6, 1, 1, '#fff');
    } });
  });
  if (areaIndex === 3 && state.quest === 'ready') [0, 1, 2].forEach((index) => {
    const point = { x: 108 + index * 9, y: 186 + index * 7 };
    drawables.push({ y: point.y, draw: () => ctx.drawImage(SPRITES.duck, point.x - 4, point.y - 8 + (Math.sin(elapsed * 8 + index) > 0 ? -1 : 0)) });
  });
  if (areaIndex === 3 && state.quest === 'done') [0, 1, 2].forEach((index) => {
    const point = { x: area.npcAt.x + (index - 1) * 12, y: area.npcAt.y + index * 3 };
    drawables.push({ y: point.y, draw: () => ctx.drawImage(SPRITES.duck, point.x - 4, point.y - 8 + Math.sin(elapsed * 5 + index)) });
  });
  drawables.push({ y: state.y, draw: () => drawCat(ctx, state.x, state.y, { dir: state.facing, moving: state.moving, side: state.side, walk: state.walk, squashed: state.squashed, blinking: state.blinking }, elapsed) });
  drawables.sort((a, b) => a.y - b.y).forEach((entity) => entity.draw());

  if (state.quest === 'new' || state.quest === 'ready') drawBubble(ctx, npcPoint.x, npcPoint.y - 17, elapsed, true);
  else if (state.quest === 'active') drawBubble(ctx, npcPoint.x, npcPoint.y - 17, elapsed, false);
  if (state.quest === 'done' && areaIndex < 4) {
    const [x, y, w] = area.exit;
    if (Math.sin(elapsed * 6) > -0.3) rect(ctx, x + Math.floor(w / 2) - 2, y + 3, 5, 5, '#fff6a0');
  }
}

function intersects(x: number, y: number, w: number, h: number, obstacle: Rect) {
  return x < obstacle[0] + obstacle[2] && x + w > obstacle[0] && y < obstacle[1] + obstacle[3] && y + h > obstacle[1];
}

export function worldBounds(layout: ViewportLayout) {
  return {
    minX: layout.frameLogicalX - layout.offX,
    minY: layout.frameLogicalY - layout.offY,
    maxX: layout.frameLogicalX + layout.frameLogicalW - layout.offX,
    maxY: layout.frameLogicalY + layout.frameLogicalH - layout.offY,
  };
}

export function expandedObstacles(areaIndex: number, layout: ViewportLayout): Rect[] {
  const obstacles: Rect[] = [];
  const bounds = worldBounds(layout); const minX = bounds.minX; const maxX = bounds.maxX;
  if (areaIndex === 0) {
    const firstBuildingX = Math.ceil(layout.frameLogicalX / 28) * 28;
    for (let sx = firstBuildingX; sx < layout.frameLogicalX + layout.frameLogicalW; sx += 28) {
      if (sx >= layout.offX && sx < layout.offX + SEA_W) continue;
      const h = 36 + ((sx * 17) % 56);
      obstacles.push([sx - layout.offX, 96 - h, 22, h]);
    }
    const firstLampX = 24 + Math.ceil((layout.frameLogicalX - 24) / 72) * 72;
    for (let sx = firstLampX; sx < layout.frameLogicalX + layout.frameLogicalW; sx += 72) {
      if (sx >= layout.offX && sx < layout.offX + SEA_W) continue;
      obstacles.push([sx - layout.offX - 1, 100, 4, 24]);
    }
  } else if (areaIndex === 1) {
    const firstTreeX = 20 + Math.ceil((layout.frameLogicalX - 20) / 58) * 58;
    for (let sx = firstTreeX; sx < layout.frameLogicalX + layout.frameLogicalW; sx += 58) {
      if (sx >= layout.offX && sx < layout.offX + SEA_W) continue;
      const x = sx - layout.offX; const y = 100 + (sx % 4) * 37;
      obstacles.push([x - 17, y - 26, 34, 41]);
    }
  } else if (areaIndex === 2 && maxX > SEA_W) {
    obstacles.push([SEA_W, 0, maxX - SEA_W, SEA_H]);
  } else if (areaIndex === 3) {
    if (minX < 0) obstacles.push([minX, 128, Math.min(0, maxX) - minX, 20]);
    if (maxX > SEA_W) obstacles.push([SEA_W, 128, maxX - SEA_W, 20]);
  } else if (areaIndex === 4) {
    if (maxX > SEA_W) obstacles.push([SEA_W, 0, maxX - SEA_W, SEA_H]);
    for (const x of [minX + 14, minX + 82]) if (x + 58 < 0) obstacles.push([x, 58, 52, 32]);
  }
  return obstacles;
}

export function nearestWalkable(areaIndex: number, point: Point, quest: DrawState['quest'], talkToSuah: boolean, layout: ViewportLayout): Point {
  const step = 6; const cols = Math.ceil(layout.frameLogicalW / step); const rows = Math.ceil(layout.frameLogicalH / step);
  const bounds = worldBounds(layout);
  const indexOf = (x: number, y: number) => y * cols + x;
  const pointOf = (index: number): Point => ({ x: bounds.minX + (index % cols) * step + step / 2, y: bounds.minY + Math.floor(index / cols) * step + step / 2 });
  const sx = Math.min(cols - 1, Math.max(0, Math.floor((point.x - bounds.minX) / step)));
  const sy = Math.min(rows - 1, Math.max(0, Math.floor((point.y - bounds.minY) / step)));
  const start = indexOf(sx, sy); const queue = [start]; const seen = new Set(queue);
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor]; const candidate = pointOf(current);
    if (canStand(areaIndex, candidate.x, candidate.y, quest, talkToSuah, layout)) return candidate;
    const x = current % cols; const y = Math.floor(current / cols);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx; const ny = y + dy; const next = indexOf(nx, ny);
      if (nx >= 0 && nx < cols && ny >= 0 && ny < rows && !seen.has(next)) { seen.add(next); queue.push(next); }
    }
  }
  return AREAS[areaIndex].start;
}

export function canStand(areaIndex: number, x: number, y: number, quest: DrawState['quest'], talkToSuah: boolean, layout: ViewportLayout) {
  const area = AREAS[areaIndex];
  const halfW = T.seaPlayer.hitboxW / 2; const halfH = T.seaPlayer.hitboxH / 2;
  const bounds = worldBounds(layout);
  if (x - halfW < bounds.minX + 2 || x + halfW > bounds.maxX - 2 || y - halfH < bounds.minY + 2 || y + halfH > bounds.maxY - 2) return false;
  if ([...area.obstacles, ...expandedObstacles(areaIndex, layout)].some((obstacle) => intersects(x - halfW, y - halfH, halfW * 2, halfH * 2, obstacle))) return false;
  if (intersects(x - halfW, y - halfH, halfW * 2, halfH * 2, [area.npcAt.x - T.advanced.seaNpcBlockW / 2, area.npcAt.y - T.advanced.seaNpcBlockH / 2, T.advanced.seaNpcBlockW, T.advanced.seaNpcBlockH])) return false;
  if (areaIndex === 4 && talkToSuah && intersects(x - halfW, y - halfH, halfW * 2, halfH * 2, [46 - T.advanced.seaNpcBlockW / 2, 78 - T.advanced.seaNpcBlockH / 2, T.advanced.seaNpcBlockW, T.advanced.seaNpcBlockH])) return false;
  if (intersects(x - halfW, y - halfH, halfW * 2, halfH * 2, area.exit) && (quest !== 'done' || (areaIndex === 4 && !talkToSuah))) return false;
  return true;
}

export function findRoute(areaIndex: number, start: Point, end: Point, quest: DrawState['quest'], talkToSuah: boolean, layout: ViewportLayout): Point[] {
  const step = 6; const cols = Math.ceil(layout.frameLogicalW / step); const rows = Math.ceil(layout.frameLogicalH / step);
  const bounds = worldBounds(layout);
  const indexOf = (x: number, y: number) => y * cols + x;
  const pointOf = (index: number): Point => ({ x: bounds.minX + (index % cols) * step + step / 2, y: bounds.minY + Math.floor(index / cols) * step + step / 2 });
  const nearest = (point: Point) => {
    const sx = Math.min(cols - 1, Math.max(0, Math.floor((point.x - bounds.minX) / step)));
    const sy = Math.min(rows - 1, Math.max(0, Math.floor((point.y - bounds.minY) / step)));
    const queue = [indexOf(sx, sy)]; const seen = new Set(queue);
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const current = queue[cursor]; const candidate = pointOf(current);
      if (canStand(areaIndex, candidate.x, candidate.y, quest, talkToSuah, layout)) return current;
      const x = current % cols; const y = Math.floor(current / cols);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx; const ny = y + dy; const next = indexOf(nx, ny);
        if (nx >= 0 && nx < cols && ny >= 0 && ny < rows && !seen.has(next)) { seen.add(next); queue.push(next); }
      }
    }
    return indexOf(sx, sy);
  };
  const from = nearest(start); const to = nearest(end); const queue = [from]; const prev = new Map<number, number>([[from, -1]]);
  for (let cursor = 0; cursor < queue.length && !prev.has(to); cursor += 1) {
    const current = queue[cursor]; const x = current % cols; const y = Math.floor(current / cols);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx; const ny = y + dy;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const next = indexOf(nx, ny); const point = pointOf(next);
      if (!prev.has(next) && canStand(areaIndex, point.x, point.y, quest, talkToSuah, layout)) { prev.set(next, current); queue.push(next); }
    }
  }
  if (!prev.has(to)) return [];
  const path: Point[] = [];
  for (let cursor = to; cursor !== -1; cursor = prev.get(cursor) ?? -1) path.push(pointOf(cursor));
  const route = path.reverse().slice(1);
  return canStand(areaIndex, end.x, end.y, quest, talkToSuah, layout) ? route.concat(end) : route;
}

export function npcPoint(areaIndex: number, showSuah: boolean): Point {
  return areaIndex === 4 && showSuah ? { x: 46, y: 78 } : AREAS[areaIndex].npcAt;
}

export function nearExit(areaIndex: number, x: number, y: number) {
  const [ex, ey, ew, eh] = AREAS[areaIndex].exit;
  return x >= ex - 2 && x <= ex + ew + 2 && y >= ey - 2 && y <= ey + eh + 3;
}

export function drawExpandedBackdrop(ctx: CanvasRenderingContext2D, areaIndex: number, layout: ViewportLayout, elapsed: number) {
  ctx.fillStyle = '#0d0b1a'; ctx.fillRect(0, 0, layout.logicalW, layout.logicalH);
  ctx.save();
  ctx.beginPath(); ctx.rect(layout.frameLogicalX, layout.frameLogicalY, layout.frameLogicalW, layout.frameLogicalH); ctx.clip();
  if (areaIndex === 0) {
    rect(ctx, 0, 0, layout.logicalW, layout.logicalH, '#3b3566');
    for (let y = 100; y < 148; y += 10) rect(ctx, 0, layout.offY + y, layout.logicalW, 1, '#342f5c');
    rect(ctx, 0, layout.offY + 148, layout.logicalW, 54, '#24213d');
    rect(ctx, 0, layout.offY + 148, layout.logicalW, 2, '#6a62a3'); rect(ctx, 0, layout.offY + 200, layout.logicalW, 2, '#6a62a3');
    for (let x = -16; x < layout.logicalW; x += 16) rect(ctx, x + 2, layout.offY + 174, 8, 2, '#6c6699');
    for (let x = 0; x < layout.logicalW; x += 28) {
      if (x >= layout.offX && x < layout.offX + BASE_W) continue;
      const h = 36 + ((x * 17) % 56);
      const buildingColor = x < layout.offX ? '#4a3f7d' : '#5d3f73';
      rect(ctx, x, layout.offY + 96 - h, 22, h, buildingColor);
      for (let y = layout.offY + 100 - h; y < layout.offY + 92; y += 15) rect(ctx, x + 5, y, 4, 7, Math.sin(elapsed + x + y) > 0 ? '#ffd36b' : '#2a2450');
    }
    for (let sx = 24; sx < layout.logicalW; sx += 72) {
      if (sx >= layout.offX && sx < layout.offX + SEA_W) continue;
      rect(ctx, sx, layout.offY + 100, 2, 24, '#8a83b8'); rect(ctx, sx - 4, layout.offY + 98, 10, 3, '#8a83b8');
      rect(ctx, sx - 3, layout.offY + 101, 8, 2, '#ffe9a8');
    }
  } else if (areaIndex === 1) {
    grass(ctx, '#86d06f', '#6fbb5d', 3, layout.logicalW, layout.logicalH);
    rect(ctx, layout.offX + 78, 0, 26, layout.logicalH, '#efd9a0');
    rect(ctx, layout.offX + 104, layout.offY + 142, Math.max(0, layout.logicalW - layout.offX - 104), 18, '#efd9a0');
    for (let index = 0; index < 44; index += 1) {
      const x = (index * 47 + 13) % layout.logicalW; const y = (index * 71 + 19) % layout.logicalH;
      if (Math.abs(x - (layout.offX + 90)) > 18) rect(ctx, x, y, 2, 2, index % 2 ? '#ff9fc0' : '#fff3a0');
    }
    for (let x = 20; x < layout.logicalW; x += 58) tree(ctx, x, layout.offY + 100 + (x % 4) * 37);
  } else if (areaIndex === 2) {
    rect(ctx, 0, 0, layout.logicalW, layout.logicalH, '#d8c7b0');
    for (let y = layout.offY % 12; y < layout.logicalH; y += 12) rect(ctx, 0, y, Math.max(0, layout.offX + 128), 1, '#c7b499');
    for (let x = ((layout.offX % 12) + 12) % 12; x < layout.offX + 128; x += 12) rect(ctx, x, 0, 1, layout.logicalH, '#c7b499');
    rect(ctx, layout.offX + 128, 0, layout.logicalW - layout.offX - 128, layout.logicalH, '#6d6259');
    for (let y = ((layout.offY % 9) + 9) % 9; y < layout.logicalH; y += 9) rect(ctx, layout.offX + 130, y, layout.logicalW - layout.offX - 132, 3, '#5a4636');
    for (let x = layout.offX + 138; x < layout.logicalW; x += 32) rect(ctx, x, 0, 2, layout.logicalH, '#b8b8c8');
    rect(ctx, layout.offX + 118, 0, 5, layout.logicalH, '#f2c94c');
    for (let y = 2; y < layout.logicalH; y += 4) rect(ctx, layout.offX + 119, y, 3, 1, '#d9a92f');
    if (layout.logicalW > layout.offX + SEA_W) for (let y = 0; y < layout.logicalH; y += 240) {
      if (y >= layout.offY && y < layout.offY + SEA_H) continue;
      const x = layout.offX + SEA_W;
      rect(ctx, x, y + 6, layout.logicalW - x, 116, '#c45a4a'); rect(ctx, x, y + 6, layout.logicalW - x, 4, '#a0443a');
      rect(ctx, x, y + 128, layout.logicalW - x, 116, '#3f7cc4'); rect(ctx, x, y + 128, layout.logicalW - x, 4, '#2f5f9a');
      for (let wx = x + 4; wx < layout.logicalW - 2; wx += 22) { rect(ctx, wx, y + 20, 16, 10, '#ffe2a8'); rect(ctx, wx, y + 148, 16, 10, '#ffe2a8'); }
    }
  } else if (areaIndex === 3) {
    grass(ctx, '#a8d86e', '#93c75c', 21, layout.logicalW, layout.logicalH);
    rect(ctx, layout.offX + 82, 0, 26, layout.logicalH, '#d8b07a');
    rect(ctx, 0, layout.offY + 128, layout.logicalW, 20, '#6cc3e8');
    rect(ctx, 0, layout.offY + 128, layout.logicalW, 2, '#4fa3cc'); rect(ctx, 0, layout.offY + 146, layout.logicalW, 2, '#9fe0f5');
    for (let y = 18; y < layout.logicalH; y += 27) for (let x = 10; x < layout.logicalW; x += 27) {
      const worldX = x - layout.offX; const worldY = y - layout.offY;
      if ((worldX >= 0 && worldX < SEA_W && worldY >= 0 && worldY < SEA_H) || (worldX >= 78 && worldX <= 112) || (worldY >= 122 && worldY <= 154)) continue;
      sunflower(ctx, x + (y % 5), y);
    }
  } else {
    grass(ctx, '#9fd98a', '#8bc877', 31, layout.logicalW, layout.logicalH);
    const seaStart = layout.offX + 136;
    rect(ctx, layout.offX + 100, 0, 36, layout.logicalH, '#f3dca2');
    rect(ctx, seaStart, 0, layout.logicalW - seaStart, layout.logicalH, '#3fa7d6');
    rect(ctx, layout.offX + 160, 0, Math.max(0, layout.logicalW - layout.offX - 160), layout.logicalH, '#2f86c4');
    for (let y = 0; y < layout.logicalH; y += 12) {
      const x = seaStart + ((Math.floor(elapsed * 7 + y * 0.75)) % Math.max(1, layout.logicalW - seaStart));
      rect(ctx, x, y, 8, 1, '#e9f8ff');
    }
    for (const worldX of [-layout.offX + 14, -layout.offX + 82]) {
      if (worldX + 58 >= 0) continue;
      const x = worldX + layout.offX; const y = layout.offY + 58;
      rect(ctx, x, y, 52, 32, '#fff1d6'); rect(ctx, x - 3, y - 7, 58, 8, '#e86a5a');
      rect(ctx, x + 7, y + 7, 10, 10, '#8fd3ff'); rect(ctx, x + 34, y + 7, 10, 10, '#8fd3ff');
    }
  }
  ctx.restore();
}
