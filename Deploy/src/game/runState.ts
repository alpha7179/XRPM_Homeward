import { BASE_WORLD_WIDTH, T, WORLD } from './adventureConfig';
import { constructionPoint } from './constructionWorld';
import { Point, pointFor, WorldActor } from './marketWorld';
import { parkPoint } from './parkWorld';
import { riverPoint } from './riverWorld';
import { FishDrop, Run, Target } from './gameTypes';

export const STORAGE_KEY = 'little-cats-journey-demo-v1';

export const freshRun = (): Run => ({
  x: Math.round(151 * WORLD.width / BASE_WORLD_WIDTH), y: 358, worldWidth: WORLD.width, accepted: false, delivered: 0, fish: false, heldFish: 0, fishBundleStarted: false, droppedFish: [], unlocked: false, gateEntered: false,
  chapter: 'market', petals: [], memoryPieces: 0, roadStamps: 0, memoriesSeen: [], catName: '', homeStage: 0, homeComplete: false, parkAccepted: false, parkRewarded: false, demoComplete: false,
  riverAccepted: false, shellsHeld: 0, shellsCollected: false, riverRewarded: false, riverComplete: false,
  constructionAccepted: false, heldLunches: 0, lunchBundleStarted: false, droppedLunches: [], constructionDelivered: false, constructionRewarded: false, constructionComplete: false,
});

export const actorFromRun = (run: Run): WorldActor => ({ ...run, fish: run.heldFish > 0, fishCount: run.heldFish, facing: 1, walking: false, invincible: 0 });

export function readSave(): Run | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (!value) return null;
    const parsed = JSON.parse(value) as Partial<Run>;
    const petals = Array.isArray(parsed.petals) ? [...new Set(parsed.petals.map(Number).filter((id) => id >= 0 && id < 3))] : [];
    const liveDrops = (drops: unknown) => Array.isArray(drops) ? drops.filter((item): item is FishDrop => Number.isFinite(item?.id) && Number.isFinite(item?.x) && Number.isFinite(item?.y) && Number.isFinite(item?.expiresAt) && item.expiresAt > Date.now()) : [];
    const chapter = parsed.chapter === 'home' ? 'home' : parsed.chapter === 'construction' ? 'construction' : parsed.chapter === 'river' ? 'river' : parsed.chapter === 'park' ? 'park' : 'market';
    const savedWidth = Number(parsed.worldWidth) > 0 ? Number(parsed.worldWidth) : BASE_WORLD_WIDTH;
    const coordinateScale = BASE_WORLD_WIDTH / savedWidth;
    const heldFish = Math.max(0, Math.min(3, Number(parsed.heldFish ?? (parsed.fish ? 3 : 0)) || 0));
    const wasCompletedOldRiver = chapter === 'river' && parsed.riverComplete && !parsed.constructionComplete;
    const inferredStamps = parsed.homeComplete || parsed.constructionRewarded || parsed.constructionComplete ? 4 : parsed.riverRewarded || parsed.riverComplete ? 3 : parsed.parkRewarded || parsed.demoComplete ? 2 : parsed.unlocked ? 1 : 0;
    return {
      ...freshRun(), ...parsed, chapter, worldWidth: BASE_WORLD_WIDTH,
      x: Math.round((Number(parsed.x) || BASE_WORLD_WIDTH / 2) * coordinateScale),
      droppedFish: liveDrops(parsed.droppedFish).map((item) => ({ ...item, x: item.x * coordinateScale })),
      droppedLunches: liveDrops(parsed.droppedLunches).map((item) => ({ ...item, x: item.x * coordinateScale })),
      heldFish, fish: heldFish > 0,
      roadStamps: Math.max(0, Math.min(4, Number(parsed.roadStamps ?? inferredStamps) || 0)),
      memoriesSeen: Array.isArray(parsed.memoriesSeen) ? [...new Set(parsed.memoriesSeen.map(Number).filter((id) => id >= 1 && id <= 5))] : [],
      catName: typeof parsed.catName === 'string' ? parsed.catName.slice(0, T.advanced.homeNameMaxLength) : '',
      homeStage: Math.max(0, Math.min(14, Number(parsed.homeStage) || 0)),
      homeComplete: Boolean(parsed.homeComplete),
      riverRewarded: parsed.riverRewarded || Boolean(wasCompletedOldRiver), riverComplete: wasCompletedOldRiver ? false : Boolean(parsed.riverComplete),
      heldLunches: Math.max(0, Math.min(3, Number(parsed.heldLunches) || 0)),
      shellsHeld: Math.max(0, Math.min(3, Number(parsed.shellsHeld) || 0)),
      petals, memoryPieces: Math.max(0, Math.min(5, Number(parsed.memoryPieces) || 0)),
      delivered: Math.max(0, Math.min(3, Number(parsed.delivered) || 0)),
    };
  } catch {
    return null;
  }
}

export function actionTarget(run: Run): Target {
  if (run.chapter === 'home') return 'home';
  if (run.chapter === 'construction') {
    if (!run.constructionAccepted) return 'foreman';
    if (run.constructionRewarded) return 'constructionGate';
    if (run.droppedLunches.length) return `dropped-lunch-${run.droppedLunches[0].id}`;
    if (run.heldLunches >= 3) return 'foreman';
    return 'lunches';
  }
  if (run.chapter === 'river') {
    if (run.riverRewarded) return 'riverGate';
    if (!run.riverAccepted) return 'duck';
    if (run.shellsHeld >= 3) return 'duck';
    return 'shells';
  }
  if (run.chapter === 'park') {
    if (run.parkRewarded) return 'bridge';
    if (!run.parkAccepted) return 'momo';
    if (run.petals.length >= 3) return 'momo';
    const nextPetal = WORLD.park.flowers.findIndex((_, index) => !run.petals.includes(index));
    return `petal-${Math.max(0, nextPetal)}`;
  }
  if (!run.accepted) return 'bird';
  if (run.delivered >= 3 && run.unlocked) return 'gate';
  if (run.droppedFish.length) return `dropped-fish-${run.droppedFish[0].id}`;
  if (run.heldFish >= 3) return 'otter';
  return 'fish';
}

export function targetPoint(run: Run, target: Target): Point {
  if (target.startsWith('dropped-fish-')) return run.droppedFish.find((item) => item.id === Number(target.slice(13))) ?? WORLD.market.fish;
  if (target.startsWith('dropped-lunch-')) return run.droppedLunches.find((item) => item.id === Number(target.slice(14))) ?? WORLD.construction.lunchTable;
  if (target === 'momo' || target === 'bridge' || target.startsWith('petal-')) return parkPoint(target);
  if (target === 'duck' || target === 'shells' || target === 'riverGate') return riverPoint(target);
  if (target === 'foreman' || target === 'lunches' || target === 'constructionGate') return constructionPoint(target, run);
  return pointFor(target);
}

export function nearTarget(run: Run, actor: WorldActor, target: Target) {
  const point = targetPoint(run, target);
  return Math.hypot(point.x - actor.x, point.y - actor.y) <= T.player.interactRadius;
}
