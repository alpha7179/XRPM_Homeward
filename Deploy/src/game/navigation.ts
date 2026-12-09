import { T, WORLD } from './adventureConfig';
import { entityAt, findPath, Point, WorldActor } from './marketWorld';
import { findParkPath, parkEntityAt } from './parkWorld';
import { findRiverPath, riverEntityAt } from './riverWorld';
import { canStandInConstruction, constructionEntityAt, findConstructionPath } from './constructionWorld';
import { Run, Target } from './gameTypes';
import { targetPoint } from './runState';

export function targetAtPoint(run: Run, x: number, y: number): Target | null {
  if (run.chapter === 'construction') return constructionEntityAt(x, y, run);
  if (run.chapter === 'river') return riverEntityAt(x, y, run.shellsHeld, run.riverRewarded);
  if (run.chapter === 'park') return parkEntityAt(x, y, run.petals, run.parkRewarded);
  const droppedFish = run.droppedFish.find((fish) => Math.hypot(fish.x - x, fish.y - y) <= T.player.tapRadius);
  return droppedFish ? `dropped-fish-${droppedFish.id}` : entityAt(x, y) as Target | null;
}

export function targetIsUnlocked(run: Run, target: Target | null): target is Target {
  if (!target) return false;
  if (run.chapter === 'construction') return target === 'foreman' || run.constructionAccepted;
  if (run.chapter === 'river') return target === 'duck' || target === 'riverGate' || run.riverAccepted;
  if (run.chapter === 'park') return target === 'momo' || target === 'bridge' || run.parkAccepted;
  return target === 'bird' || run.accepted;
}

export function resolvePath(run: Run, actor: WorldActor, x: number, y: number, directTarget: Target | undefined, allowDetection: boolean, elapsed: number): { target: Target | null; path: Point[] } {
  const target = directTarget ?? (allowDetection ? targetAtPoint(run, x, y) ?? undefined : undefined) ?? null;
  if (!target) {
    const destination = { x: Math.max(T.advanced.worldEdgeInset + 1, Math.min(WORLD.width - T.advanced.worldEdgeInset - 1, x)), y };
    if (run.chapter === 'construction') return { target: null, path: findConstructionPath(actor, destination, run.constructionRewarded) };
    if (run.chapter === 'river') return { target: null, path: findRiverPath(actor, destination, elapsed) };
    if (run.chapter === 'park') return { target: null, path: findParkPath(actor, destination, run.parkRewarded) };
    return { target: null, path: findPath(actor, destination) };
  }
  const point = targetPoint(run, target);
  if (run.chapter === 'construction' || target === 'foreman' || target === 'lunches' || target === 'constructionGate' || target.startsWith('dropped-lunch-')) {
    return { target, path: findConstructionPath(actor, point, run.constructionRewarded) };
  }
  if (run.chapter === 'river' || target === 'duck' || target === 'shells' || target === 'riverGate') return { target, path: findRiverPath(actor, point, elapsed) };
  if (run.chapter === 'park' || target === 'momo' || target === 'bridge' || target.startsWith('petal-')) {
    return { target, path: findParkPath(actor, point, run.parkRewarded) };
  }
  if (target.startsWith('dropped-fish-')) return { target, path: findPath(actor, point) };
  const offset = target === 'fish' ? 21 : 23;
  return { target, path: findPath(actor, { x: point.x + (actor.x < point.x ? -offset : offset), y: point.y + (target === 'bird' ? 14 : target === 'otter' ? -14 : 0) }) };
}

export function canMoveInMarket(x: number, y: number) {
  return x > T.advanced.worldEdgeInset && x < WORLD.width - T.advanced.worldEdgeInset && y > 12 && y < WORLD.height - 9 && !WORLD.stalls.some((stall) => x > stall.x - 8 && x < stall.x + stall.w + 8 && y > stall.y - 8 && y < stall.y + stall.h + 8);
}
