import { SPRITES } from './seaScentSprites';

/* The cat as an animated actor: a curled tail that sways (quick flick while walking), a forward lean when walking
   sideways (the front sprite is sheared row by row so the head leads), a 1px head bob on each step / breath / landing,
   and an idle blink. Drawn with the feet at (x, y). */

export type CatPose = { dir: number; moving: boolean; side: boolean; walk: number; squashed: boolean; blinking: boolean; stray?: boolean };

function rect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: string) {
  g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h);
}

// Row shear: `lean` px at the top row, `look` extra px for the head rows, `bob` px pushes the head rows down.
function drawLeaning(g: CanvasRenderingContext2D, sprite: HTMLCanvasElement, x: number, y: number, lean: number, look: number, bob: number) {
  const w = sprite.width; const h = sprite.height;
  for (let r = 0; r < h; r += 1) {
    let off = Math.round(lean * (h - 1 - r) / (h - 1));
    if (look && r <= 9) off += look;
    g.drawImage(sprite, 0, r, w, 1, x + off, y + r + (bob && r <= 9 ? bob : 0), w, 1);
  }
}

// One tail for every view: a 9-segment J-curl whose segments lag each other (ribbon motion), dark tip.
function drawTail(g: CanvasRenderingContext2D, t: number, pose: CatPose, ox: number) {
  const trailing = pose.side && pose.moving;
  const base = trailing ? 0.05 : 0.18;
  const curl = trailing ? 0.03 : pose.moving ? 0.15 + 0.07 * Math.sin(t * 9) : 0.17 + 0.1 * Math.sin(t * 3.2);
  const speed = pose.moving ? 9 : 3.2;
  const points: Array<[number, number]> = [];
  let x = -1 + ox; let y = -4;
  for (let i = 0; i < 9; i += 1) {
    points.push([Math.round(x), Math.round(y)]);
    const angle = Math.min(1.45, base + i * curl + Math.sin(t * speed - i * 0.7) * 0.16 * (i / 8));
    x -= Math.cos(angle) * 1.2; y -= Math.sin(angle) * 1.2;
  }
  const outline = pose.stray ? '#26232e' : '#3b2a2a';
  for (const [px, py] of points) rect(g, px - 1, py - 1, 4, 4, outline);
  points.forEach(([px, py], i) => rect(g, px, py, 2, 2, pose.stray ? (i >= 7 ? '#5d5f6e' : '#8e909e') : (i >= 7 ? '#d98a3f' : '#f4b46a')));
}

/* 바둑이 the dog, drawn with the same tricks as the cat: forward lean, head leads / bobs, and a wagging tail
   (still when asleep, relaxed wag, excited wag while sprinting or barking). Feet at (x, y). */
export type DogPose = { dir: number; moving?: boolean; sprint?: boolean; bark?: boolean; rest?: boolean };

function drawDogTail(g: CanvasRenderingContext2D, t: number, mode: 0 | 1 | 2, ox: number) {
  const wag = mode === 0 ? 0 : Math.sin(t * (mode === 2 ? 24 : 7));
  const points: Array<[number, number]> = [];
  let x = -7 + ox; let y = -6; let angle = 1.15 + wag * 0.5;
  for (let i = 0; i < 5; i += 1) {
    points.push([Math.round(x), Math.round(y)]);
    x -= Math.cos(angle) * 1.4; y -= Math.sin(angle) * 1.4; angle += 0.12;
  }
  for (const [px, py] of points) rect(g, px - 1, py - 1, 5, 5, '#352328');
  points.forEach(([px, py], i) => rect(g, px, py, 3, 3, i >= 4 ? '#8a5a3a' : '#fff8ee'));
}

export function drawDog(g: CanvasRenderingContext2D, x: number, y: number, pose: DogPose, t: number) {
  const moving = !!pose.moving; const fast = !!pose.sprint; const phase = t * (fast ? 16 : 10);
  const lift = moving && Math.abs(Math.sin(phase)) > 0.45 ? 1 : 0;
  const bob = (moving && !lift) || (!moving && Math.sin(t * 2.2) > 0.5) ? 1 : 0;
  const stepFrame = moving && Math.sin(phase) > 0;
  const sprite = pose.rest ? SPRITES.dogSleep : pose.bark ? SPRITES.dogBark : stepFrame ? SPRITES.dogB : SPRITES.dog;
  const lean = pose.rest ? 0 : moving ? (fast ? 2.6 : 1.8) + Math.sin(phase * 2) * 0.6 : 0.6;
  g.save();
  g.globalAlpha = 0.28; g.fillStyle = '#140f28';
  g.beginPath(); g.ellipse(Math.round(x), Math.round(y), Math.max(8, 10 - lift), 2, 0, 0, Math.PI * 2); g.fill();
  g.restore();
  g.save();
  g.translate(Math.round(x), Math.round(y - lift));
  if ((pose.dir || 1) < 0) g.scale(-1, 1);
  drawDogTail(g, t, pose.rest ? 0 : fast || pose.bark ? 2 : 1, Math.round(lean * 3 / 17));
  drawLeaning(g, sprite, -10, -sprite.height, lean, pose.rest ? 0 : 1, pose.bark ? -1 : bob);   // bark: head thrown back 1px
  g.restore();
}

export function drawCat(g: CanvasRenderingContext2D, x: number, y: number, pose: CatPose, t: number) {
  const lift = pose.moving && Math.abs(Math.sin(pose.walk)) > 0.45 ? 1 : 0;
  const breath = !pose.moving && Math.sin(t * 2.4) > 0.55;
  const bob = (pose.moving && !lift) || breath || pose.squashed ? 1 : 0;
  const stepFrame = pose.moving && Math.sin(pose.walk) > 0;
  g.save();
  g.globalAlpha = 0.28; g.fillStyle = '#140f28';
  g.beginPath(); g.ellipse(Math.round(x), Math.round(y), pose.side ? 8 - lift : 6 - lift, 2, 0, 0, Math.PI * 2); g.fill();
  g.restore();
  g.save();
  g.translate(Math.round(x), Math.round(y - lift));
  if (pose.dir < 0) g.scale(-1, 1);
  // Side walk: lean forward with the head leading. Walking up/down: the head sways with each step.
  const lean = pose.side ? (pose.moving ? 1.4 + Math.sin(pose.walk * 2) * 0.6 : 0.6) : (pose.moving ? Math.sin(pose.walk) : 0);
  drawTail(g, t, pose, Math.round(lean * 3 / 15));
  const sprite = pose.stray ? (stepFrame ? SPRITES.strayWalk : SPRITES.stray)
    : pose.blinking && !pose.moving ? SPRITES.catSleep : stepFrame ? SPRITES.catWalk : SPRITES.cat;
  drawLeaning(g, sprite, -8, -16, lean, pose.side ? 1 : 0, bob);
  g.restore();
}
