import { BASE_WORLD_WIDTH, T, WORLD } from './adventureConfig';
import Text from '../locales/ko.json';
import { drawCatShadow, drawEmptyBowl } from './ghostProps';

export type Point = { x: number; y: number };
export type Cart = { x: number; y: number; lane: number; w: number; speedKey: 'speedOne' | 'speedTwo' | 'speedThree' };
export type WorldActor = { x: number; y: number; facing: number; walking: boolean; fish: boolean; fishCount: number; invincible: number };

const C = WORLD.colors;
// Internal constants: hand-authored pixel-art block coordinates and sprite anatomy.
const cartSeed: Cart[] = [
  { x: 54, y: WORLD.lanes[0], lane: 0, w: 48, speedKey: 'speedOne' },
  { x: 227, y: WORLD.lanes[1], lane: 1, w: 54, speedKey: 'speedTwo' },
  { x: 94, y: WORLD.lanes[2], lane: 2, w: 46, speedKey: 'speedThree' },
];

export function createCarts(): Cart[] {
  return cartSeed.map((cart) => ({ ...cart, x: cart.x * WORLD.width / BASE_WORLD_WIDTH }));
}

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function outlinedBlock(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string) {
  rect(ctx, x - 1, y - 1, w + 2, h + 2, C.ink);
  rect(ctx, x, y, w, h, fill);
}

function drawCat(ctx: CanvasRenderingContext2D, x: number, y: number, facing: number, walking: boolean, fishCount: number, blink: boolean, elapsed: number) {
  if (blink && Math.floor(elapsed * 12) % 2 === 0) return;
  const bob = walking ? Math.round(Math.sin(elapsed * 18)) : 0;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y + bob));
  ctx.scale(facing < 0 ? -1 : 1, 1);
  rect(ctx, -7, -5, 5, 5, C.ink);
  rect(ctx, 2, -5, 5, 5, C.ink);
  rect(ctx, -6, -4, 4, 4, C.orange);
  rect(ctx, 3, -4, 4, 4, C.orange);
  outlinedBlock(ctx, -7, -2, 14, 11, C.orange);
  rect(ctx, -5, 1, 10, 6, C.orange);
  rect(ctx, -3, 1, 1, 1, C.ink);
  rect(ctx, 3, 1, 1, 1, C.ink);
  rect(ctx, -1, 3, 2, 1, C.red);
  rect(ctx, -7, 5, 14, 3, C.red);
  rect(ctx, -7, 6, 3, 3, C.ink);
  rect(ctx, 4, 6, 3, 3, C.ink);
  if (fishCount > 0) {
    for (let fishIndex = 0; fishIndex < fishCount; fishIndex += 1) {
      const fishX = 7 + fishIndex * 4;
      rect(ctx, fishX, -2 + (fishIndex % 2), 4, 2, C.cream);
      rect(ctx, fishX + 3, -3 + (fishIndex % 2), 2, 4, C.cream);
      rect(ctx, fishX + 1, -2 + (fishIndex % 2), 1, 1, C.ink);
    }
  }
  ctx.restore();
}

function drawBird(ctx: CanvasRenderingContext2D, x: number, y: number) {
  outlinedBlock(ctx, x - 9, y - 8, 18, 16, C.pink);
  rect(ctx, x - 6, y - 5, 11, 9, C.cream);
  rect(ctx, x + 3, y - 2, 5, 3, C.yellow);
  rect(ctx, x - 4, y - 4, 2, 2, C.ink);
  rect(ctx, x + 2, y - 4, 2, 2, C.ink);
  rect(ctx, x - 7, y + 6, 5, 3, C.ink);
  rect(ctx, x + 2, y + 6, 5, 3, C.ink);
}

function drawOtter(ctx: CanvasRenderingContext2D, x: number, y: number) {
  outlinedBlock(ctx, x - 10, y - 8, 20, 16, C.otterBrown);
  rect(ctx, x - 7, y - 5, 14, 10, C.orange);
  rect(ctx, x - 5, y - 3, 2, 2, C.ink);
  rect(ctx, x + 3, y - 3, 2, 2, C.ink);
  rect(ctx, x - 2, y, 4, 2, C.ink);
  rect(ctx, x - 9, y + 7, 6, 3, C.ink);
  rect(ctx, x + 3, y + 7, 6, 3, C.ink);
}

