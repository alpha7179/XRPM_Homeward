import { T, WORLD } from './adventureConfig';
import Text from '../locales/ko.json';
import { Point, WorldActor } from './marketWorld';
import type { FishDrop, Run } from './gameTypes';
import { drawCatShadow, drawEmptyBowl } from './ghostProps';

export type ConstructionTarget = 'foreman' | 'lunches' | 'constructionGate' | `dropped-lunch-${number}`;
type Forklift = { x: number; y: number; dx: number; dy: number; angle: number };
type DropState = { x: number; y: number; state: 'idle' | 'warning' | 'impact'; scale: number };
const C = WORLD.colors;
const W = WORLD.construction;
// Internal constants: fixed prop outlines, safe footprints, and pixel-art worksite details.
const impactSeconds = 0.42;
const warningGrowMin = 0.38;
const forkliftSpotLength = 94;

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function outlined(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string) {
  rect(ctx, x - 1, y - 1, w + 2, h + 2, C.ink);
  rect(ctx, x, y, w, h, fill);
}

function isInRect(point: Point, area: { x: number; y: number; w: number; h: number }) {
  return point.x >= area.x && point.x <= area.x + area.w && point.y >= area.y && point.y <= area.y + area.h;
}

function isDropSafe(point: Point) {
  return W.safetyZones.some((zone) => isInRect(point, zone));
}

function pathState(elapsed: number, zoneIndex: number): DropState {
  const zone = W.dropZones[zoneIndex];
  if (isDropSafe(zone)) return { x: zone.x, y: zone.y, state: 'idle', scale: 0 };
  const period = T.construction.dropPeriodSeconds;
  const phase = ((elapsed + zone.offset) % period + period) % period;
  const warningAt = Math.max(0, period - T.construction.dropWarningSeconds);
  if (phase < impactSeconds) return { x: zone.x, y: zone.y, state: 'impact', scale: 1 };
  if (phase >= warningAt) return { x: zone.x, y: zone.y, state: 'warning', scale: warningGrowMin + (phase - warningAt) / T.construction.dropWarningSeconds * (1 - warningGrowMin) };
  return { x: zone.x, y: zone.y, state: 'idle', scale: 0 };
}

export function constructionWarningEvents(elapsed: number) {
  const period = T.construction.dropPeriodSeconds;
  return W.dropZones.flatMap((zone, index) => {
    if (isDropSafe(zone)) return [];
    const absolute = elapsed + zone.offset;
    const cycle = Math.floor(absolute / period);
    const phase = absolute - cycle * period;
    return phase >= period - T.construction.dropWarningSeconds ? [`${index}:${cycle}`] : [];
  });
}

export function constructionImpactEvents(elapsed: number) {
  const period = T.construction.dropPeriodSeconds;
  return W.dropZones.flatMap((zone, index) => {
    if (isDropSafe(zone)) return [];
    const absolute = elapsed + zone.offset;
    const cycle = Math.floor(absolute / period);
    const phase = absolute - cycle * period;
    return phase < impactSeconds ? [`${index}:${cycle}`] : [];
  });
}

function routePosition(route: Point[], elapsed: number, phase: number): Forklift {
  const lengths = route.map((point, index) => {
    const next = route[(index + 1) % route.length];
    return Math.hypot(next.x - point.x, next.y - point.y);
  });
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let distance = ((elapsed * T.advanced.forkliftSpeed + phase) % total + total) % total;
  for (let index = 0; index < route.length; index += 1) {
    const from = route[index];
    const to = route[(index + 1) % route.length];
    const length = lengths[index];
    if (distance <= length) {
      const dx = (to.x - from.x) / length;
      const dy = (to.y - from.y) / length;
      return { x: from.x + dx * distance, y: from.y + dy * distance, dx, dy, angle: Math.atan2(dy, dx) };
    }
    distance -= length;
  }
  return { x: route[0].x, y: route[0].y, dx: 1, dy: 0, angle: 0 };
}

export function forkliftsAt(elapsed: number): Forklift[] {
  return W.forkliftRoutes.map((route, index) => routePosition(route, elapsed, index * 155));
}

function inHeadlight(point: Point, forklift: Forklift) {
  const dx = point.x - forklift.x;
  const dy = point.y - forklift.y;
  const along = dx * forklift.dx + dy * forklift.dy;
  const across = Math.abs(dx * forklift.dy - dy * forklift.dx);
  return along > 8 && along < forkliftSpotLength && across < 10 + along * 0.28;
}

