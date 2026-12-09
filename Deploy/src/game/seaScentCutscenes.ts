import Text from '../locales/ko.json';
import { SPRITES } from './seaScentSprites';
import { HOME, house } from './minigames/houses';
import { actor as stageActor } from './minigames/pixel';
import { ya } from './seaScentDialogue';
import type { Tone } from './seaScentDialogue';
import { SEA_H, SEA_W } from './seaScentWorld';
import type { ViewportLayout } from './seaScentViewport';

export type CutsceneKind = 'intro' | 'travel' | 'reunion' | 'sleep' | 'meal' | 'opening';
type SfxSize = 'big' | 'small' | 'whisper';
export type CutsceneSfx = { text: string; size: SfxSize; y: number };
let pendingSfx: CutsceneSfx | null = null;

// Internal constants: authored 180×320 pixel-art cutscene composition.
// The composition stays centred; the visible area around it is [edgeX0, edgeX1] × [edgeY0, edgeY1] in authored coordinates.
let edgeX0 = 0;
let edgeX1 = SEA_W;
let edgeY0 = 0;
let edgeY1 = SEA_H;
let noExtend = false;

// Rects touching an authored edge (sky, ground, walls, fades) stretch to the visible edge, so wide and tall screens stay filled.
function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  let left = Math.round(x); let top = Math.round(y);
  let right = left + Math.round(w); let bottom = top + Math.round(h);
  if (!noExtend) {
    if (left <= 0) left = Math.min(left, edgeX0);
    if (right >= SEA_W) right = Math.max(right, edgeX1);
    if (top <= 0) top = Math.min(top, edgeY0);
    if (bottom >= SEA_H) bottom = Math.max(bottom, edgeY1);
  }
  ctx.fillStyle = color;
  ctx.fillRect(left, top, right - left, bottom - top);
}

// Repeats a horizontal scenery pattern (stars, buildings, lamps, road marks) across the whole visible width.
function tiled(ctx: CanvasRenderingContext2D, draw: () => void) {
  noExtend = true;
  for (let tile = Math.floor(edgeX0 / SEA_W); tile * SEA_W < edgeX1; tile += 1) {
    ctx.save(); ctx.translate(tile * SEA_W, 0); draw(); ctx.restore();
  }
  noExtend = false;
}

// Moving props (trucks, cars, birds) keep their real size even when they cross an authored edge.
function actor(draw: () => void) {
  noExtend = true;
  draw();
  noExtend = false;
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy += 1) {
    const width = Math.floor(Math.sqrt(r * r - dy * dy));
    ctx.fillRect(Math.round(x - width), Math.round(y + dy), width * 2 + 1, 1);
  }
}

function backdrop(ctx: CanvasRenderingContext2D, colors: string[]) {
  colors.forEach((color, index) => rect(ctx, 0, index * (SEA_H / colors.length), SEA_W, SEA_H / colors.length + 1, color));
}