function drawFishCrate(ctx: CanvasRenderingContext2D, x: number, y: number) {
  outlinedBlock(ctx, x - 15, y - 10, 30, 20, C.fishWood);
  rect(ctx, x - 12, y - 7, 24, 2, C.fishWoodLight);
  rect(ctx, x - 12, y - 1, 24, 2, C.fishWoodLight);
  rect(ctx, x - 12, y + 5, 24, 2, C.fishWoodLight);
  rect(ctx, x - 5, y - 7, 2, 14, C.ink);
  rect(ctx, x + 5, y - 7, 2, 14, C.ink);
  for (let fishIndex = 0; fishIndex < 3; fishIndex += 1) {
    const fishX = x - 9 + fishIndex * 7;
    rect(ctx, fishX, y - 4, 5, 3, C.cream);
    rect(ctx, fishX + 4, y - 5, 3, 5, C.cream);
    rect(ctx, fishX + 2, y - 3, 1, 1, C.ink);
  }
}

function drawLooseFish(ctx: CanvasRenderingContext2D, x: number, y: number, expiresAt: number, now: number) {
  if (expiresAt - now <= 3000 && Math.floor(now / 150) % 2 === 0) return;
  rect(ctx, x - 5, y - 2, 8, 4, C.cream);
  rect(ctx, x + 1, y - 4, 4, 8, C.cream);
  rect(ctx, x - 1, y - 1, 1, 1, C.ink);
}

function drawCart(ctx: CanvasRenderingContext2D, cart: Cart, elapsed: number) {
  const wobble = Math.round(Math.sin(elapsed * 7 + cart.lane) * 1);
  outlinedBlock(ctx, cart.x - cart.w / 2, cart.y - 7 + wobble, cart.w, 13, C.blue);
  rect(ctx, cart.x - cart.w / 2 + 4, cart.y - 10 + wobble, cart.w - 8, 7, C.cream);
  rect(ctx, cart.x - cart.w / 2 + 8, cart.y - 8 + wobble, 7, 3, C.red);
  rect(ctx, cart.x + 3, cart.y - 8 + wobble, 8, 3, C.yellow);
  rect(ctx, cart.x - cart.w / 2 + 4, cart.y + 6 + wobble, 6, 3, C.ink);
  rect(ctx, cart.x + cart.w / 2 - 10, cart.y + 6 + wobble, 6, 3, C.ink);
}