export function constructionHitAt(x: number, y: number, elapsed: number): 'forklift' | 'drop' | null {
  const point = { x, y };
  const forkliftHit = forkliftsAt(elapsed).some((forklift) => Math.abs(forklift.x - x) < 14 && Math.abs(forklift.y - y) < 10 || inHeadlight(point, forklift));
  if (forkliftHit) return 'forklift';
  const impactHit = W.dropZones.some((_, index) => {
    const drop = pathState(elapsed, index);
    return drop.state === 'impact' && !isDropSafe(point) && Math.abs(drop.x - x) < T.advanced.tileSize && Math.abs(drop.y - y) < T.advanced.tileSize;
  });
  return impactHit ? 'drop' : null;
}

export function forkliftDistance(x: number, y: number, elapsed: number) {
  return Math.min(...forkliftsAt(elapsed).map((forklift) => Math.hypot(forklift.x - x, forklift.y - y)));
}

function drawStripeBarrier(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  outlined(ctx, x, y, w, h, C.yellow);
  for (let px = x + 2; px < x + w - 3; px += 15) {
    rect(ctx, px, y + 2, 7, h - 4, C.ink);
    rect(ctx, px + 8, y + 2, 4, h - 4, C.cream);
  }
  rect(ctx, x - 4, y + h - 2, 5, 5, C.ink);
  rect(ctx, x + w - 1, y + h - 2, 5, 5, C.ink);
}

function drawCone(ctx: CanvasRenderingContext2D, x: number, y: number) {
  rect(ctx, x - 7, y + 6, 14, 3, C.ink);
  rect(ctx, x - 5, y + 3, 10, 3, C.orange);
  rect(ctx, x - 3, y - 2, 6, 5, C.orange);
  rect(ctx, x - 2, y + 1, 4, 2, C.cream);
  rect(ctx, x - 1, y - 5, 2, 3, C.orange);
}

function drawContainer(ctx: CanvasRenderingContext2D) {
  const box = W.container;
  outlined(ctx, box.x, box.y, box.w, box.h, C.blue);
  rect(ctx, box.x + 4, box.y + 7, box.w - 8, 6, C.cream);
  rect(ctx, box.x + box.w - 16, box.y + 17, 9, box.h - 24, C.gateShut);
  rect(ctx, box.x + 6, box.y + 19, box.w - 27, 2, C.white);
  rect(ctx, box.x + 6, box.y + 26, box.w - 27, 2, C.white);
  rect(ctx, box.x + 6, box.y + 33, box.w - 27, 2, C.white);
  rect(ctx, box.x + box.w - 12, box.y + 29, 2, 2, C.yellow);
}

function drawSteel(ctx: CanvasRenderingContext2D) {
  const pile = W.steelPile;
  outlined(ctx, pile.x, pile.y + 14, pile.w, pile.h - 14, C.shadow);
  for (let beam = 0; beam < 4; beam += 1) {
    const offset = beam * 7;
    rect(ctx, pile.x + offset, pile.y + 6 + (beam % 2) * 5, pile.w - offset - 3, 5, beam % 2 ? C.roadLight : C.blue);
    rect(ctx, pile.x + offset + 4, pile.y + 7 + (beam % 2) * 5, pile.w - offset - 10, 1, C.white);
  }
}

function drawForeman(ctx: CanvasRenderingContext2D, x: number, y: number) {
  rect(ctx, x - 7, y - 14, 5, 9, C.ink);
  rect(ctx, x + 2, y - 14, 5, 9, C.ink);
  rect(ctx, x - 6, y - 12, 3, 6, C.otterBrown);
  rect(ctx, x + 3, y - 12, 3, 6, C.otterBrown);
  outlined(ctx, x - 11, y - 7, 22, 17, C.otterBrown);
  rect(ctx, x - 7, y - 3, 14, 8, C.orange);
  rect(ctx, x - 5, y - 1, 2, 2, C.ink);
  rect(ctx, x + 3, y - 1, 2, 2, C.ink);
  rect(ctx, x - 2, y + 2, 4, 2, C.ink);
  rect(ctx, x - 8, y + 8, 6, 3, C.ink);
  rect(ctx, x + 2, y + 8, 6, 3, C.ink);
  rect(ctx, x - 10, y - 10, 20, 4, C.yellow);
  rect(ctx, x - 7, y - 15, 14, 5, C.yellow);
}

function drawLunches(ctx: CanvasRenderingContext2D, x: number, y: number, count: number) {
  for (let index = 0; index < count; index += 1) {
    const lunchX = x + (index - (count - 1) / 2) * 11;
    outlined(ctx, lunchX - 5, y - 5 + (index % 2) * 2, 10, 8, index % 2 ? C.red : C.orange);
    rect(ctx, lunchX - 3, y - 1 + (index % 2) * 2, 6, 1, C.cream);
    rect(ctx, lunchX - 1, y - 4 + (index % 2) * 2, 2, 6, C.yellow);
  }
}

