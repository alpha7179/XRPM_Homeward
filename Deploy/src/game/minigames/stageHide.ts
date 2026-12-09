import Text from '../../locales/ko.json';
import { sfx } from '../seaAudio';
import { drawDog } from '../seaCatActor';
import { dust, floatText, shake, sparkles, speedLines, squash, sweat } from '../seaJuice';
import { T } from '../adventureConfig';
import { SPRITES } from '../seaScentSprites';
import { SEA_H as H, SEA_W as W } from '../seaScentWorld';
import { cloud } from './houses';
import { actor, circ, ell, R, shadow, sunflower, visibleEdges } from './pixel';
import type { Stage, StageApi, StageHud, StageSfx } from './types';

// Internal constants: side-view field (ground row, start, cover spots) and the dog's chase/search timings.
const GY = 246;
const START_X = 40;
const SKY = ['#8fd0f2', '#a4daf5', '#bae3f7', '#d0ecf8', '#e8f6f6'];
type CoverKind = 'box' | 'can' | 'car';
const COVER_W: Record<CoverKind, number> = { box: 26, can: 16, car: 48 };
const COVERS = ([[170, 'box'], [330, 'can'], [510, 'car'], [690, 'box'], [860, 'can'], [1040, 'car'], [1220, 'box'], [1380, 'can']] as const)
  .map(([x, k]) => ({ x, k: k as CoverKind, w: COVER_W[k] }));
type DogState = 'rest' | 'chase' | 'search' | 'look' | 'leave';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// box = haystack, can = sunflower bush, car = farm cart
function drawCover(g: CanvasRenderingContext2D, kind: CoverKind, x: number) {
  x = Math.round(x); const y = GY;
  if (kind === 'box') { ell(g, x, y - 9, 14, 10, '#e8c060'); R(g, x - 14, y - 9, 28, 9, '#e8c060'); for (let k = -10; k < 12; k += 5) R(g, x + k, y - 16 + Math.abs(k) / 3, 1, 14, '#c99a3a'); R(g, x - 14, y - 2, 28, 2, '#c99a3a'); }
  else if (kind === 'can') {
    circ(g, x, y - 9, 10, '#4f9f5a'); circ(g, x - 5, y - 13, 6, '#5fb35f'); circ(g, x + 5, y - 12, 6, '#5fb35f'); R(g, x - 10, y - 9, 20, 9, '#4f9f5a');
    [[-5, -24], [4, -26], [0, -19]].forEach(([dx, dy]) => { R(g, x + dx - 2, y + dy, 5, 5, '#ffcf3d'); R(g, x + dx - 1, y + dy + 1, 3, 3, '#7a4a2a'); });
  } else {
    R(g, x - 22, y - 20, 44, 12, '#a8743f'); R(g, x - 22, y - 20, 44, 2, '#c9945a'); for (let k = -18; k < 22; k += 8) R(g, x + k, y - 18, 1, 10, '#8a5a30'); R(g, x + 22, y - 16, 10, 2, '#8a5a30');
    R(g, x - 18, y - 26, 10, 6, '#e8c060'); R(g, x - 4, y - 27, 12, 7, '#e8c060');
    circ(g, x - 12, y - 6, 6, '#5a4030'); circ(g, x + 12, y - 6, 6, '#5a4030'); circ(g, x - 12, y - 6, 2, '#c9945a'); circ(g, x + 12, y - 6, 2, '#c9945a');
  }
}

export function sideSprite(g: CanvasRenderingContext2D, x: number, y: number, dir: number, walking: boolean, a: HTMLCanvasElement, b: HTMLCanvasElement, t: number, top = 12) {
  const frame = walking && Math.sin(t * 9) > 0;
  shadow(g, x, y, 6);
  g.save(); g.translate(Math.round(x), Math.round(y - (frame ? 1 : 0))); if (dir < 0) g.scale(-1, 1); g.drawImage(frame ? b : a, -8, -top); g.restore();
}