function drawIntro(ctx: CanvasRenderingContext2D, ms: number) {
  const seconds = ms / 1000;
  backdrop(ctx, ['#141233', '#1a1740', '#211d4b', '#29245a', '#312b63']);
  tiled(ctx, () => {
    for (let index = 0; index < 46; index += 1) {
      const x = (index * 67 + 19) % SEA_W;
      const y = (index * 43 + 11) % 148;
      rect(ctx, x, y, 1, 1, index % 3 ? '#cfc9ee' : '#fff6a0');
    }
  });
  circle(ctx, 140, 40, 10, '#fff1c4'); circle(ctx, 145, 36, 9, '#141233');
  tiled(ctx, () => {
    for (let index = 0; index < 8; index += 1) {
      const x = (index * 29) % SEA_W; const height = 38 + ((index * 47) % 76);
      rect(ctx, x, 214 - height, 24, height, index % 2 ? '#2a2452' : '#3a3268');
      for (let wy = 220 - height; wy < 208; wy += 13) for (let wx = x + 5; wx < x + 21; wx += 9) {
        if ((wx + wy + index) % 3 !== 0) rect(ctx, wx, wy, 3, 4, (wx + wy) % 2 ? '#ffd36b' : '#8fe3ff');
      }
    }
  });
  rect(ctx, 0, 220, SEA_W, 2, '#6a62a3'); rect(ctx, 0, 222, SEA_W, 42, '#24213d'); rect(ctx, 0, 264, SEA_W, 56, '#3b3566');
  tiled(ctx, () => {
    for (let x = -((Math.floor(seconds * 18)) % 20); x < SEA_W; x += 20) rect(ctx, x, 241, 10, 2, '#6c6699');
    for (let x = 10; x < SEA_W; x += 45) { rect(ctx, x, 170, 2, 50, '#8a83b8'); rect(ctx, x - 4, 168, 10, 3, '#8a83b8'); rect(ctx, x - 3, 171, 8, 2, '#ffe9a8'); }
  });

  const truckStart = Math.min(-68, edgeX0 - 72);
  const truckX = seconds < 2.6 ? truckStart + (57 - truckStart) * (seconds / 2.6) : seconds < 4.4 ? 57 : 57 + (seconds - 4.4) * 80;
  const truckY = 260;
  actor(() => {
  rect(ctx, truckX, truckY - 32, 48, 26, '#3d7fd6'); rect(ctx, truckX, truckY - 32, 48, 3, '#2f62ad');
  for (let x = truckX + 7; x < truckX + 45; x += 9) rect(ctx, x, truckY - 28, 1, 18, '#3570c2');
  rect(ctx, truckX + 47, truckY - 28, 24, 22, '#4a8fe6'); rect(ctx, truckX + 54, truckY - 25, 13, 9, '#8fd3ff');
  rect(ctx, truckX + 68, truckY - 14, 3, 4, '#fff3a0');
  circle(ctx, truckX + 12, truckY - 3, 5, '#1a1630'); circle(ctx, truckX + 55, truckY - 3, 5, '#1a1630');
  rect(ctx, truckX + 8, truckY - 36, 30, 3, '#d9a86c');
  if (seconds < 2.8) {
    rect(ctx, truckX + 8, truckY - 39, 30, 5, '#e0b07a');
    ctx.drawImage(SPRITES.catSleep, truckX + 16, truckY - 53, 16, 16);
  }
  });
  if (seconds >= 2.8) {
    const progress = Math.min(1, (seconds - 2.8) / 1.55);
    const x = 96 + progress * 19;
    const arc = Math.sin(progress * Math.PI);
    const y = 212 + progress * 23 - arc * 43;
    ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate((1 - progress) * 0.18);
    ctx.drawImage(SPRITES.cat, -8, -8); ctx.restore();
    if (progress >= 1) {
      ctx.globalAlpha = 0.25; rect(ctx, 108, 240, 16, 3, '#140f28'); ctx.globalAlpha = 1;
      for (let index = 0; index < 5; index += 1) rect(ctx, 115 + ((index * 11 + Math.floor(seconds * 15)) % 26), 216 + ((index * 17) % 20), 2, 2, index % 2 ? '#7fe3d6' : '#bff3ee');
    }
  }
  if (seconds > 2.7 && seconds < 3.5) sfx(Text.seaSfxTruck, 'big', 174);
  if (seconds >= 3.5 && seconds < 4.3) sfx(Text.seaSfxFall, 'small', 174);
  if (seconds >= 6.5 && seconds < 8.4) sfx(Text.seaSfxSniff, 'whisper', 174);
}

function sfx(text: string, size: SfxSize, y: number) {
  pendingSfx = { text, size, y };
}

