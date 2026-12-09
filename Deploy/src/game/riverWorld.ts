import { T, WORLD } from './adventureConfig';
import Text from '../locales/ko.json';
import { Point, WorldActor } from './marketWorld';
import { drawCatShadow, drawEmptyBowl } from './ghostProps';

export type RiverTarget = 'duck' | 'shells' | 'riverGate';
type StoneState = 'active' | 'warning' | 'sunk';
const C = WORLD.colors;
const R = WORLD.river;
// Internal constants: fixed pixel-art prop shapes and the authored river-bank layout.

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function outlined(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  rect(ctx, x - 1, y - 1, w + 2, h + 2, C.ink);
  rect(ctx, x, y, w, h, color);
}

function stonePhase(elapsed: number, index: number) {
  const stone = R.stones[index];
  const period = T.river.stoneCycleSeconds;
  const phase = ((elapsed + stone.offset) % period + period) % period;
  const activeTime = Math.max(0.5, period - T.river.warningSeconds - T.river.sinkingSeconds);
  if (phase < activeTime) return { state: 'active' as StoneState, warningIn: activeTime - phase };
  if (phase < activeTime + T.river.warningSeconds) return { state: 'warning' as StoneState, warningIn: 0 };
  return { state: 'sunk' as StoneState, warningIn: 0 };
}

function stoneAt(x: number, y: number, elapsed: number, includeSunk: boolean) {
  return R.stones.some((stone, index) => {
    const { state } = stonePhase(elapsed, index);
    return (includeSunk || state !== 'sunk') && Math.abs(x - stone.x) < 21 && Math.abs(y - stone.y) < 17;
  });
}

function drawDuck(ctx: CanvasRenderingContext2D, x: number, y: number) {
  outlined(ctx, x - 12, y - 7, 24, 15, C.yellow);
  rect(ctx, x - 8, y - 4, 14, 9, C.orange);
  rect(ctx, x + 5, y - 4, 7, 3, C.yellow);
  rect(ctx, x + 10, y - 3, 3, 2, C.red);
  rect(ctx, x + 1, y - 3, 2, 2, C.ink);
  rect(ctx, x - 7, y + 7, 6, 3, C.ink);
  rect(ctx, x + 3, y + 7, 6, 3, C.ink);
}

function drawShellPile(ctx: CanvasRenderingContext2D, x: number, y: number, count: number) {
  for (let index = 0; index < count; index += 1) {
    const shellX = x + (index - (count - 1) / 2) * 9;
    outlined(ctx, shellX - 4, y - 3 - (index % 2) * 2, 8, 6, C.cream);
    rect(ctx, shellX - 1, y - 2 - (index % 2) * 2, 2, 4, C.benchLight);
  }
}

function drawCat(ctx: CanvasRenderingContext2D, actor: WorldActor, elapsed: number) {
  if (actor.invincible > 0 && Math.floor(elapsed * 12) % 2 === 0) return;
  const bob = actor.walking ? Math.round(Math.sin(elapsed * 18)) : 0;
  ctx.save();
  ctx.translate(Math.round(actor.x), Math.round(actor.y + bob));
  ctx.scale(actor.facing < 0 ? -1 : 1, 1);
  rect(ctx, -7, -5, 5, 5, C.ink);
  rect(ctx, 2, -5, 5, 5, C.ink);
  rect(ctx, -6, -4, 4, 4, C.orange);
  rect(ctx, 3, -4, 4, 4, C.orange);
  outlined(ctx, -7, -2, 14, 11, C.orange);
  rect(ctx, -5, 1, 10, 6, C.orange);
  rect(ctx, -3, 1, 1, 1, C.ink);
  rect(ctx, 3, 1, 1, 1, C.ink);
  rect(ctx, -1, 3, 2, 1, C.red);
  rect(ctx, -7, 5, 14, 3, C.red);
  rect(ctx, -7, 6, 3, 3, C.ink);
  rect(ctx, 4, 6, 3, 3, C.ink);
  ctx.restore();
}

function drawStone(ctx: CanvasRenderingContext2D, x: number, y: number, state: StoneState, elapsed: number, index: number) {
  if (state === 'sunk') {
    rect(ctx, x - 9, y + 1, 18, 2, C.waterLight);
    rect(ctx, x - 5, y + 5, 10, 1, C.waterLight);
    return;
  }
  const wobble = state === 'warning' ? Math.round(Math.sin(elapsed * 34 + index) * 2) : 0;
  const fill = state === 'warning' ? C.gateShut : C.benchLight;
  outlined(ctx, x - 12 + wobble, y - 6, 24, 13, fill);
  rect(ctx, x - 7 + wobble, y - 4, 9, 2, state === 'warning' ? C.orange : C.cream);
  rect(ctx, x + 3 + wobble, y + 1, 5, 2, state === 'warning' ? C.orange : C.cream);
  if (state === 'warning') rect(ctx, x - 1 + wobble, y - 1, 3, 3, C.yellow);
}