export function speechMark(g: CanvasRenderingContext2D, x: number, y: number, kind: '!' | '…' | '?', t: number) {
  x = Math.round(x); y = Math.round(y) + Math.round(Math.sin(t * 5));
  R(g, x - 5, y - 10, 11, 10, '#2b2140'); R(g, x - 4, y - 9, 9, 8, kind === '!' ? '#ffcf3d' : '#fff4dc'); R(g, x - 1, y, 3, 2, '#2b2140');
  if (kind === '!') { R(g, x, y - 8, 1, 4, '#2b2140'); R(g, x, y - 3, 1, 1, '#2b2140'); }
  else if (kind === '…') { R(g, x - 3, y - 5, 1, 1, '#2b2140'); R(g, x, y - 5, 1, 1, '#2b2140'); R(g, x + 3, y - 5, 1, 1, '#2b2140'); }
  else { R(g, x - 2, y - 8, 4, 1, '#2b2140'); R(g, x + 1, y - 7, 1, 2, '#2b2140'); R(g, x - 1, y - 5, 2, 1, '#2b2140'); R(g, x - 1, y - 3, 1, 1, '#2b2140'); }
}

export function zz(g: CanvasRenderingContext2D, x: number, y: number, alpha: number) {
  g.globalAlpha = alpha; R(g, x, y, 3, 1, '#cfc9ee'); R(g, x + 1, y + 1, 1, 1, '#cfc9ee'); R(g, x, y + 2, 3, 1, '#cfc9ee'); g.globalAlpha = 1;
}

// Rolling far hills and a sunflower field, drawn column by column across the whole visible width.
export function fieldBackdrop(g: CanvasRenderingContext2D, cam: number, hillsY: number, fieldY: number) {
  const { x0, x1 } = visibleEdges();
  SKY.forEach((color, i) => R(g, 0, i * 48, W, i === SKY.length - 1 ? H - i * 48 : 48, color));
  actor(() => {
    for (let x = Math.floor(x0); x < x1; x += 1) {
      const fx = x + cam * 0.2; const v = Math.round(30 + 10 * Math.sin(fx / 360 * Math.PI * 2 + 1) + 5 * Math.sin(fx / 360 * Math.PI * 10));
      R(g, x, hillsY + 60 - v, 1, v, '#9cc7dc');
    }
    for (let x = Math.floor(x0); x < x1; x += 1) {
      const fx = x + cam * 0.45; const v = Math.round(22 + 8 * Math.sin(fx / 360 * Math.PI * 4 + 2) + 4 * Math.sin(fx / 360 * Math.PI * 12));
      R(g, x, fieldY + 60 - v, 1, v, '#8cc95a');
      if (((Math.round(fx) * 7) % 23) === 0) R(g, x, fieldY + 60 - v + 4 + (Math.round(fx) % 9), 2, 2, '#ffcf3d');
    }
  });
}