function drawBranchMoment(ctx: CanvasRenderingContext2D, scene: string | undefined, phase: number) {
  if (scene === 'alley') {
    rect(ctx, 0, 86, 42, 142, '#34243d'); rect(ctx, 138, 68, 42, 160, '#493047');
    for (let y = 94; y < 202; y += 16) { rect(ctx, 3, y, 34, 1, '#58364a'); rect(ctx, 144, y, 30, 1, '#684252'); }
    rect(ctx, 18, 128, 20, 18, '#ffd36b'); rect(ctx, 26, 128, 2, 18, '#34243d'); rect(ctx, 18, 136, 20, 2, '#34243d');
    rect(ctx, 65, 220, 16, 12, '#7d8aa0'); rect(ctx, 63, 218, 20, 3, '#9aa6bb');
    if (phase > 1.4 && phase < 2.8) { rect(ctx, 68, 215, 3, 2, '#ffe066'); rect(ctx, 75, 214, 3, 2, '#ffe066'); }
    if (phase > 3.1) { circle(ctx, 157, 100, 10, '#5fb35f'); circle(ctx, 153, 97, 5, '#8fd88a'); }
  } else if (scene === 'crossing') {
    rect(ctx, 0, 214, SEA_W, 66, '#24213d');
    for (let x = 14; x < 80; x += 13) rect(ctx, x, 214, 6, 19, '#fff4dc');
    rect(ctx, 130, 166, 3, 61, '#8a83b8'); rect(ctx, 123, 155, 16, 15, '#1d1a33');
    circle(ctx, 131, 159, 3, phase < 2.7 ? '#ff5a5a' : '#4a2a2a'); circle(ctx, 131, 166, 3, phase < 2.7 ? '#2a4a2a' : '#5aff8a');
    const carX = phase < 2.7 ? 156 - phase * 44 : -48 + (phase - 2.7) * 40;
    actor(() => { rect(ctx, carX, 188, 32, 14, '#ff7a59'); rect(ctx, carX + 8, 191, 16, 8, '#2a2450'); });
  } else if (scene === 'fence') {
    rect(ctx, 0, 200, SEA_W, 34, '#8a4a3a'); rect(ctx, 0, 198, SEA_W, 3, '#a8604a');
    for (let y = 204; y < 234; y += 7) { rect(ctx, 0, y, SEA_W, 1, '#6e3a2e'); tiled(ctx, () => { for (let x = (y % 2) * 7; x < SEA_W; x += 14) rect(ctx, x, y, 1, 7, '#6e3a2e'); }); }
    const sunY = 90 + Math.min(55, phase * 12); circle(ctx, 140, sunY, 12, '#ffe2a8');
  } else if (scene === 'bus') {
    const busX = Math.min(72, phase * 42) - 98;
    actor(() => {
      rect(ctx, busX, 188, 112, 42, '#ffb347'); rect(ctx, busX, 186, 112, 3, '#e08a2a');
      for (let x = busX + 8; x < busX + 96; x += 18) rect(ctx, x, 194, 12, 12, '#8fd3ff');
      rect(ctx, busX + 98, 194, 9, 25, '#5a8fd0');
    });
    for (let x = busX + 20; x < busX + 100; x += 30) { circle(ctx, x, 231, 6, '#1a1630'); circle(ctx, x, 231, 2, '#8a83b8'); }
  } else if (scene === 'tunnel') {
    rect(ctx, 0, 78, 35, 166, '#171522'); rect(ctx, 145, 78, 35, 166, '#171522');
    rect(ctx, 0, 78, SEA_W, 34, '#171522'); rect(ctx, 46, 112, 88, 90, '#3b342c');
    rect(ctx, 56, 120, 68, 72, '#d8b07a'); rect(ctx, 64, 128, 52, 64, '#a8d86e');
    if (phase > 3) { ctx.globalAlpha = Math.min(0.75, (phase - 3) * 0.2); rect(ctx, 64, 128, 52, 64, '#fff8e0'); ctx.globalAlpha = 1; }
  } else if (scene === 'river') {
    rect(ctx, 0, 190, SEA_W, 50, '#5ab6e0');
    tiled(ctx, () => { for (let x = 0; x < SEA_W; x += 21) rect(ctx, (x + Math.floor(phase * 16)) % SEA_W, 201 + (x % 3) * 8, 11, 1, '#d5f3ff'); });
    circle(ctx, 110 + Math.sin(phase * 2) * 14, 140 + Math.cos(phase * 3) * 10, 4, '#ff9fc0');
    circle(ctx, 112 + Math.sin(phase * 2) * 14, 141 + Math.cos(phase * 3) * 10, 2, '#ffcf3d');
  } else if (scene === 'window') {
    rect(ctx, 0, 62, SEA_W, 164, '#4a3424'); rect(ctx, 23, 74, 134, 120, '#2a1a10');
    rect(ctx, 29, 80, 122, 108, '#3fa7d6'); circle(ctx, 125, 105, 13, '#fff1c4');
    for (let x = 35; x < 145; x += 20) rect(ctx, x, 80, 1, 108, '#8a5a30');
    for (let y = 90; y < 185; y += 18) rect(ctx, 29, y, 122, 1, '#8a5a30');
    for (let x = 36; x < 145; x += 24) rect(ctx, (x + Math.floor(phase * 12)) % 150, 160 + (x % 3) * 5, 9, 1, '#ffffff');
  } else if (scene === 'nap') {
    backdrop(ctx, ['#10142d', '#171b3b', '#20234a', '#332f58', '#58425f']);
    tiled(ctx, () => { for (let index = 0; index < 24; index += 1) if (Math.sin(phase * 3 + index) > -0.25) rect(ctx, (index * 37 + 11) % SEA_W, (index * 29 + 22) % 185, 1, 1, '#fff6a0'); });
    rect(ctx, 18, 206, 144, 58, '#7b5671'); rect(ctx, 12, 198, 154, 13, '#c191a5'); rect(ctx, 27, 213, 126, 50, '#7896b5');
    ctx.drawImage(SPRITES.catSleep, 72, 202, 48, 48);
  } else if (scene === 'roof') {
    rect(ctx, 0, 204, SEA_W, 36, '#5a4636'); rect(ctx, 0, 221, SEA_W, 2, '#b8b8c8');
    tiled(ctx, () => { for (let x = 0; x < SEA_W; x += 14) rect(ctx, (x + Math.floor(phase * 22)) % SEA_W, 226, 7, 3, '#7d6f5e'); });
    rect(ctx, 12, 185, 156, 15, '#c45a4a'); rect(ctx, 12, 184, 156, 3, '#a0443a');
    if (phase > 1.8 && phase < 4.1) { rect(ctx, 0, 90, SEA_W, 145, '#0d0b1a'); rect(ctx, 82, 180, 4, 2, '#ffe066'); }
  } else if (scene === 'hill') {
    for (let x = edgeX0; x < edgeX1; x += 1) { const hillY = 218 - Math.min(SEA_W, Math.max(0, x)) * 0.26; rect(ctx, x, hillY, 1, SEA_H - hillY, '#8cc95a'); }
    rect(ctx, 0, 150, SEA_W, 12, '#3fa7d6'); rect(ctx, 0, 150, SEA_W, 2, '#d8f0fa');
    if (phase < 3.5) tiled(ctx, () => { for (let x = 25; x < SEA_W; x += 22) rect(ctx, x, 238 - (x % 3) * 5, 10, 1, '#fff4dc'); });
  } else if (scene === 'flowers') {
    rect(ctx, 0, 203, SEA_W, 117, '#a8d86e');
    tiled(ctx, () => {
      for (let x = 7; x < SEA_W; x += 18) {
        rect(ctx, x, 202 - (x % 3) * 10, 1, 34, '#4f8f3a');
        rect(ctx, x - 3, 178 - (x % 3) * 10, 7, 5, '#ff9fc0'); rect(ctx, x - 1, 179 - (x % 3) * 10, 3, 3, '#ffcf3d');
      }
    });
    circle(ctx, 92, 160, 16, '#ffd994');
  } else if (scene === 'scarecrow') {
    rect(ctx, 126, 156, 3, 74, '#8a5a30'); rect(ctx, 102, 174, 52, 3, '#8a5a30');
    rect(ctx, 112, 164, 29, 26, '#e3524f'); circle(ctx, 126, 151, 10, '#f3dca2');
    rect(ctx, 111, 139, 31, 5, '#a8743f'); rect(ctx, 119, 130, 15, 10, '#a8743f');
    actor(() => { for (let index = 0; index < 4; index += 1) { const x = 95 + index * 19 - phase * 20; rect(ctx, ((x % SEA_W) + SEA_W) % SEA_W, 117 + index * 5, 8, 2, '#2a2433'); } });
  }
}