function drawRiverReflections(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.globalAlpha *= T.advanced.riverReflectionAlpha;
  rect(ctx, 0, R.channel.y + 13, WORLD.width, 2, C.cream);
  rect(ctx, 0, R.channel.y + 51, WORLD.width, 2, C.waterLight);
  R.stones.forEach((stone) => rect(ctx, stone.x - 12, stone.y + 7, 24, 3, C.cream));
  rect(ctx, R.duck.x - 9, R.channel.y + R.channel.h - 13, 18, 3, C.yellow);
  ctx.restore();
}

export function drawRiver(ctx: CanvasRenderingContext2D, actor: WorldActor, shellsHeld: number, elapsed: number, active: string, progress: string, message: string) {
  ctx.imageSmoothingEnabled = false;
  rect(ctx, 0, 0, WORLD.width, WORLD.height, C.parkGrass);
  const tile = T.advanced.tileSize;
  for (let y = 0; y < WORLD.height; y += tile) {
    for (let x = 0; x < WORLD.width; x += tile) {
      if ((x / tile + y / tile) % 2 === 0) rect(ctx, x, y, tile, tile, C.parkGrassAlt);
      if ((x * 3 + y * 7) % 17 === 0) rect(ctx, x + 6, y + 5, 2, 2, C.grassSpeck);
    }
  }

  rect(ctx, R.channel.x, R.channel.y, R.channel.w, R.channel.h, C.water);
  for (let row = 0; row < 5; row += 1) {
    const waveX = R.channel.x + ((elapsed * 18 + row * 23) % Math.max(1, R.channel.w - 24));
    const waveY = R.channel.y + 8 + row * 15;
    rect(ctx, waveX, waveY, 15, 2, C.waterLight);
    rect(ctx, waveX + 5, waveY + 3, 8, 1, C.cream);
  }

  drawRiverReflections(ctx);
  // Small stepping stones shift through stable, warning and submerged phases.
  R.stones.forEach((stone, index) => drawStone(ctx, stone.x, stone.y, stonePhase(elapsed, index).state, elapsed, index));
  drawShellPile(ctx, R.shells.x, R.shells.y, Math.max(0, 3 - shellsHeld));
  outlined(ctx, R.gate.x - 16, R.gate.y - 12, 32, 24, active === 'riverGate' ? C.green : C.gateShut);
  rect(ctx, R.gate.x - 10, R.gate.y - 8, 20, 16, active === 'riverGate' ? C.cream : C.gateDoor);
  rect(ctx, R.gate.x - 1, R.gate.y - 7, 3, 15, C.ink);
  drawDuck(ctx, R.duck.x, R.duck.y);
  drawEmptyBowl(ctx, WORLD.width - 18, WORLD.height - 17);
  drawCatShadow(ctx, actor.x, actor.y, T.advanced.shadowRiver);
  drawCat(ctx, actor, elapsed);

  const target = active === 'duck' ? R.duck : active === 'shells' ? R.shells : active === 'riverGate' ? R.gate : null;
  if (target) {
    const label = active === 'duck' ? Text.duck : active === 'riverGate' ? Text.gate : Text.shells;
    const bounce = Math.round(Math.sin(elapsed * 6) * 2);
    ctx.font = '7px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labelWidth = Math.ceil(ctx.measureText(label).width) + 6;
    const labelY = target.y < 65 ? target.y + 26 : target.y - 38;
    rect(ctx, target.x - labelWidth / 2 - 1, labelY - 6, labelWidth + 2, 13, C.ink);
    rect(ctx, target.x - labelWidth / 2, labelY - 5, labelWidth, 11, C.cream);
    ctx.fillStyle = C.ink;
    ctx.fillText(label, target.x, labelY);
    rect(ctx, target.x - 5, target.y - 27 + bounce, 11, 11, C.ink);
    rect(ctx, target.x - 4, target.y - 26 + bounce, 9, 9, C.yellow);
    rect(ctx, target.x - 1, target.y - 24 + bounce, 3, 5, C.ink);
    rect(ctx, target.x - 1, target.y - 18 + bounce, 3, 2, C.ink);
  }

  ctx.font = '7px monospace';
  ctx.textBaseline = 'middle';
  if (message) {
    ctx.globalAlpha = 0.82;
    rect(ctx, 6, WORLD.height - 34, WORLD.width - 12, 25, C.ink);
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.white;
    ctx.textAlign = 'center';
    ctx.font = '8px monospace';
    ctx.fillText(message, WORLD.width / 2, WORLD.height - 21, WORLD.width - 20);
  } else {
    ctx.globalAlpha = 0.78;
    rect(ctx, 6, WORLD.height - 34, 83, 16, C.ink);
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.white;
    ctx.textAlign = 'left';
    ctx.fillText(progress, 11, WORLD.height - 26);
  }
}