function drawConstructionCat(ctx: CanvasRenderingContext2D, actor: WorldActor, elapsed: number, lunchCount: number) {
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
  for (let index = 0; index < lunchCount; index += 1) {
    const lunchX = 7 + index * 4;
    outlined(ctx, lunchX, -2 + (index % 2), 5, 4, C.orange);
    rect(ctx, lunchX + 1, -1 + (index % 2), 3, 1, C.cream);
  }
  ctx.restore();
}

function drawForklift(ctx: CanvasRenderingContext2D, forklift: Forklift) {
  ctx.save();
  ctx.translate(forklift.x, forklift.y);
  ctx.rotate(forklift.angle);
  ctx.globalAlpha = 0.16;
  for (let stripe = 0; stripe < 7; stripe += 1) {
    rect(ctx, 8 + stripe * 10, -7 - stripe * 3, 12, 14 + stripe * 6, C.yellow);
  }
  ctx.globalAlpha = 1;
  outlined(ctx, -12, -8, 25, 16, C.blue);
  rect(ctx, -8, -6, 12, 8, C.roadLight);
  rect(ctx, -5, -4, 7, 1, C.cream);
  rect(ctx, 10, -13, 3, 18, C.yellow);
  rect(ctx, 10, 4, 13, 3, C.ink);
  rect(ctx, -8, 8, 7, 3, C.ink);
  rect(ctx, 6, 8, 7, 3, C.ink);
  ctx.restore();
}

function drawCrane(ctx: CanvasRenderingContext2D) {
  outlined(ctx, 8, 0, 12, 46, C.yellow);
  rect(ctx, 14, 7, 208, 9, C.yellow);
  rect(ctx, 25, 10, 184, 2, C.ink);
  rect(ctx, 27, 16, 4, 40, C.ink);
  rect(ctx, 27, 52, 20, 3, C.roadLight);
  rect(ctx, 210, 15, 4, 60, C.ink);
  rect(ctx, 205, 72, 14, 4, C.yellow);
}

function drawSignAndGate(ctx: CanvasRenderingContext2D, open: boolean) {
  const gate = W.exitGate;
  outlined(ctx, gate.x - 18, 0, 36, 42, open ? C.green : C.gateShut);
  rect(ctx, gate.x - 12, 5, 24, 32, open ? C.cream : C.blue);
  rect(ctx, gate.x - 2, 7, 4, 29, C.ink);
  rect(ctx, gate.x - 10, 12, 6, 2, C.ink);
  rect(ctx, gate.x + 4, 12, 6, 2, C.ink);
  outlined(ctx, W.exitSign.x - 25, W.exitSign.y - 7, 48, 15, C.green);
  rect(ctx, W.exitSign.x - 20, W.exitSign.y - 3, 28, 2, C.white);
  rect(ctx, W.exitSign.x + 10, W.exitSign.y - 2, 6, 1, C.yellow);
  rect(ctx, W.exitSign.x + 12, W.exitSign.y - 4, 4, 5, C.yellow);
}

function drawDropZone(ctx: CanvasRenderingContext2D, state: DropState, elapsed: number) {
  if (state.state === 'idle') return;
  const w = T.advanced.tileSize * 2 * Math.max(warningGrowMin, state.scale);
  const h = T.advanced.tileSize * 2 * Math.max(warningGrowMin, state.scale);
  if (state.state === 'warning') {
    ctx.globalAlpha = 0.28 + state.scale * 0.35;
    rect(ctx, state.x - w / 2, state.y - h / 2, w, h, C.red);
    ctx.globalAlpha = 1;
  } else {
    const shake = Math.round(Math.sin(elapsed * 42) * 2);
    outlined(ctx, state.x - 10 + shake, state.y - 10, 20, 20, C.stallInterior);
    rect(ctx, state.x - 6 + shake, state.y - 5, 12, 3, C.roadLight);
  }
}

function drawDroppedLunch(ctx: CanvasRenderingContext2D, x: number, y: number, expiresAt: number, now: number) {
  if (expiresAt - now <= 3000 && Math.floor(now / 150) % 2 === 0) return;
  outlined(ctx, x - 5, y - 4, 10, 8, C.orange);
  rect(ctx, x - 3, y - 1, 6, 1, C.cream);
  rect(ctx, x - 1, y - 3, 2, 6, C.yellow);
}