function drawTravel(ctx: CanvasRenderingContext2D, from: number, to: number, ms: number, tone?: Tone, scene?: string) {
  const colors = to === 1 ? ['#9fc9ed', '#bddcf0', '#d8e9d1', '#89bd68', '#61904c']
    : to === 2 ? ['#43365f', '#775071', '#d17c68', '#e2aa72', '#795d54']
      : to === 3 ? ['#7fc7eb', '#addbed', '#d6eaa1', '#a8d86e', '#759f4c']
        : ['#6e95c7', '#9cc4d8', '#e9cf93', '#5f9e85', '#357f91'];
  backdrop(ctx, colors);
  const phase = ms / 1000;
  rect(ctx, 0, 231, SEA_W, 89, to === 2 ? '#675a56' : to === 4 ? '#b7a16e' : '#5d9560');
  tiled(ctx, () => { for (let index = 0; index < 8; index += 1) {
    const x = ((index * 31 - phase * (16 + to * 2)) % (SEA_W + 34) + SEA_W + 34) % (SEA_W + 34) - 20;
    const h = 18 + ((index * 19) % 34);
    if (to === 2) {
      rect(ctx, x, 230 - h, 2, h, '#64596a'); rect(ctx, x - 4, 228 - h, 10, 3, '#9a806c');
    } else if (to === 3) {
      rect(ctx, x, 230 - h, 2, h, '#4f8f3a'); rect(ctx, x - 5, 225 - h, 12, 5, '#ffcf3d');
    } else {
      rect(ctx, x, 230 - h, 3, h, '#7a5230'); circle(ctx, x + 1, 222 - h, 8, to === 4 ? '#438c83' : '#4b9d56');
    }
  } });
  if (to === 2) {
    rect(ctx, 0, 249, SEA_W, 3, '#c4b7a4'); rect(ctx, 0, 263, SEA_W, 2, '#ede4d6');
    tiled(ctx, () => { for (let x = -((Math.floor(phase * 18)) % 16); x < SEA_W; x += 16) rect(ctx, x, 246, 2, 25, '#5a4636'); });
    const trainX = 22 + Math.sin(phase * 1.2) * 12;
    rect(ctx, trainX, 188, 84, 34, '#c45a4a'); rect(ctx, trainX + 6, 194, 14, 10, '#ffe2a8'); rect(ctx, trainX + 28, 194, 14, 10, '#ffe2a8'); rect(ctx, trainX + 50, 194, 14, 10, '#ffe2a8');
  } else if (to === 4) {
    rect(ctx, 0, 222, SEA_W, 10, '#3fa7d6');
    tiled(ctx, () => { for (let index = 0; index < 6; index += 1) rect(ctx, (index * 35 + Math.floor(phase * 10)) % SEA_W, 224 + index % 3 * 2, 12, 1, '#e9f8ff'); });
  }
  const streakColor = tone === 'brave' ? '#fff6a0' : tone === 'playful' ? '#ff9fc0' : tone === 'curious' ? '#bff3ee' : '#fff4dc';
  tiled(ctx, () => {
    for (let index = 0; index < 9; index += 1) {
      const x = SEA_W - ((index * 23 + phase * 38) % (SEA_W + 12));
      rect(ctx, x, 112 + (index * 17) % 76, 8 + index % 4 * 3, 1, streakColor);
    }
  });
  if (scene) drawBranchMoment(ctx, scene, phase);
  const catX = 82 + Math.sin(phase * 2) * 2;
  ctx.drawImage(SPRITES.catWalk, Math.round(catX - 8), 212 + (Math.sin(phase * 8) > 0 ? -1 : 0));
  if (tone === 'kind') { circle(ctx, 120, 132 + Math.sin(phase * 3) * 3, 2, '#ff8fb1'); circle(ctx, 132, 112 + Math.cos(phase * 3) * 3, 2, '#ff8fb1'); }
  if (tone === 'curious') { rect(ctx, 128, 108, 2, 8, '#fff6a0'); rect(ctx, 125, 111, 8, 2, '#fff6a0'); }
  if (tone === 'playful') { circle(ctx, 125, 134 + Math.sin(phase * 4) * 4, 3, '#bff3ee'); circle(ctx, 139, 118 + Math.cos(phase * 4) * 4, 2, '#bff3ee'); }
  if (tone === 'brave') { rect(ctx, 122, 146, 20, 2, '#fff6a0'); rect(ctx, 128, 139, 15, 1, '#fff6a0'); }
  if (phase < 1.2) sfx(Text.seaSfxTravel, tone === 'brave' ? 'big' : 'small', 158);
  void from;
}

