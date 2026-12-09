import { T, WORLD } from './adventureConfig';
import Text from '../locales/ko.json';
import { Point, WorldActor } from './marketWorld';
import { drawCatShadow, drawEmptyBowl } from './ghostProps';

export type ParkTarget = 'momo' | 'bridge' | `petal-${number}`;
const C = WORLD.colors;
const P = WORLD.park;

// Internal constants: authored park prop footprints, tile layout and tiny falling-petal sprite offsets.
function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function outlined(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  rect(ctx, x - 1, y - 1, w + 2, h + 2, C.ink);
  rect(ctx, x, y, w, h, color);
}

function drawMomo(ctx: CanvasRenderingContext2D, x: number, y: number) {
  // Upright ears and a round rabbit face, all made from pixel blocks.
  rect(ctx, x - 9, y - 16, 6, 14, C.ink);
  rect(ctx, x + 3, y - 16, 6, 14, C.ink);
  rect(ctx, x - 7, y - 14, 2, 9, C.pink);
  rect(ctx, x + 5, y - 14, 2, 9, C.pink);
  outlined(ctx, x - 12, y - 7, 24, 20, C.white);
  rect(ctx, x - 8, y - 3, 16, 11, C.cream);
  rect(ctx, x - 5, y, 2, 2, C.ink);
  rect(ctx, x + 3, y, 2, 2, C.ink);
  rect(ctx, x - 1, y + 3, 3, 2, C.red);
  rect(ctx, x - 9, y + 11, 7, 4, C.ink);
  rect(ctx, x + 2, y + 11, 7, 4, C.ink);
}

function drawTree(ctx: CanvasRenderingContext2D, x: number, y: number) {
  rect(ctx, x - 4, y - 1, 8, 15, C.otterBrown);
  rect(ctx, x - 12, y - 8, 24, 8, C.leaf);
  rect(ctx, x - 16, y - 19, 32, 17, C.leafLight);
  rect(ctx, x - 10, y - 26, 20, 12, C.leaf);
  rect(ctx, x - 7, y - 21, 4, 3, C.parkGrassAlt);
  rect(ctx, x + 5, y - 11, 4, 3, C.parkGrassAlt);
}

function drawBench(ctx: CanvasRenderingContext2D, x: number, y: number) {
  outlined(ctx, x - 21, y - 7, 42, 8, C.bench);
  rect(ctx, x - 20, y - 5, 40, 3, C.benchLight);
  rect(ctx, x - 17, y + 2, 4, 8, C.ink);
  rect(ctx, x + 13, y + 2, 4, 8, C.ink);
  rect(ctx, x - 20, y - 12, 40, 3, C.benchLight);
}

function drawPetal(ctx: CanvasRenderingContext2D, x: number, y: number, elapsed: number, picked: boolean) {
  if (picked) return;
  const bob = Math.round(Math.sin(elapsed * 3 + x) * 1);
  rect(ctx, x - 4, y - 2 + bob, 4, 4, C.pink);
  rect(ctx, x + 1, y - 3 + bob, 4, 4, C.petal);
  rect(ctx, x - 1, y + 2 + bob, 4, 3, C.pink);
  rect(ctx, x - 1, y - 1 + bob, 2, 2, C.yellow);
}

