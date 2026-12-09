import { useEffect, useRef, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from 'react';
import Text from '../locales/ko.json';
import { T } from './adventureConfig';
import { AREAS, canStand, drawExpandedBackdrop, expandedObstacles, nearExit, nearestWalkable, npcPoint, SEA_W, drawScene, worldBounds } from './seaScentWorld';
import type { DialogueView } from './seaScentDialogue';
import { SAVE_KEY, type Runtime, type SaveState, type Sequence } from './seaScentState';
import type { ViewportLayout } from './seaScentViewport';
import { setPixelEdges } from './minigames/pixel';
import { interludeAfter } from './minigames';
import { sfx, sfxForCaption } from './seaAudio';
import { drawEffects, drawLighting, dust, floatText, isBlinking, isSquashed, shake, shakeOffset, squash, sweat, updateEffects } from './seaJuice';
import type { ActiveStage } from './SeaScentGame';

const DebugPanel = (window as any).DebugPanel;

// Internal constants: HUD refresh and local-save checkpoint cadence.
const HUD_REFRESH_MS = 120;
const SAVE_CHECKPOINT_MS = 800;

function nearNpc(runtime: Runtime) {
  const point = npcPoint(runtime.area, runtime.area === 4 && runtime.quests[4] === 'done');
  return Math.hypot(runtime.x - point.x, runtime.y - point.y) <= T.seaPlayer.talkRadius;
}

type RuntimeLoopArgs = {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  runtimeRef: MutableRefObject<Runtime>;
  stateRef: MutableRefObject<SaveState>;
  keysRef: MutableRefObject<{ x: number; y: number }>;
  inputLockedRef: MutableRefObject<boolean>;
  dialogueRef: MutableRefObject<DialogueView | null>;
  dialogueTimeRef: MutableRefObject<number>;
  sequenceRef: MutableRefObject<Sequence | null>;
  layoutRef: MutableRefObject<ViewportLayout>;
  stageRef: MutableRefObject<ActiveStage | null>;
  setNearby: Dispatch<SetStateAction<boolean>>;
  setState: Dispatch<SetStateAction<SaveState>>;
  save: (next: SaveState) => void;
  toast: (message: string) => void;
  updateDialogue: (next: DialogueView | null) => void;
  updateSequence: (next: Sequence | null) => void;
  finishSleepCutscene: () => void;
  finishMealCutscene: (area: number) => void;
  arriveAtArea: (area: number) => void;
  enterNextArea: () => void;
  publishStage: () => void;
};

export function useSeaScentRuntime({
  canvasRef, runtimeRef, stateRef, keysRef, inputLockedRef, dialogueRef, dialogueTimeRef, sequenceRef, layoutRef, stageRef,
  setNearby, setState, save, toast, updateDialogue, updateSequence, finishSleepCutscene, finishMealCutscene, arriveAtArea, enterNextArea, publishStage,
}: RuntimeLoopArgs) {
  const lastHudRef = useRef(0);
  const lastSaveRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let frame = 0;
    let last = performance.now();
    const animate = (now: number) => {
      const rawDt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const dt = DebugPanel.frame(rawDt);
      const runtime = runtimeRef.current;

      // A chapter challenge owns the canvas: update while playing, keep animating behind its cards.
      const active = stageRef.current;
      if (active) {
        if (dt > 0) {
          updateEffects(dt, null);
          active.clock += dt;
          if (active.phase === 'play' && !active.card && !active.ask && !active.stage.over) active.stage.update(dt, active.clock);
          active.fx.step(dt);
        }
        const layout = layoutRef.current;
        const offX = Math.floor(layout.offX); const offY = Math.floor(layout.offY);
        ctx.clearRect(0, 0, layout.logicalW, layout.logicalH);
        setPixelEdges(offX, offY, layout.logicalW, layout.logicalH);
        const jolt = shakeOffset();
        ctx.save(); ctx.translate(offX + jolt.x, offY + jolt.y);
        const caption = active.stage.draw(ctx, active.clock);
        if (caption?.text !== active.sfx?.text && caption && active.phase === 'play') {
          const kind = sfxForCaption(caption.text);
          if (kind === 'hit') shake(0.55); else if (kind === 'bark') shake(0.35); else if (kind === 'go') shake(0.25);
        }
        active.sfx = caption;
        drawEffects(ctx);
        ctx.restore();
        if (runtime.toast && now > runtime.toastUntil) runtime.toast = '';
        if (now - lastHudRef.current > HUD_REFRESH_MS) { lastHudRef.current = now; publishStage(); }
        frame = requestAnimationFrame(animate);
        return;
      }

      if (dt > 0) {
        const current = dialogueRef.current;
        if (current?.phase === 'typing') {
          dialogueTimeRef.current += dt * 1000;
          const interval = T.advanced.seaDialogueCharMs;
          const added = Math.floor(dialogueTimeRef.current / interval);
          if (added > 0) {
            dialogueTimeRef.current -= added * interval;
            const length = Array.from(current.line).length;
            const typed = Math.min(length, current.typed + added);
            if (Math.floor(typed / 2) !== Math.floor(current.typed / 2)) sfx.talk();
            const next = { ...current, typed };
            if (typed >= length) {
              const hasChoices = !next.afterChoice && next.lineIndex >= next.lines.length - 1 && next.choices.length > 0;
              next.phase = hasChoices ? 'choices' : 'waiting';
              dialogueTimeRef.current = 0;
            }
            updateDialogue(next);
          }
        } else dialogueTimeRef.current = 0;

        const sequence = sequenceRef.current;
        if (sequence?.kind === 'intro') {
          const elapsed = sequence.elapsed + dt * 1000;
          if (elapsed >= T.advanced.seaIntroMs) updateSequence({ kind: 'houseCard' });
          else updateSequence({ ...sequence, elapsed });
        } else if (sequence?.kind === 'reunion') {
          const elapsed = sequence.elapsed + dt * 1000;
          if (elapsed >= T.advanced.seaReunionMs) {
            updateSequence(null);
            inputLockedRef.current = false;
            setNearby(nearNpc(runtime));
          } else updateSequence({ ...sequence, elapsed });
        } else if (sequence?.kind === 'opening') {
          const elapsed = sequence.elapsed + dt * 1000;
          if (elapsed >= T.seaStages.openingMs) updateSequence({ kind: 'intro', elapsed: 0 });
          else updateSequence({ ...sequence, elapsed });
        } else if (sequence?.kind === 'meal') {
          const elapsed = sequence.elapsed + dt * 1000;
          if (elapsed >= T.seaStages.mealMs) finishMealCutscene(sequence.area);
          else updateSequence({ ...sequence, elapsed });
        } else if (sequence?.kind === 'sleep') {
          const elapsed = sequence.elapsed + dt * 1000;
          if (elapsed >= T.advanced.seaSleepMs) finishSleepCutscene();
          else updateSequence({ ...sequence, elapsed });
        } else if (sequence?.kind === 'travel') {
          const elapsed = sequence.elapsed + dt * 1000;
          if (sequence.phase === 'fadeIn' && elapsed >= T.advanced.seaTravelFadeMs) updateSequence({ ...sequence, phase: 'ride', elapsed: 0 });
          else if (sequence.phase === 'ride' && elapsed >= T.advanced.seaTravelRideMs) updateSequence({ ...sequence, phase: 'choose', elapsed: 0 });
          else if (sequence.phase === 'branch' && elapsed >= T.advanced.seaTravelBranchMs) updateSequence({ ...sequence, phase: 'fadeOut', elapsed: 0 });
          else if (sequence.phase === 'fadeOut' && elapsed >= T.advanced.seaTravelFadeMs) arriveAtArea(sequence.to);
          else updateSequence({ ...sequence, elapsed });
        }
      }

      if (dt > 0 && !runtime.finished && !inputLockedRef.current) {
        runtime.elapsed += dt;
        const layout = layoutRef.current;
        const bounds = worldBounds(layout);
        const hitHalfW = T.seaPlayer.hitboxW / 2; const hitHalfH = T.seaPlayer.hitboxH / 2;
        runtime.x = Math.min(bounds.maxX - hitHalfW - 2, Math.max(bounds.minX + hitHalfW + 2, runtime.x));
        runtime.y = Math.min(bounds.maxY - hitHalfH - 2, Math.max(bounds.minY + hitHalfH + 2, runtime.y));
        const blockedBySuah = runtime.area === 4 && runtime.quests[4] === 'done' && !runtime.ownerMet;
        if (!canStand(runtime.area, runtime.x, runtime.y, runtime.quests[runtime.area], blockedBySuah, layout)) {
          const safe = nearestWalkable(runtime.area, { x: runtime.x, y: runtime.y }, runtime.quests[runtime.area], blockedBySuah, layout);
          runtime.x = safe.x; runtime.y = safe.y; runtime.path = [];
        }
        if (runtime.area === 0) runtime.cars.forEach((car, index) => {
          car.speed = index === 0 ? T.advanced.seaCarSpeedOne : T.advanced.seaCarSpeedTwo;
          car.x += car.speed * dt;
          if (car.speed > 0 && car.x > bounds.maxX + 40) car.x = bounds.minX - 40;
          if (car.speed < 0 && car.x < bounds.minX - 40) car.x = bounds.maxX + 40;
        });

        let dx = keysRef.current.x; let dy = keysRef.current.y;
        if (dx || dy) runtime.path = [];
        if (!dx && !dy && runtime.path.length) {
          const target = runtime.path[0];
          dx = target.x - runtime.x; dy = target.y - runtime.y;
          const distance = Math.hypot(dx, dy);
          if (distance < 1.5) { runtime.path.shift(); dx = 0; dy = 0; }
          else { dx /= distance; dy /= distance; }
        }
        const length = Math.hypot(dx, dy);
        runtime.moving = length > 0;
        if (length) {
          dx /= length; dy /= length;
          const step = T.seaPlayer.speed * dt;
          const canWalk = (x: number, y: number) => canStand(runtime.area, x, y, runtime.quests[runtime.area], blockedBySuah, layout);
          if (canWalk(runtime.x + dx * step, runtime.y)) runtime.x += dx * step;
          if (canWalk(runtime.x, runtime.y + dy * step)) runtime.y += dy * step;
          // Turning puffs a little dust and squashes the cat; every step makes a footstep on this place's ground.
          const side = Math.abs(dx) > Math.abs(dy) * 0.85;
          const facing = Math.abs(dx) > 0.15 ? (dx < 0 ? -1 : 1) : runtime.facing;
          if (side !== runtime.side || facing !== runtime.facing) { dust(runtime.x, runtime.y, 4); squash(1.12, 0.9); }
          runtime.side = side; runtime.facing = facing;
          const before = runtime.walk;
          runtime.walk += dt * 9;
          if (Math.floor(runtime.walk * 1.8) !== Math.floor(before * 1.8)) { dust(runtime.x, runtime.y + 1, 2); sfx.step(); }
        }

        if (runtime.area === 0) {
          const box = { x: runtime.x - T.seaPlayer.hitboxW / 2, y: runtime.y - T.seaPlayer.hitboxH / 2, w: T.seaPlayer.hitboxW, h: T.seaPlayer.hitboxH };
          const collided = runtime.cars.some((car) => box.x < car.x + car.w && box.x + box.w > car.x && box.y < car.y + car.h && box.y + box.h > car.y);
          if (collided) {
            sfx.horn(); sfx.hit(); shake(0.65); squash(1.35, 0.65); sweat(runtime.x, runtime.y); floatText(runtime.x, runtime.y - 12, Text.seaFloatCarBump, '#ff7a59', 1.1);
            runtime.x = T.advanced.seaCrashX; runtime.y = T.advanced.seaCrashY; runtime.path = []; runtime.moving = false;
            toast(Text.seaCarWarning);
          }
        }

        if (runtime.quests[runtime.area] === 'active') {
          const area = AREAS[runtime.area];
          const found = area.items.findIndex((point, index) => !runtime.taken[runtime.area].includes(index) && Math.hypot(point.x - runtime.x, point.y + 2 - runtime.y) < T.seaPlayer.pickupRadius);
          if (found >= 0) {
            const taken = runtime.taken.map((items, index) => index === runtime.area ? [...items, found] : items);
            const next = { ...stateRef.current, taken };
            if (taken[runtime.area].length >= 3) {
              const quests = [...runtime.quests]; quests[runtime.area] = 'ready'; next.quests = quests;
              toast(Text.seaAllCollected);
            } else toast(Text.seaItemCount.replace('{n}', String(taken[runtime.area].length)));
            save(next);
          }
        }

        if (runtime.quests[runtime.area] === 'done' && nearExit(runtime.area, runtime.x, runtime.y)) enterNextArea();
        if (runtime.toast && now > runtime.toastUntil) runtime.toast = '';
        if (now - lastHudRef.current > HUD_REFRESH_MS) {
          lastHudRef.current = now;
          const checkpoint = { ...stateRef.current, x: runtime.x, y: runtime.y };
          stateRef.current = checkpoint;
          setNearby(nearNpc(runtime)); setState(checkpoint);
          if (now - lastSaveRef.current > SAVE_CHECKPOINT_MS) {
            lastSaveRef.current = now;
            try { localStorage.setItem(SAVE_KEY, JSON.stringify(checkpoint)); } catch { /* Keep the current run playable without storage. */ }
          }
        }
      }

      const layout = layoutRef.current;
      ctx.clearRect(0, 0, layout.logicalW, layout.logicalH);
      // On the way between chapters the puzzle interlude's place (sewer, riverside) replaces the chapter scene.
      const between = sequenceRef.current?.kind === 'interlude' ? interludeAfter(sequenceRef.current.from) : null;
      if (dt > 0) updateEffects(dt, between ? null : runtime.area);
      if (between) {
        runtime.elapsed += dt;
        const offX = Math.floor(layout.offX); const offY = Math.floor(layout.offY);
        setPixelEdges(offX, offY, layout.logicalW, layout.logicalH);
        ctx.save(); ctx.translate(offX, offY); between.background(ctx, runtime.elapsed); ctx.restore();
        frame = requestAnimationFrame(animate);
        return;
      }
      const jolt = shakeOffset();
      ctx.save(); ctx.translate(jolt.x, jolt.y);
      drawExpandedBackdrop(ctx, runtime.area, layout, runtime.elapsed);
      ctx.restore();
      const quest = runtime.quests[runtime.area];
      setPixelEdges(layout.offX, layout.offY, layout.logicalW, layout.logicalH);
      ctx.save(); ctx.translate(layout.offX + jolt.x, layout.offY + jolt.y);
      drawScene(ctx, runtime.area, {
        x: runtime.x, y: runtime.y, facing: runtime.facing, moving: runtime.moving, taken: runtime.taken[runtime.area], quest, cars: runtime.cars,
        showSuah: runtime.area === 4 && quest === 'done', elapsed: runtime.elapsed, catName: runtime.catName,
        walk: runtime.walk, side: runtime.side, squashed: isSquashed(), blinking: isBlinking(),
      });
      drawLighting(ctx, runtime.area, runtime.elapsed);
      drawEffects(ctx);
      ctx.restore();
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [arriveAtArea, publishStage, finishMealCutscene, stageRef, canvasRef, dialogueRef, dialogueTimeRef, enterNextArea, finishSleepCutscene, inputLockedRef, keysRef, layoutRef, runtimeRef, save, sequenceRef, setNearby, setState, stateRef, toast, updateDialogue, updateSequence]);

  useEffect(() => {
    DebugPanel.box('보리 충돌 영역', () => {
      const runtime = runtimeRef.current; const area = AREAS[runtime.area]; const layout = layoutRef.current;
      const boxes = [
        { x: runtime.x - T.seaPlayer.hitboxW / 2, y: runtime.y - T.seaPlayer.hitboxH / 2, w: T.seaPlayer.hitboxW, h: T.seaPlayer.hitboxH },
        ...area.obstacles.map(([x, y, w, h]) => ({ x, y, w, h })),
        ...expandedObstacles(runtime.area, layout).map(([x, y, w, h]) => ({ x, y, w, h })),
        { x: area.npcAt.x - T.advanced.seaNpcBlockW / 2, y: area.npcAt.y - T.advanced.seaNpcBlockH / 2, w: T.advanced.seaNpcBlockW, h: T.advanced.seaNpcBlockH },
      ];
      if (runtime.area === 4 && runtime.quests[4] === 'done' && !runtime.ownerMet) boxes.push({ x: 46 - T.advanced.seaNpcBlockW / 2, y: 78 - T.advanced.seaNpcBlockH / 2, w: T.advanced.seaNpcBlockW, h: T.advanced.seaNpcBlockH });
      if (runtime.quests[runtime.area] === 'active') boxes.push(...area.items.filter((_, index) => !runtime.taken[runtime.area].includes(index)).map((point) => ({ x: point.x - 4, y: point.y - 4, w: 8, h: 8 })));
      if (runtime.quests[runtime.area] === 'done') boxes.push({ x: area.exit[0], y: area.exit[1], w: area.exit[2], h: area.exit[3] });
      if (runtime.area === 0) boxes.push(...runtime.cars.map((car) => ({ x: car.x, y: car.y, w: car.w, h: car.h })));
      return boxes.map((box) => ({ ...box, x: box.x + layout.offX, y: box.y + layout.offY }));
    });
    DebugPanel.stat('장면', () => runtimeRef.current.area + 1);
    DebugPanel.stat('수집 개수', () => runtimeRef.current.taken[runtimeRef.current.area].length);
  }, []);
}