function drawReunion(ctx: CanvasRenderingContext2D, ms: number) {
  const seconds = ms / 1000;
  backdrop(ctx, ['#5d4777', '#9a5e7b', '#d98678', '#f1b078', '#e8c781']);
  circle(ctx, 142, 104, 22, '#ffd994');
  rect(ctx, 0, 221, SEA_W, 99, '#cfb982'); rect(ctx, 0, 224, SEA_W, 8, '#4fa8bd');
  tiled(ctx, () => { for (let index = 0; index < 7; index += 1) rect(ctx, (index * 31 + Math.floor(seconds * 8)) % SEA_W, 228 + index % 3 * 3, 14, 1, '#e8f5e6'); });
  rect(ctx, 18, 172, 46, 51, '#fff1d6'); rect(ctx, 15, 167, 52, 9, '#e86a5a'); rect(ctx, 30, 190, 17, 33, '#3d7fd6');
  tiled(ctx, () => { for (let index = 0; index < 5; index += 1) circle(ctx, index * 42 + 11, 249 + index % 2 * 7, 1, '#fff3d0'); });
  const together = Math.min(1, seconds / 1.8);
  const catX = 42 + together * 28;
  const suahX = 145 - together * 28;
  ctx.drawImage(SPRITES.cat, Math.round(catX - 16), 198, 32, 32);
  ctx.drawImage(SPRITES.suah, Math.round(suahX - 16), 190, 32, 32);
  if (seconds > 1.4) {
    ctx.font = 'bold 17px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#ff8fb1'; ctx.fillText('♥', 92, 180 + Math.sin(seconds * 5) * 3);
    ctx.fillStyle = '#fff4dc'; ctx.fillText('♪', 105, 160 + Math.cos(seconds * 4) * 3);
  }
}