function drawPassingPetals(ctx: CanvasRenderingContext2D, actor: WorldActor, elapsed: number) {
  ctx.save();
  ctx.globalAlpha *= T.advanced.petalGhostAlpha;
  for (let index = 0; index < 2; index += 1) {
    const phase = (elapsed * T.advanced.petalFallSpeed + index * 18) % T.advanced.petalFallDistance;
    const x = Math.round(actor.x + Math.sin(elapsed * 2 + index) * 10);
    const y = Math.round(actor.y - 14 + phase);
    rect(ctx, x, y, 3, 3, C.petal);
    rect(ctx, x + 2, y + 2, 2, 2, C.pink);
  }
  ctx.restore();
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

export function drawPark(ctx: CanvasRenderingContext2D, actor: WorldActor, pickedPetals: number[], elapsed: number, active: string, progress: string, message: string, bridgeOpen = false) {
  const tile = T.advanced.tileSize;
  ctx.imageSmoothingEnabled = false;
  rect(ctx, 0, 0, WORLD.width, WORLD.height, C.parkGrass);
  for (let y = 0; y < WORLD.height; y += tile) {
    for (let x = 0; x < WORLD.width; x += tile) {
      if ((x / tile + y / tile) % 2 === 0) rect(ctx, x, y, tile, tile, C.parkGrassAlt);
      if ((x * 5 + y * 11) % 13 === 0) rect(ctx, x + 4, y + 5, 2, 2, C.grassSpeck);
    }
  }

  // Four-tile central promenade with three cross-paths.
  rect(ctx, WORLD.width / 2 - tile * 2, 0, tile * 4, WORLD.height, C.dirt);
  for (const y of [100, 196, 292]) rect(ctx, 0, y, WORLD.width, tile * 3, C.dirt);
  for (let y = 8; y < WORLD.height; y += tile * 2) rect(ctx, WORLD.width / 2 - 2, y, 4, 7, C.benchLight);
  for (const y of [100, 196, 292]) {
    for (let x = 8; x < WORLD.width; x += tile * 2) rect(ctx, x, y + 22, 8, 3, C.benchLight);
  }

  // The north bridge is fenced until Momo's request is complete.
  rect(ctx, WORLD.park.bridge.x - 24, 0, 48, 31, bridgeOpen ? C.benchLight : C.fence);
  if (!bridgeOpen) {
    for (let x = WORLD.park.bridge.x - 22; x <= WORLD.park.bridge.x + 22; x += 11) {
      rect(ctx, x, 4, 3, 24, C.fence);
      rect(ctx, x - 2, 8, 8, 3, C.cream);
    }
  } else {
    rect(ctx, WORLD.park.bridge.x - 18, 5, 36, 22, C.benchLight);
    for (let x = WORLD.park.bridge.x - 14; x < WORLD.park.bridge.x + 14; x += 9) rect(ctx, x, 6, 5, 20, C.bench);
  }

  // Pond and bank are scenery plus a solid obstacle. Water ripples move slowly.
  const pond = P.pond;
  outlined(ctx, pond.x - 4, pond.y - 4, pond.w + 8, pond.h + 8, C.grassSpeck);
  rect(ctx, pond.x, pond.y, pond.w, pond.h, C.water);
  for (let row = 0; row < 5; row += 1) {
    const waveX = pond.x + 9 + ((elapsed * 12 + row * 17) % Math.max(1, pond.w - 30));
    rect(ctx, waveX, pond.y + 11 + row * 13, 18, 2, C.waterLight);
    rect(ctx, waveX + 4, pond.y + 14 + row * 13, 9, 1, C.cream);
  }
  rect(ctx, pond.x + 9, pond.y + pond.h + 2, 3, 3, C.leaf);
  rect(ctx, pond.x + pond.w - 8, pond.y - 5, 3, 3, C.leafLight);

  const petals = P.flowers.map((point, id) => ({ id, point }));
  const depthItems: Array<{ depth: number; draw: () => void }> = [];
  drawEmptyBowl(ctx, WORLD.width - 18, WORLD.height - 17);
  P.benches.forEach((point) => depthItems.push({ depth: point.y + 10, draw: () => drawBench(ctx, point.x, point.y) }));
  P.trees.forEach((point) => depthItems.push({ depth: point.y + 13, draw: () => drawTree(ctx, point.x, point.y) }));
  petals.forEach(({ id, point }) => depthItems.push({ depth: point.y, draw: () => drawPetal(ctx, point.x, point.y, elapsed, pickedPetals.includes(id)) }));
  depthItems.push({ depth: P.momo.y + 15, draw: () => drawMomo(ctx, P.momo.x, P.momo.y) });
  depthItems.push({ depth: actor.y + 7, draw: () => drawCatShadow(ctx, actor.x, actor.y, T.advanced.shadowPark) });
  depthItems.push({ depth: actor.y + 8, draw: () => drawCat(ctx, actor, elapsed) });
  depthItems.sort((a, b) => a.depth - b.depth).forEach((item) => item.draw());
  drawPassingPetals(ctx, actor, elapsed);

  const targetPoint = active === 'momo' ? P.momo : active === 'bridge' ? P.bridge : active.startsWith('petal-') ? P.flowers[Number(active.slice(6))] : null;
  if (targetPoint) {
    const label = active === 'momo' ? Text.momo : active === 'bridge' ? Text.bridge : Text.petal;
    const bounce = Math.round(Math.sin(elapsed * 6) * 2);
    ctx.font = '7px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labelWidth = Math.ceil(ctx.measureText(label).width) + 6;
    const labelY = targetPoint.y < 46 ? targetPoint.y + 20 : targetPoint.y - 35;
    rect(ctx, targetPoint.x - labelWidth / 2 - 1, labelY - 6, labelWidth + 2, 13, C.ink);
    rect(ctx, targetPoint.x - labelWidth / 2, labelY - 5, labelWidth, 11, C.cream);
    ctx.fillStyle = C.ink;
    ctx.fillText(label, targetPoint.x, labelY);
    rect(ctx, targetPoint.x - 5, targetPoint.y - 25 + bounce, 11, 11, C.ink);
    rect(ctx, targetPoint.x - 4, targetPoint.y - 24 + bounce, 9, 9, C.yellow);
    rect(ctx, targetPoint.x - 1, targetPoint.y - 22 + bounce, 3, 5, C.ink);
    rect(ctx, targetPoint.x - 1, targetPoint.y - 16 + bounce, 3, 2, C.ink);
  }

  ctx.font = '7px monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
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
    ctx.fillText(progress, 11, WORLD.height - 26);
  }
}