function drawWorkerSilhouettes(ctx: CanvasRenderingContext2D, elapsed: number) {
  const span = Math.max(1, WORLD.width - 48);
  ctx.save();
  ctx.globalAlpha *= T.advanced.workerSilhouetteAlpha;
  for (let index = 0; index < 2; index += 1) {
    const distance = (elapsed * T.advanced.workerWalkSpeed + index * span) % (span * 2);
    const x = 24 + (distance <= span ? distance : span * 2 - distance);
    const y = index === 0 ? 103 : 244;
    const step = Math.floor(elapsed * 8 + index) % 2;
    rect(ctx, x - 3, y - 13, 6, 6, C.fence);
    rect(ctx, x - 5, y - 6, 10, 9, C.shadow);
    rect(ctx, x - 4 - step, y + 3, 3, 7, C.fence);
    rect(ctx, x + 1 + step, y + 3, 3, 7, C.fence);
  }
  ctx.restore();
}

export function drawConstruction(ctx: CanvasRenderingContext2D, actor: WorldActor, run: Run, elapsed: number, active: string, progress: string, message: string) {
  ctx.imageSmoothingEnabled = false;
  rect(ctx, 0, 0, WORLD.width, WORLD.height, C.road);
  rect(ctx, 0, 260, WORLD.width, WORLD.height - 260, C.dirt);
  for (let x = 8; x < WORLD.width; x += 34) rect(ctx, x, 252, 15, 2, C.yellow);
  for (let y = 18; y < 154; y += 20) rect(ctx, 284, y, 12, 2, C.cream);

  W.safetyZones.forEach((zone) => {
    rect(ctx, zone.x, zone.y, zone.w, zone.h, C.shadow);
    for (let x = zone.x + 4; x < zone.x + zone.w - 3; x += 10) rect(ctx, x, zone.y + zone.h - 5, 5, 2, C.green);
  });
  drawCrane(ctx);
  drawSignAndGate(ctx, run.constructionRewarded);
  drawContainer(ctx);
  drawSteel(ctx);
  W.barriers.forEach((barrier) => drawStripeBarrier(ctx, barrier.x, barrier.y, barrier.w, barrier.h));
  W.cones.forEach((cone) => drawCone(ctx, cone.x, cone.y));

  W.dropZones.forEach((_, index) => drawDropZone(ctx, pathState(elapsed, index), elapsed));
  const forklifts = forkliftsAt(elapsed);
  forklifts.forEach((forklift) => drawForklift(ctx, forklift));
  drawLunches(ctx, W.lunchTable.x, W.lunchTable.y, run.constructionDelivered ? 0 : Math.max(0, 3 - run.heldLunches));
  drawForeman(ctx, W.foreman.x, W.foreman.y);
  const now = Date.now();
  run.droppedLunches.forEach((lunch) => drawDroppedLunch(ctx, lunch.x, lunch.y, lunch.expiresAt, now));
  drawEmptyBowl(ctx, WORLD.width - 18, WORLD.height - 17);
  drawCatShadow(ctx, actor.x, actor.y, T.advanced.shadowConstruction);
  drawConstructionCat(ctx, actor, elapsed, run.heldLunches);
  drawWorkerSilhouettes(ctx, elapsed);

  const target = run.constructionComplete ? null : active === 'foreman' ? W.foreman : active === 'lunches' ? W.lunchTable : active === 'constructionGate' ? W.exitGate : active.startsWith('dropped-lunch-') ? run.droppedLunches.find((lunch) => lunch.id === Number(active.slice(14))) : null;
  if (target) {
    const label = active === 'foreman' ? Text.foreman : active === 'lunches' ? Text.lunches : active === 'constructionGate' ? Text.constructionGate : Text.looseLunch;
    const bounce = Math.round(Math.sin(elapsed * 6) * 2);
    ctx.font = '7px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labelWidth = Math.ceil(ctx.measureText(label).width) + 6;
    const labelY = target.y < 48 ? target.y + 35 : target.y - 35;
    rect(ctx, target.x - labelWidth / 2 - 1, labelY - 6, labelWidth + 2, 13, C.ink);
    rect(ctx, target.x - labelWidth / 2, labelY - 5, labelWidth, 11, C.cream);
    ctx.fillStyle = C.ink;
    ctx.fillText(label, target.x, labelY);
    rect(ctx, target.x - 5, target.y - 26 + bounce, 11, 11, C.ink);
    rect(ctx, target.x - 4, target.y - 25 + bounce, 9, 9, C.yellow);
    rect(ctx, target.x - 1, target.y - 23 + bounce, 3, 5, C.ink);
    rect(ctx, target.x - 1, target.y - 17 + bounce, 3, 2, C.ink);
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

export function constructionPoint(target: string, run: Run): Point {
  if (target === 'foreman') return W.foreman;
  if (target === 'lunches') return W.lunchTable;
  if (target === 'constructionGate') return W.exitGate;
  return run.droppedLunches.find((lunch) => lunch.id === Number(target.slice(14))) ?? W.lunchTable;
}

export function constructionEntityAt(x: number, y: number, run: Run): ConstructionTarget | null {
  if (run.constructionRewarded && Math.hypot(W.exitGate.x - x, W.exitGate.y - y) <= T.player.tapRadius + 8) return 'constructionGate';
  if (Math.hypot(W.foreman.x - x, W.foreman.y - y) <= T.player.tapRadius) return 'foreman';
  if (run.constructionDelivered) return null;
  const lunch = run.droppedLunches.find((item) => Math.hypot(item.x - x, item.y - y) <= T.player.tapRadius);
  if (lunch) return `dropped-lunch-${lunch.id}`;
  if (run.heldLunches < 3 && Math.hypot(W.lunchTable.x - x, W.lunchTable.y - y) <= T.player.tapRadius + 8) return 'lunches';
  return null;
}

function hitsRect(x: number, y: number, area: { x: number; y: number; w: number; h: number }, padding = 0) {
  return x > area.x - padding && x < area.x + area.w + padding && y > area.y - padding && y < area.y + area.h + padding;
}

export function canStandInConstruction(x: number, y: number, gateOpen = false) {
  if (x < T.advanced.worldEdgeInset || x > WORLD.width - T.advanced.worldEdgeInset || y < 10 || y > WORLD.height - 8) return false;
  if (!gateOpen && Math.abs(x - W.exitGate.x) < 20 && y < 43) return false;
  if (hitsRect(x, y, W.container, 8) || hitsRect(x, y, W.steelPile, 8)) return false;
  if (W.barriers.some((barrier) => hitsRect(x, y, barrier, 7))) return false;
  return !W.cones.some((cone) => Math.hypot(cone.x - x, cone.y - y) < 9);
}

export function findConstructionPath(start: Point, end: Point, gateOpen = false): Point[] {
  const step = 8;
  const cols = Math.ceil(WORLD.width / step);
  const rows = Math.ceil(WORLD.height / step);
  const toIndex = (x: number, y: number) => y * cols + x;
  const toPoint = (index: number): Point => ({ x: (index % cols) * step + step / 2, y: Math.floor(index / cols) * step + step / 2 });
  const closestOpen = (point: Point) => {
    const cx = Math.max(0, Math.min(cols - 1, Math.floor(point.x / step)));
    const cy = Math.max(0, Math.min(rows - 1, Math.floor(point.y / step)));
    for (let radius = 0; radius < Math.max(cols, rows); radius += 1) {
      for (let oy = -radius; oy <= radius; oy += 1) for (let ox = -radius; ox <= radius; ox += 1) {
        if (Math.abs(ox) !== radius && Math.abs(oy) !== radius) continue;
        const x = cx + ox;
        const y = cy + oy;
        if (x >= 0 && x < cols && y >= 0 && y < rows && canStandInConstruction(x * step + step / 2, y * step + step / 2, gateOpen)) return toIndex(x, y);
      }
    }
    return toIndex(cx, cy);
  };
  const from = closestOpen(start);
  const to = closestOpen(end);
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
      if (!previous.has(next) && canStandInConstruction(point.x, point.y, gateOpen)) {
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

export function constructionHitboxes(actor: WorldActor, run: Run, elapsed: number) {
  return [
    { x: actor.x - 7, y: actor.y - 8, w: 14, h: 16, color: C.pink },
    { x: W.foreman.x - 12, y: W.foreman.y - 16, w: 24, h: 22, color: C.orange },
    ...(run.heldLunches < 3 ? [{ x: W.lunchTable.x - 19, y: W.lunchTable.y - 8, w: 38, h: 16, color: C.yellow }] : []),
    ...run.droppedLunches.map((item) => ({ x: item.x - 5, y: item.y - 4, w: 10, h: 8, color: C.orange })),
    ...(run.constructionRewarded ? [{ x: W.exitGate.x - 18, y: 0, w: 36, h: 42, color: C.green }] : []),
    ...forkliftsAt(elapsed).map((forklift) => ({ x: forklift.x - 13, y: forklift.y - 9, w: 26, h: 18, color: C.red })),
    { x: W.container.x, y: W.container.y, w: W.container.w, h: W.container.h, color: C.blue },
    { x: W.steelPile.x, y: W.steelPile.y, w: W.steelPile.w, h: W.steelPile.h, color: C.shadow },
  ];
}