// After the fish match: 보리 and 깜냥 share the fish on the station platform at dusk.
function sideSprite(ctx: CanvasRenderingContext2D, x: number, y: number, dir: number, sprite: HTMLCanvasElement) {
  ctx.globalAlpha = 0.28; circle(ctx, Math.round(x), Math.round(y), 2, '#140f28'); ctx.globalAlpha = 1;
  ctx.save(); ctx.translate(Math.round(x), Math.round(y)); if (dir < 0) ctx.scale(-1, 1); ctx.drawImage(sprite, -8, -12); ctx.restore();
}

function drawMeal(ctx: CanvasRenderingContext2D, ms: number) {
  const seconds = ms / 1000;
  backdrop(ctx, ['#3a2f6a', '#5e3a7a', '#9a4f7a', '#d26e6a', '#f0a05a']);
  tiled(ctx, () => {
    for (let index = 0; index < 8; index += 1) {
      const x = (index * 29) % SEA_W; const height = 30 + ((index * 47) % 60);
      rect(ctx, x, 172 - height, 24, height, index % 2 ? '#2a2452' : '#3a3268');
    }
  });
  rect(ctx, 0, 170, SEA_W, 74, '#c45a4a'); rect(ctx, 0, 170, SEA_W, 4, '#a0443a');
  tiled(ctx, () => { for (let x = 6; x < SEA_W; x += 16) rect(ctx, x, 176, 1, 64, '#a8483c'); });
  rect(ctx, 120, 184, 34, 56, '#2a1a1a'); rect(ctx, 124, 188, 26, 52, '#3a2a20');
  rect(ctx, 0, 244, SEA_W, 76, '#d8c7b0'); rect(ctx, 0, 244, SEA_W, 3, '#f2c94c');
  tiled(ctx, () => { for (let x = 0; x < SEA_W; x += 12) rect(ctx, x, 247, 1, 73, '#c7b499'); });
  rect(ctx, 62, 232, 56, 12, '#b98a52'); rect(ctx, 62, 232, 56, 2, '#d9a86c'); rect(ctx, 66, 244, 4, 8, '#8a5a30'); rect(ctx, 110, 244, 4, 8, '#8a5a30');
  const eaten = Math.max(0, Math.min(1, (seconds - 0.8) / 3.8));
  const left = 8 - Math.floor(eaten * 8);
  const fishKeys = ['fish1', 'fish3', 'fish5'] as const;
  for (let i = 0; i < left; i += 1) ctx.drawImage(SPRITES[fishKeys[i % 3]], 70 + (i % 4) * 10, 224 - Math.floor(i / 4) * 5);
  for (let i = 0; i < 8 - left; i += 1) rect(ctx, 70 + i * 5, 230, 4, 1, '#f4f1ea');
  const munch = seconds > 0.8 && seconds < 4.6;
  sideSprite(ctx, 50, 244 - (munch && Math.sin(seconds * 12) > 0 ? 1 : 0), 1, SPRITES.catSide);
  sideSprite(ctx, 130, 244 - (munch && Math.sin(seconds * 12 + 1.6) > 0 ? 1 : 0), -1, SPRITES.straySide);
  if (munch) sfx(Text.seaMealMunch, 'small', 128);
  else if (seconds >= 4.6) {
    sfx(Text.seaMealFull, 'whisper', 128);
    for (let k = 0; k < 6; k += 1) {
      const ph = ((seconds - 4.6) * 0.5 + k / 6) % 1;
      ctx.globalAlpha = Math.min(1, (seconds - 4.6) * 2) * (1 - ph);
      const hx = Math.round(90 + Math.sin(ph * 6 + k * 2) * 10 - 2); const hy = Math.round(214 - ph * 50);
      rect(ctx, hx, hy, 2, 1, '#ff6f91'); rect(ctx, hx + 3, hy, 2, 1, '#ff6f91'); rect(ctx, hx - 1, hy + 1, 7, 2, '#ff6f91'); rect(ctx, hx, hy + 3, 5, 1, '#ff6f91'); rect(ctx, hx + 1, hy + 4, 3, 1, '#ff6f91');
    }
    ctx.globalAlpha = 1;
  }
}