export function drawMarket(ctx: CanvasRenderingContext2D, actor: WorldActor, carts: Cart[], delivered: number, elapsed: number, active: string, progress: string, message: string, droppedFish: Array<{ id: number; x: number; y: number; expiresAt: number }> = []) {
  const width = WORLD.width;
  const height = WORLD.height;
  ctx.imageSmoothingEnabled = false;
  rect(ctx, 0, 0, width, height, C.grass);
  const tile = T.advanced.tileSize;
  for (let y = 0; y < height; y += tile) {
    for (let x = 0; x < width; x += tile) {
      if ((x / tile + y / tile) % 2 === 0) rect(ctx, x, y, tile, tile, C.grassLight);
      if ((x * 7 + y * 3) % 11 === 0) rect(ctx, x + 4, y + 9, 2, 2, C.grassSpeck);
    }
  }

  rect(ctx, 0, 92, width, 43, C.dirt);
  rect(ctx, 0, 135, width, 162, C.road);
  rect(ctx, 0, 141, width, 3, C.roadLight);
  rect(ctx, 0, 291, width, 39, C.dirt);
  rect(ctx, 0, 329, width, height - 329, C.grass);
  for (let x = 5; x < width; x += 28) {
    rect(ctx, x, 134, 13, 2, C.cream);
    rect(ctx, x, 296, 13, 2, C.cream);
  }

  // Market awnings and low fences are deliberately made from crisp rectangles.
  for (const stall of WORLD.stalls) {
    outlinedBlock(ctx, stall.x, stall.y, stall.w, stall.h, C.stall);
    rect(ctx, stall.x + 3, stall.y + 5, stall.w - 6, 8, C.red);
    rect(ctx, stall.x + 3, stall.y + 13, stall.w - 6, 3, C.cream);
    rect(ctx, stall.x + 5, stall.y + 21, stall.w - 10, stall.h - 25, C.stallInterior);
    rect(ctx, stall.x + 7, stall.y + stall.h - 9, stall.w - 14, 2, C.cream);
  }
  for (let x = 69; x < width - 67; x += 18) {
    rect(ctx, x, 125, 3, 10, C.fence);
    rect(ctx, x, 126, 13, 2, C.cream);
    rect(ctx, x, 297, 3, 10, C.fence);
    rect(ctx, x, 297, 13, 2, C.cream);
  }

  // North gate stays shut until all three deliveries are complete.
  outlinedBlock(ctx, WORLD.market.gate.x - 20, 0, 40, 33, delivered >= 3 ? C.green : C.gateShut);
  rect(ctx, WORLD.market.gate.x - 14, 4, 28, 25, delivered >= 3 ? C.cream : C.gateDoor);
  rect(ctx, WORLD.market.gate.x - 2, 6, 4, 23, C.ink);
  rect(ctx, WORLD.market.gate.x - 12, 9, 8, 2, C.ink);
  rect(ctx, WORLD.market.gate.x + 4, 9, 8, 2, C.ink);
  if (delivered >= 3) {
    rect(ctx, WORLD.market.gate.x - 3, 17 + Math.round(Math.sin(elapsed * 5)), 6, 6, C.yellow);
  }

  drawFishCrate(ctx, WORLD.market.fish.x, WORLD.market.fish.y);
  drawBird(ctx, WORLD.market.bird.x, WORLD.market.bird.y);
  drawOtter(ctx, WORLD.market.otter.x, WORLD.market.otter.y);
  carts.forEach((cart) => drawCart(ctx, cart, elapsed));
  const now = Date.now();
  droppedFish.forEach((fish) => drawLooseFish(ctx, fish.x, fish.y, fish.expiresAt, now));
  drawEmptyBowl(ctx, width - 18, height - 17);
  drawCatShadow(ctx, actor.x, actor.y, T.advanced.shadowMarket);
  drawCat(ctx, actor.x, actor.y, actor.facing, actor.walking, actor.fishCount, actor.invincible > 0, elapsed);

  const looseTarget = active.startsWith('dropped-fish-') ? droppedFish.find((fish) => fish.id === Number(active.slice(13))) : null;
  const target = looseTarget ?? (active === 'bird' ? WORLD.market.bird : active === 'fish' ? WORLD.market.fish : active === 'otter' ? WORLD.market.otter : active === 'gate' ? WORLD.market.gate : null);
  if (target) {
    const bounce = Math.round(Math.sin(elapsed * 6) * 2);
    const targetName = active.startsWith('dropped-fish-') ? Text.looseFish : active === 'bird' ? Text.bird : active === 'fish' ? Text.fishBox : active === 'otter' ? Text.otter : Text.gate;
    ctx.font = '7px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labelWidth = Math.ceil(ctx.measureText(targetName).width) + 6;
    const labelY = target.y < 42 ? target.y + 19 : target.y - 39;
    rect(ctx, target.x - labelWidth / 2 - 1, labelY - 6, labelWidth + 2, 13, C.ink);
    rect(ctx, target.x - labelWidth / 2, labelY - 5, labelWidth, 11, C.cream);
    ctx.fillStyle = C.ink;
    ctx.fillText(targetName, target.x, labelY + 0.5);
    rect(ctx, target.x - 5, target.y - 24 + bounce, 11, 11, C.ink);
    rect(ctx, target.x - 4, target.y - 23 + bounce, 9, 9, C.yellow);
    rect(ctx, target.x - 1, target.y - 21 + bounce, 3, 5, C.ink);
    rect(ctx, target.x - 1, target.y - 15 + bounce, 3, 2, C.ink);
  }

  const spark = (x: number, y: number) => {
    rect(ctx, x - 1, y - 4, 2, 9, C.yellow);
    rect(ctx, x - 4, y - 1, 9, 2, C.yellow);
    rect(ctx, x - 2, y - 2, 5, 5, C.cream);
  };
  spark(30, 112 + Math.round(Math.sin(elapsed * 2) * 2));
  spark(width - 31, 320 + Math.round(Math.sin(elapsed * 2.3) * 2));
  if (message) {
    ctx.globalAlpha = 0.82;
    rect(ctx, 6, height - 34, width - 12, 25, C.ink);
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.white;
    ctx.font = '8px monospace';
    ctx.fillText(message, width / 2, height - 21, width - 20);
  } else if (progress) {
    ctx.globalAlpha = 0.78;
    rect(ctx, 6, height - 34, 83, 16, C.ink);
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.white;
    ctx.font = '7px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(progress, 11, height - 26);
  }
}