export function riverPoint(target: string): Point {
  return target === 'duck' ? R.duck : target === 'riverGate' ? R.gate : R.shells;
}

export function riverEntityAt(x: number, y: number, shellsHeld: number, riverRewarded = false): RiverTarget | null {
  if (riverRewarded && Math.hypot(R.gate.x - x, R.gate.y - y) <= T.player.tapRadius + 8) return 'riverGate';
  if (Math.hypot(R.duck.x - x, R.duck.y - y) <= T.player.tapRadius) return 'duck';
  if (shellsHeld < 3 && Math.hypot(R.shells.x - x, R.shells.y - y) <= T.player.tapRadius + 8) return 'shells';
  return null;
}

export function riverCollision(x: number, y: number, elapsed: number) {
  const channel = R.channel;
  const inWater = x > channel.x && x < channel.x + channel.w && y > channel.y && y < channel.y + channel.h;
  return inWater && !stoneAt(x, y, elapsed, false);
}

export function canStandOnRiverRoute(x: number, y: number) {
  const channel = R.channel;
  const inWater = x > channel.x && x < channel.x + channel.w && y > channel.y && y < channel.y + channel.h;
  return !inWater || stoneAt(x, y, 0, true);
}

export function findRiverPath(start: Point, end: Point, elapsed: number): Point[] {
  const step = 8;
  const cols = Math.ceil(WORLD.width / step);
  const rows = Math.ceil(WORLD.height / step);
  const toIndex = (x: number, y: number) => y * cols + x;
  const toPoint = (index: number): Point => ({ x: (index % cols) * step + step / 2, y: Math.floor(index / cols) * step + step / 2 });
  const fromX = Math.max(0, Math.min(cols - 1, Math.floor(start.x / step)));
  const fromY = Math.max(0, Math.min(rows - 1, Math.floor(start.y / step)));
  const toX = Math.max(0, Math.min(cols - 1, Math.floor(end.x / step)));
  const toY = Math.max(0, Math.min(rows - 1, Math.floor(end.y / step)));
  const from = toIndex(fromX, fromY);
  const to = toIndex(toX, toY);
  const queue = [from];
  const previous = new Map<number, number>([[from, -1]]);
  const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let cursor = 0; cursor < queue.length && !previous.has(to); cursor += 1) {
    const current = queue[cursor];
    const gx = current % cols;
    const gy = Math.floor(current / cols);
    for (const [dx, dy] of directions) {
      const x = gx + dx;
      const y = gy + dy;
      if (x < 0 || x >= cols || y < 0 || y >= rows) continue;
      const next = toIndex(x, y);
      const point = toPoint(next);
      if (!previous.has(next) && canStandOnRiverRoute(point.x, point.y)) {
        previous.set(next, current);
        queue.push(next);
      }
    }
  }
  if (!previous.has(to)) return [end];
  const path: Point[] = [];
  for (let node = to; node !== -1; node = previous.get(node) ?? -1) path.push(toPoint(node));
  path.reverse();
  path.push(end);
  return path.slice(1);
}

export function riverHitboxes(actor: WorldActor, shellsHeld: number, elapsed: number, riverRewarded = false) {
  return [
    { x: actor.x - 7, y: actor.y - 8, w: 14, h: 16, color: C.pink },
    { x: R.duck.x - 12, y: R.duck.y - 8, w: 25, h: 18, color: C.yellow },
    ...(shellsHeld < 3 ? [{ x: R.shells.x - 16, y: R.shells.y - 8, w: 33, h: 18, color: C.cream }] : []),
    ...(riverRewarded ? [{ x: R.gate.x - 16, y: R.gate.y - 12, w: 32, h: 24, color: C.green }] : []),
    ...R.stones.filter((_, index) => stonePhase(elapsed, index).state !== 'sunk').map((stone) => ({ x: stone.x - 12, y: stone.y - 7, w: 24, h: 14, color: stonePhase(elapsed, R.stones.indexOf(stone)).state === 'warning' ? C.red : C.yellow })),
  ];
}