let homeImage: HTMLCanvasElement | null = null;
function homeDrawing() {
  if (!homeImage) {
    homeImage = document.createElement('canvas'); homeImage.width = 80; homeImage.height = 96;
    const g = homeImage.getContext('2d')!;
    stageActor(() => house(g, 5, 94, HOME));
  }
  return homeImage;
}

function bracket(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seconds: number) {
  const o = Math.round(Math.sin(seconds * 8) * 1.5) + 2; const L = 7;
  x -= o; y -= o; w += o * 2; h += o * 2;
  ([[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]] as const).forEach(([px, py, sx, sy]) => {
    rect(ctx, sx > 0 ? px : px - L, sy > 0 ? py : py - 2, L, 2, '#ffcf3d'); rect(ctx, sx > 0 ? px : px - 2, sy > 0 ? py : py - L, 2, L, '#ffcf3d');
  });
}

// Moving day: Suah shows the drawing of the new house; roof, door and pot are highlighted as the clues to remember.
function drawOpening(ctx: CanvasRenderingContext2D, ms: number, catName: string) {
  const seconds = ms / 1000;
  rect(ctx, 0, 0, SEA_W, 262, '#e8d7bf');
  tiled(ctx, () => { for (let x = 0; x < SEA_W; x += 24) rect(ctx, x, 0, 1, 262, '#dcc8ac'); });
  rect(ctx, 0, 262, SEA_W, 58, '#c9a27a');
  for (let y = 270; y < SEA_H; y += 10) rect(ctx, 0, y, SEA_W, 1, '#b48d66');
  actor(() => [[4, 226], [150, 232], [160, 214]].forEach(([x, y]) => { rect(ctx, x, y, 22, 18, '#c9945a'); rect(ctx, x, y, 22, 3, '#e0b07a'); rect(ctx, x + 10, y, 2, 18, '#a8743f'); }));
  rect(ctx, 4, 74, 172, 186, '#5a4a3a'); rect(ctx, 6, 76, 168, 182, '#fffaf0');
  rect(ctx, 10, 82, 160, 120, '#bfe6f7'); rect(ctx, 10, 170, 160, 30, '#3fa7d6');
  for (let k = 0; k < 6; k += 1) if (Math.sin(seconds * 3 + k) > 0.2) rect(ctx, 16 + k * 26, 178 + (k % 3) * 6, 6, 1, '#ffffff');
  rect(ctx, 10, 202, 160, 52, '#9fd98a'); circle(ctx, 150, 104, 9, '#ffcf3d');
  ctx.drawImage(homeDrawing(), 0, 14, 80, 82, 10, 88, 160, 164);
  rect(ctx, 24, 70, 18, 9, 'rgba(255,255,255,.7)'); rect(ctx, 138, 70, 18, 9, 'rgba(255,255,255,.7)');
  if (seconds >= 1.2 && seconds < 2.8) { bracket(ctx, 16, 100, 148, 50, seconds); sfx(Text.seaStageHomeRoof, 'big', 35); }
  else if (seconds >= 2.8 && seconds < 4.4) { bracket(ctx, 72, 196, 36, 54, seconds); sfx(Text.seaStageHomeDoor, 'big', 35); }
  else if (seconds >= 4.4 && seconds < 6) { bracket(ctx, 112, 192, 26, 58, seconds); sfx(Text.seaStageHomePot, 'big', 35); }
  else if (seconds >= 0.2 && seconds < 1.2) sfx(Text.seaOpeningShow.replace('{catya}', ya(catName || Text.seaCatNamePlaceholder)), 'whisper', 35);
  else if (seconds >= 6 && seconds < 7.4) sfx(Text.seaOpeningSea, 'whisper', 35);
  else if (seconds >= 7.4 && seconds < 9.1) sfx(Text.seaOpeningNight, 'whisper', 35);
  ctx.globalAlpha = 0.28; circle(ctx, 34, 300, 3, '#140f28'); circle(ctx, 146, 302, 3, '#140f28'); ctx.globalAlpha = 1;
  ctx.drawImage(SPRITES.suah, 26, 284); ctx.drawImage(SPRITES.cat, 138, 286);
  if (Math.sin(seconds * 2) > 0.2) {
    const hy = 272 + Math.round(Math.sin(seconds * 3));
    rect(ctx, 30, hy, 2, 1, '#ff6f91'); rect(ctx, 33, hy, 2, 1, '#ff6f91'); rect(ctx, 29, hy + 1, 7, 2, '#ff6f91'); rect(ctx, 30, hy + 3, 5, 1, '#ff6f91'); rect(ctx, 31, hy + 4, 3, 1, '#ff6f91');
  }
  if (seconds > 8.9) { ctx.globalAlpha = Math.min(1, (seconds - 8.9) / 0.6); rect(ctx, 0, 0, SEA_W, SEA_H, '#0d0b1a'); ctx.globalAlpha = 1; }
}