export function pointFor(target: string): Point {
  if (target === 'bird') return WORLD.market.bird;
  if (target === 'fish') return WORLD.market.fish;
  if (target === 'otter') return WORLD.market.otter;
  return WORLD.market.gate;
}

export function entityAt(x: number, y: number): string | null {
  const candidates: Array<[string, Point, number]> = [
    ['bird', WORLD.market.bird, T.player.tapRadius], ['fish', WORLD.market.fish, T.player.tapRadius], ['otter', WORLD.market.otter, T.player.tapRadius], ['gate', WORLD.market.gate, T.player.tapRadius],
  ];
  return candidates.find(([, p, radius]) => Math.hypot(p.x - x, p.y - y) < radius)?.[0] ?? null;
}

function blocked(x: number, y: number) {
  if (x < T.advanced.worldEdgeInset || x > WORLD.width - T.advanced.worldEdgeInset || y < 12 || y > WORLD.height - 10) return true;
  return WORLD.stalls.some((s) => x > s.x - 9 && x < s.x + s.w + 9 && y > s.y - 9 && y < s.y + s.h + 9);
}

export function findPath(start: Point, end: Point): Point[] {
  const step = Math.max(6, Math.round(T.advanced.tileSize / 2));
  const cols = Math.ceil(WORLD.width / step);
  const rows = Math.ceil(WORLD.height / step);
  const toIndex = (x: number, y: number) => y * cols + x;
  const toPoint = (index: number): Point => ({ x: (index % cols) * step + step / 2, y: Math.floor(index / cols) * step + step / 2 });
  const nearest = (point: Point) => {
    const cx = Math.max(0, Math.min(cols - 1, Math.floor(point.x / step)));
    const cy = Math.max(0, Math.min(rows - 1, Math.floor(point.y / step)));
    for (let radius = 0; radius < Math.max(cols, rows); radius += 1) {
      for (let oy = -radius; oy <= radius; oy += 1) {
        for (let ox = -radius; ox <= radius; ox += 1) {
          if (Math.abs(ox) !== radius && Math.abs(oy) !== radius) continue;
          const x = cx + ox;
          const y = cy + oy;
          if (x >= 0 && x < cols && y >= 0 && y < rows && !blocked(x * step + step / 2, y * step + step / 2)) return toIndex(x, y);
        }
      }
    }
    return toIndex(cx, cy);
  };
  const from = nearest(start);
  const to = nearest(end);
  const queue = [from];
  const previous = new Map<number, number>();
  previous.set(from, -1);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let cursor = 0; cursor < queue.length && !previous.has(to); cursor += 1) {
    const current = queue[cursor];
    const gx = current % cols;
    const gy = Math.floor(current / cols);
    for (const [dx, dy] of dirs) {
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const next = toIndex(nx, ny);
      const p = toPoint(next);
      if (!previous.has(next) && !blocked(p.x, p.y)) {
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

export function hitboxList(actor: WorldActor, carts: Cart[], droppedFish: Array<{ x: number; y: number }> = []) {
  return [
    { x: actor.x - 7, y: actor.y - 8, w: 14, h: 16, color: C.pink },
    ...droppedFish.map((fish) => ({ x: fish.x - 5, y: fish.y - 4, w: 10, h: 8, color: C.orange })),
    ...carts.map((cart) => ({ x: cart.x - cart.w / 2, y: cart.y - 7, w: cart.w, h: 14, color: C.yellow })),
    { x: WORLD.market.bird.x - 10, y: WORLD.market.bird.y - 9, w: 20, h: 18, color: C.green },
    { x: WORLD.market.fish.x - 15, y: WORLD.market.fish.y - 10, w: 30, h: 20, color: C.orange },
    { x: WORLD.market.otter.x - 10, y: WORLD.market.otter.y - 8, w: 20, h: 16, color: C.pink },
    { x: WORLD.market.gate.x - 20, y: 0, w: 40, h: 33, color: C.green },
  ];
}