export function createHideStage(): Stage {
  let api: StageApi;
  const cat = { x: START_X, dir: 1, moving: false, hidden: false };
  const dog = { x: -60, face: 1, st: 'rest' as DogState, tm: 1.5, path: [] as number[], pi: 0, sn: 0, bark: 0, sprint: 0, next: 4.5, last: START_X, alert: 0, moving: false };
  let checkpoint = START_X; let cam = 0; let freeze = 0; let caught = 0; let half = false; let flash = 0; let noCover = 0;
  const length = () => T.seaStages.hideLength;

  const coverAt = (x: number) => COVERS.find((c) => Math.abs(x - c.x) < c.w / 2 + 3);
  const sees = () => { if (cat.hidden) return false; const dx = cat.x - dog.x; return Math.abs(dx) < 20 || (Math.sign(dx) === dog.face && Math.abs(dx) < 125); };
  const spotted = () => {
    Object.assign(dog, { st: 'chase', bark: 0.6, last: cat.x, next: 2.5, sprint: 0 }); api.toast(Text.seaStageHideSpotted);
    sfx.bark(); shake(0.5); sweat(cat.x - cam, GY - 14); floatText(cat.x - cam, GY - 24, Text.seaFloatSpotted, '#ff7a59', 1.1);
  };
  const caughtBy = (message: string) => {
    caught += 1; freeze = 1.1; flash = 0.45;
    sfx.hit(); shake(0.8); squash(1.4, 0.6); sweat(cat.x - cam, GY - 12);
    api.fx.burst(cat.x - cam, GY - 8, '#fff6a0', 14);
    api.toast(Text.seaStageHideRetry.replace('{msg}', message));
  };
  const respawn = () => {
    Object.assign(cat, { x: checkpoint, dir: 1, hidden: false });
    Object.assign(dog, { x: checkpoint - 130, st: 'rest', tm: 1.8, sprint: 0, bark: 0, alert: 0, face: 1, next: 4 });
    cam = clamp(cat.x - 70, 0, length() - W);
  };
  const dogAi = (dt: number) => {
    const distance = Math.abs(cat.x - dog.x);
    dog.bark = Math.max(0, dog.bark - dt); dog.moving = false;
    const step = (tx: number, speed: number) => { const v = tx - dog.x; if (Math.abs(v) > 1) { dog.face = Math.sign(v); dog.x += Math.sign(v) * Math.min(Math.abs(v), speed * dt); dog.moving = true; } };
    if (dog.st === 'rest') {
      dog.tm -= dt; dog.alert = Math.max(0, dog.alert - 30 * dt);
      if (distance < 20 && !cat.hidden) { caughtBy(Text.seaStageHideCaughtNear); return; }
      if (dog.tm <= 0) { dog.st = 'chase'; dog.bark = 0.8; dog.next = 3.5 + Math.random() * 2; }
      return;
    }
    if (dog.st === 'chase') {
      if (!cat.hidden) dog.last = cat.x;
      if (cat.hidden) {
        if (distance < 18) { caughtBy(Text.seaStageHideCaughtHiding); return; }
        Object.assign(dog, { st: 'search', path: [dog.last - 22, dog.last + 26, dog.last].map((x) => clamp(x, 0, length())), pi: 0, sn: 0, sprint: 0 });
        return;
      }
      dog.next -= dt;
      if (dog.next <= 0 && dog.sprint === 0 && dog.bark <= 0) { dog.bark = 0.7; dog.sprint = -1; }
      if (dog.sprint === -1 && dog.bark <= 0) dog.sprint = half ? 2.4 : 2.2;
      if (dog.sprint > 0) { dog.sprint -= dt; if (dog.sprint <= 0) { dog.sprint = 0; dog.next = (half ? 3 : 3.5) + Math.random() * 1.5; } }
      const sprintSpeed = T.seaStages.hideDogSprint * (half ? 1.1 : 1);
      step(dog.last, dog.sprint > 0 ? sprintSpeed : (dog.bark > 0 ? 20 : T.seaStages.hideDogChase));
      dog.alert = Math.min(100, dog.alert + 60 * dt);
      if (distance < 9) caughtBy(Text.seaStageHideCaught);
      return;
    }
    if (dog.st === 'search') {
      const tx = dog.path[dog.pi];
      if (Math.abs(tx - dog.x) > 1) step(tx, 34);
      else { dog.sn += dt; dog.face = Math.floor(dog.sn / 0.55) % 2 ? -1 : 1; if (dog.sn > 1.1) { dog.pi += 1; dog.sn = 0; if (dog.pi >= dog.path.length) { dog.st = 'look'; dog.tm = 2.6; } } }
      if (cat.hidden) dog.alert = clamp(100 - distance * 2.2, 20, 92);
      else if (sees()) { if (distance < 12) { caughtBy(Text.seaStageHideCaughtSearch); return; } spotted(); }
      return;
    }
    if (dog.st === 'look') {
      dog.tm -= dt; dog.face = Math.floor(dog.tm / 0.8) % 2 ? -1 : 1; dog.alert = Math.max(35, dog.alert - 10 * dt);
      if (sees()) { spotted(); return; }
      if (dog.tm <= 0) { dog.st = 'leave'; dog.tm = 1.6; }
      return;
    }
    dog.tm -= dt; dog.face = -1; dog.x -= 28 * dt; dog.moving = true; dog.alert = Math.max(0, dog.alert - 30 * dt);
    if (distance < 20 && !cat.hidden) { spotted(); return; }
    if (dog.tm <= 0) { dog.st = 'rest'; dog.tm = 1.2; }
  };

  const stage: Stage = {
    text: {
      title: Text.seaStageHideTitle, tutorial: Text.seaStageHideTutorial,
      ctrlKeys: Text.seaStageHideCtrlKeys, ctrlTouch: Text.seaStageHideCtrlTouch, chipKeys: Text.seaStageHideChipKeys, chipTouch: Text.seaStageHideChipTouch,
    },
    pad: 'hide',
    over: false,
    hold: {},
    start(nextApi) {
      api = nextApi; stage.over = false; stage.hold = {};
      Object.assign(cat, { x: START_X, dir: 1, moving: false, hidden: false });
      Object.assign(dog, { x: -60, face: 1, st: 'rest', tm: 1.5, path: [], pi: 0, sn: 0, bark: 0, sprint: 0, next: 4.5, last: START_X, alert: 0, moving: false });
      checkpoint = START_X; cam = 0; freeze = 0; caught = 0; half = false; flash = 0; noCover = 0;
    },
    update(dt) {
      flash = Math.max(0, flash - dt); noCover = Math.max(0, noCover - dt);
      if (freeze > 0) { freeze -= dt; if (freeze <= 0) respawn(); return; }
      const cover = coverAt(cat.x);
      cat.hidden = !!stage.hold.hide && !!cover;
      if (stage.hold.hide && !cover && noCover <= 0) { api.toast(Text.seaStageHideNoCover); noCover = 2.5; }
      const move = cat.hidden ? 0 : (stage.hold.r ? 1 : 0) - (stage.hold.l ? 1 : 0);
      cat.moving = move !== 0; if (move) cat.dir = move;
      cat.x = clamp(cat.x + move * T.seaStages.hideCatSpeed * dt, 10, length());
      const safe = dog.st !== 'chase';
      for (const c of COVERS) if (cat.x > c.x + 20 && c.x > checkpoint && safe) {
        checkpoint = c.x; api.toast(Text.seaStageHideCheckpoint);
        sfx.chime(); sparkles(cat.x - cam, GY - 10, '#5effb1', 12); floatText(cat.x - cam, GY - 22, Text.seaFloatCheckpoint, '#5effb1', 1.05);
      }
      if (!half && cat.x > length() / 2) { half = true; api.toast(Text.seaStageHideFaster); }
      dogAi(dt);
      if (stage.over || freeze > 0) return;
      if (cat.x >= length() - 24) api.finish(true, Text.seaStageHideWin.replace('{n}', String(caught)));
      cam = clamp(cat.x - 70, 0, length() - W);
    },
    hud(): StageHud {
      const close = 1 - Math.min(1, Math.abs(cat.x - dog.x) / 160);
      const state = dog.st === 'rest' ? Text.seaStageHideRest
        : dog.st === 'chase' ? (dog.sprint !== 0 || dog.bark > 0 ? Text.seaStageHideSprint : Text.seaStageHideChase)
          : dog.st === 'search' ? Text.seaStageHideSearch : dog.st === 'look' ? Text.seaStageHideLook : Text.seaStageHideLeave;
      const tip = cat.hidden ? Text.seaStageHideTipHidden : dog.st === 'chase' && close > 0.5 ? Text.seaStageHideTipClose
        : dog.st === 'look' ? Text.seaStageHideTipLook : dog.st === 'leave' || dog.st === 'rest' ? Text.seaStageHideTipGo : Text.seaStageHideTipRun;
      return {
        chapter: Text.seaStageHideChapter, stat: Text.seaStageHideStat.replace('{n}', String(caught)), quest: `${state} · ${tip}`,
        meters: [
          { label: Text.seaStageHideDog, frac: close, color: close > 0.66 ? '#e3524f' : close > 0.33 ? '#ffcf3d' : '#8fd88a' },
          { label: Text.seaStageHideNest, frac: cat.x / length(), color: '#2bb3a8' },
        ],
        tags: [],
      };
    },
    draw(g, t): StageSfx | null {
      const view = Math.round(cam); const { x0, x1 } = visibleEdges();
      fieldBackdrop(g, view, 104, 150);
      actor(() => { cloud(g, 50 - view * 0.05, 70); cloud(g, 150 - view * 0.05, 96); });
      R(g, 0, 208, W, GY - 208, '#8cc95a');
      R(g, 0, GY, W, H - GY, '#d8b07a'); R(g, 0, GY, W, 2, '#c49a62');
      actor(() => {
        const from = Math.floor(x0 / 18) * 18;
        for (let x = from - (Math.round(view * 0.8) % 18); x < x1; x += 18) sunflower(g, x + 4, 220);
        for (let x = Math.floor(x0 / 24) * 24 - (view % 24); x < x1; x += 24) { R(g, x, GY + 16, 3, 1, '#c49a62'); R(g, x + 12, GY + 34, 2, 1, '#c49a62'); }
        const nest = length() - view;
        if (nest < x1 + 40) {
          ell(g, nest + 8, GY - 3, 14, 4, '#a8743f'); ell(g, nest + 8, GY - 4, 11, 3, '#c9945a');
          [0, 7, 14].forEach((o, k) => g.drawImage(SPRITES.duck, nest + o - 4, GY - 14 + (Math.sin(t * 6 + k) > 0 ? -1 : 0)));
          R(g, nest - 24, GY - 62, 3, 62, '#8a5a30'); R(g, nest - 40, GY - 66, 36, 12, '#2bb3a8'); R(g, nest - 36, GY - 61, 20, 3, '#ffffff');
          R(g, nest - 13, GY - 63, 2, 7, '#ffffff'); R(g, nest - 11, GY - 61, 2, 3, '#ffffff');
        }
        for (const c of COVERS) { const sx = c.x - view; if (sx > x0 - 40 && sx < x1 + 40) drawCover(g, c.k, sx); }
        if (!(freeze > 0 && Math.sin(t * 30) > 0)) {
          if (cat.hidden) { g.globalAlpha = 0.5; sideSprite(g, cat.x - view, GY + 3, cat.dir, false, SPRITES.catSide, SPRITES.catSideWalk, t); g.globalAlpha = 1; }
          else sideSprite(g, cat.x - view, GY, cat.dir, cat.moving, SPRITES.catSide, SPRITES.catSideWalk, t);
        }
        const dx = dog.x - view;
        if (dx > x0 - 20 && dx < x1 + 20) {
          drawDog(g, dx, GY, { dir: dog.face, moving: dog.moving || dog.st === 'chase', sprint: dog.sprint > 0, bark: dog.bark > 0, rest: dog.st === 'rest' }, t);
          if (dog.bark > 0 || dog.sprint > 0) speechMark(g, dx, GY - 21, '!', t);
          else if (dog.st === 'search') speechMark(g, dx, GY - 21, '…', t);
          else if (dog.st === 'look') speechMark(g, dx, GY - 21, '?', t);
          else if (dog.st === 'rest') for (let k = 0; k < 2; k += 1) { const ph = (t * 0.6 + k * 0.5) % 1; zz(g, Math.round(dx + 8 + ph * 6), Math.round(GY - 20 - ph * 12), 1 - ph); }
        } else if (dx <= x0 - 20 && Math.sin(t * (dog.sprint > 0 ? 20 : 8)) > 0) { R(g, x0 + 2, GY - 14, 2, 8, '#e3524f'); R(g, x0 + 4, GY - 12, 2, 4, '#e3524f'); }
      });
      api.fx.draw(g);
      if (flash > 0) { g.globalAlpha = flash; R(g, 0, 0, W, H, '#ff5a5a'); g.globalAlpha = 1; }
      return dog.bark > 0 ? { text: Text.seaStageHideBark, size: 'big', y: 173 } : null;
    },
  };
  return stage;
}