function drawSleep(ctx: CanvasRenderingContext2D, ms: number) {
  const seconds = ms / 1000;
  backdrop(ctx, ['#10142d', '#171b3b', '#20234a', '#332f58', '#58425f']);
  rect(ctx, 19, 48, 75, 67, '#2b2140'); rect(ctx, 23, 52, 67, 59, '#7db7d0');
  rect(ctx, 55, 52, 3, 59, '#2b2140'); rect(ctx, 23, 80, 67, 3, '#2b2140');
  circle(ctx, 73, 66, 8, '#fff1c4'); circle(ctx, 77, 63, 7, '#7db7d0');
  for (let index = 0; index < 7; index += 1) rect(ctx, (index * 37 + 9) % 82 + 17, (index * 19 + 61) % 40 + 36, 1, 1, '#fff6a0');
  rect(ctx, 0, 220, SEA_W, 100, '#523d56'); rect(ctx, 18, 206, 144, 63, '#7b5671'); rect(ctx, 12, 198, 154, 13, '#c191a5');
  rect(ctx, 27, 213, 126, 50, '#7896b5'); rect(ctx, 30, 209, 43, 15, '#fff4dc');
  const breathe = Math.round(Math.sin(seconds * 2) * 1);
  ctx.drawImage(SPRITES.catSleep, 82, 202 - breathe, 48, 48);
  rect(ctx, 0, 276, SEA_W, 44, '#30263d');
  ctx.globalAlpha = Math.min(0.65, seconds * 0.1); rect(ctx, 0, 0, SEA_W, SEA_H, '#08091b'); ctx.globalAlpha = 1;
}

// Draws the cutscene at the canvas's full logical size and returns the sound-effect caption (rendered as crisp HTML text by the overlay).
export function drawCutscene(ctx: CanvasRenderingContext2D, kind: CutsceneKind, elapsed: number, layout: ViewportLayout, from = 0, to = 0, tone?: Tone, sceneName?: string, catName = ''): CutsceneSfx | null {
  const offX = Math.floor(layout.offX);
  const offY = Math.floor(layout.offY);
  edgeX0 = -offX; edgeX1 = layout.logicalW - offX;
  edgeY0 = -offY; edgeY1 = layout.logicalH - offY;
  pendingSfx = null;
  ctx.imageSmoothingEnabled = false;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, layout.logicalW, layout.logicalH);
  ctx.translate(offX, offY);
  if (kind === 'intro') drawIntro(ctx, elapsed);
  else if (kind === 'travel') drawTravel(ctx, from, to, elapsed, tone, sceneName);
  else if (kind === 'reunion') drawReunion(ctx, elapsed);
  else if (kind === 'meal') drawMeal(ctx, elapsed);
  else if (kind === 'opening') drawOpening(ctx, elapsed, catName);
  else drawSleep(ctx, elapsed);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const sound = pendingSfx as CutsceneSfx | null;
  return sound ? { ...sound, y: sound.y + offY } : null;
}