export function parkPoint(target: string): Point {
  if (target === 'momo') return P.momo;
  if (target === 'bridge') return P.bridge;
  if (target === 'bridge') return P.bridge;
  const index = Number(target.slice(6));
  return P.flowers[index] ?? P.momo;
}

export function parkEntityAt(x: number, y: number, collected: number[], bridgeOpen = false): ParkTarget | null {
  if (bridgeOpen && Math.hypot(P.bridge.x - x, P.bridge.y - y) <= T.player.tapRadius + 8) return 'bridge';
  if (Math.hypot(P.momo.x - x, P.momo.y - y) <= T.player.tapRadius) return 'momo';
  const id = P.flowers.findIndex((point, index) => !collected.includes(index) && Math.hypot(point.x - x, point.y - y) <= T.player.tapRadius);
  return id >= 0 ? `petal-${id}` : null;
}

function collidesWithParkObstacle(x: number, y: number) {
  const pond = P.pond;
  if (x > pond.x - 7 && x < pond.x + pond.w + 7 && y > pond.y - 7 && y < pond.y + pond.h + 7) return true;
  if (P.benches.some((bench) => x > bench.x - 24 && x < bench.x + 24 && y > bench.y - 8 && y < bench.y + 12)) return true;
  return P.trees.some((tree) => x > tree.x - 17 && x < tree.x + 17 && y > tree.y - 26 && y < tree.y + 15);
}

export function canStandInPark(x: number, y: number, bridgeOpen = false) {
  const fencedBridge = !bridgeOpen && x > P.bridge.x - 25 && x < P.bridge.x + 25 && y < 32;
  return x > T.advanced.worldEdgeInset && x < WORLD.width - T.advanced.worldEdgeInset && y > 12 && y < WORLD.height - 9 && !fencedBridge && !collidesWithParkObstacle(x, y);
}

export function findParkPath(start: Point, end: Point, bridgeOpen = false): Point[] {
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
          const pointAtCell = { x: x * step + step / 2, y: y * step + step / 2 };
          if (x >= 0 && x < cols && y >= 0 && y < rows && canStandInPark(pointAtCell.x, pointAtCell.y, bridgeOpen)) return toIndex(x, y);
        }
      }
    }
    return toIndex(cx, cy);
  };
  const from = nearest(start);
  const to = nearest(end);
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
      if (!previous.has(next) && canStandInPark(point.x, point.y, bridgeOpen)) {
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

export function parkHitboxes(actor: WorldActor, collected: number[]) {
  const pond = P.pond;
  return [
    { x: actor.x - 7, y: actor.y - 8, w: 14, h: 16, color: C.pink },
    { x: P.momo.x - 12, y: P.momo.y - 16, w: 24, h: 31, color: C.green },
    ...P.flowers.flatMap((point, id) => collected.includes(id) ? [] : [{ x: point.x - 5, y: point.y - 5, w: 10, h: 10, color: C.pink }]),
    { x: pond.x, y: pond.y, w: pond.w, h: pond.h, color: C.water },
    ...P.benches.map((point) => ({ x: point.x - 21, y: point.y - 7, w: 42, h: 18, color: C.bench })),
    ...P.trees.map((point) => ({ x: point.x - 17, y: point.y - 26, w: 34, h: 41, color: C.leaf })),
  ];
}
