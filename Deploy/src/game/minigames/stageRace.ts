import Text from '../../locales/ko.json';
import { sfx } from '../seaAudio';
import { dust, floatText, shake, sparkles, speedLines, squash, sweat } from '../seaJuice';
import { T } from '../adventureConfig';
import { SPRITES } from '../seaScentSprites';
import { SEA_H as H, SEA_W as W } from '../seaScentWorld';
import { actor, ell, pxText, R, rng, shadow } from './pixel';
import type { Dir, Stage, StageApi, StageHud, StageSfx } from './types';

// Internal constants: authored alley layout (three lanes, runner row, alley walls) and obstacle tuning.
const LANES = [54, 90, 126];
const PY = 250;
const WALL_L = 34;
const WALL_R = 146;
const COUNTDOWN = 3.2;
const JUMP_SECONDS = 0.6;
const LANE_SPEED = 170;

type Obstacle = { d: number; lane: number; type: 'box' | 'puddle' | 'can'; hm?: number; hr?: number; plan?: 'dodge' | 'jump' | 'fail' };
type Runner = { d: number; lane: number; x: number; jump: number; slow: number; sp: number };

function genObstacles(length: number) {
  const r = rng(Math.floor(Math.random() * 1e9));
  const list: Obstacle[] = [];
  const third = length / 3;
  let d = 330;
  while (d < length - 160) {
    const phase = d < third ? 0 : d < third * 2 ? 1 : 2;
    const lane = Math.floor(r() * 3);
    if (phase === 0) list.push({ d, lane, type: r() < 0.6 ? 'box' : 'puddle' });
    else if (phase === 1) {
      list.push({ d, lane, type: r() < 0.45 ? 'can' : r() < 0.6 ? 'box' : 'puddle' });
      if (r() < 0.35) list.push({ d, lane: (lane + 1 + Math.floor(r() * 2)) % 3, type: r() < 0.5 ? 'box' : 'puddle' });
    } else {
      for (let l = 0; l < 3; l += 1) if (l !== lane) list.push({ d, lane: l, type: r() < 0.5 ? 'can' : 'box' });
      if (r() < 0.3) list.push({ d, lane, type: 'puddle' });
    }
    d += phase === 0 ? 150 + r() * 80 : phase === 1 ? 130 + r() * 70 : 125 + r() * 55;
  }
  return list;
}

function drawObstacle(g: CanvasRenderingContext2D, o: Obstacle, x: number, y: number) {
  x = Math.round(x); y = Math.round(y);
  if (o.type === 'puddle') { ell(g, x, y, 11, 4, '#4f8fc0'); ell(g, x, y, 9, 3, '#7cc0e8'); R(g, x - 4, y - 1, 3, 1, '#d5f3ff'); }
  else if (o.type === 'box') { shadow(g, x, y + 4, 9); R(g, x - 9, y - 12, 18, 15, '#c9945a'); R(g, x - 9, y - 12, 18, 3, '#e0b07a'); R(g, x - 1, y - 12, 2, 15, '#a8743f'); R(g, x - 9, y + 2, 18, 1, '#8a5a30'); }
  else {
    shadow(g, x, y + 4, 8); R(g, x - 7, y - 20, 14, 22, '#7d8aa0'); R(g, x - 7, y - 14, 14, 1, '#5e6a80'); R(g, x - 7, y - 7, 14, 1, '#5e6a80');
    R(g, x - 5, y - 20, 2, 22, '#9aa6bb'); R(g, x - 8, y - 22, 16, 3, '#9aa6bb'); R(g, x - 2, y - 24, 4, 2, '#9aa6bb');
  }
}

function drawRunner(g: CanvasRenderingContext2D, runner: Runner, y: number, a: HTMLCanvasElement, b: HTMLCanvasElement, t: number) {
  const lift = runner.jump > 0 ? Math.sin((1 - runner.jump / JUMP_SECONDS) * Math.PI) * 14 : 0;
  shadow(g, runner.x, y + 6, 6 - Math.round(lift / 7));
  if (runner.slow > 0 && Math.sin(t * 24) > 0) g.globalAlpha = 0.55;
  g.drawImage(Math.sin(t * 16) > 0 ? a : b, Math.round(runner.x - 8), Math.round(y - 10 - lift)); g.globalAlpha = 1;
  if (runner.slow > 0) for (let k = 0; k < 3; k += 1) R(g, Math.round(runner.x - 1 + Math.cos(t * 8 + k * 2.1) * 7), Math.round(y - 14 - lift + Math.sin(t * 8 + k * 2.1) * 2), 2, 2, '#fff6a0');
}

export function createRaceStage(): Stage {
  let api: StageApi;
  let obstacles: Obstacle[] = [];
  let me: Runner; let rival: Runner;
  let time = 0; let countdown = 0; let told = 0; let length = T.seaStages.raceLength;

  const run = (runner: Runner, dt: number, isMe: boolean) => {
    const gap = rival.d - me.d;
    const base = isMe ? T.seaStages.raceSpeed : T.seaStages.raceRivalSpeed + 4 * Math.sin(time * 0.7) + (gap < -220 ? 10 : gap > 220 ? -6 : 0);
    runner.sp += (base * (runner.slow > 0 ? 0.45 : 1) - runner.sp) * Math.min(1, dt * 3);
    runner.d += runner.sp * dt; runner.jump = Math.max(0, runner.jump - dt); runner.slow = Math.max(0, runner.slow - dt);
    runner.x += Math.max(-LANE_SPEED * dt, Math.min(LANE_SPEED * dt, LANES[runner.lane] - runner.x));
    const key = isMe ? 'hm' : 'hr';
    for (const o of obstacles) {
      const rel = o.d - runner.d;
      if (rel > 8) break;
      if (o[key] || rel < -12) continue;
      if (Math.abs(runner.x - LANES[o.lane]) >= 13) continue;
      if (runner.jump > 0.05 && o.type !== 'can') { o[key] = 2; if (isMe) { sfx.pickup(); floatText(runner.x, PY - 24, Text.seaFloatNice, '#5effb1', 0.95); } continue; }
      o[key] = 1; runner.slow = o.type === 'puddle' ? 0.6 : o.type === 'can' ? 1.1 : 0.85; runner.sp *= 0.6;
      if (isMe) {
        api.fx.burst(runner.x, PY - 6, o.type === 'puddle' ? '#8fd3ff' : '#d9a86c', 10);
        if (o.type === 'puddle') sfx.splash(); else sfx.hit();
        shake(0.6); squash(1.35, 0.65); sweat(runner.x, PY - 12);
        floatText(runner.x, PY - 20, o.type === 'puddle' ? Text.seaFloatSplash : Text.seaFloatThud, '#ff7a59', 1.1);
      }
    }
  };
  // 깜냥 plans each obstacle once: dodge to a free lane, jump, or (rarely) stumble.
  const rivalAi = () => {
    const blockedAt = (lane: number, d: number) => obstacles.some((p) => p.lane === lane && Math.abs(p.d - d) < 34);
    for (const o of obstacles) {
      const rel = o.d - rival.d;
      if (rel < -12) continue;
      if (rel > 80) break;
      if (o.lane !== rival.lane || o.plan) continue;
      const free = [rival.lane - 1, rival.lane + 1].filter((l) => l >= 0 && l < 3 && !blockedAt(l, o.d));
      if (Math.random() < 0.14) o.plan = 'fail';
      else if (o.type === 'can') o.plan = free.length ? 'dodge' : 'fail';
      else o.plan = free.length && Math.random() < 0.5 ? 'dodge' : 'jump';
      if (o.plan === 'dodge') rival.lane = free[Math.floor(Math.random() * free.length)];
    }
    for (const o of obstacles) {
      const rel = o.d - rival.d;
      if (rel > 30) break;
      if (rel < 0) continue;
      if (o.plan === 'jump' && o.lane === rival.lane && rel < 24 && rival.jump <= 0) rival.jump = JUMP_SECONDS;
    }
  };
  const jump = () => { if (countdown <= 0 && me.jump <= 0) { me.jump = JUMP_SECONDS; sfx.jump(); squash(0.78, 1.3); dust(me.x, PY, 5); } };
  const sidestep = () => { sfx.whoosh(); squash(1.18, 0.85); dust(me.x, PY, 3); };

  const stage: Stage = {
    text: {
      title: Text.seaStageRaceTitle, tutorial: Text.seaStageRaceTutorial,
      ctrlKeys: Text.seaStageRaceCtrlKeys, ctrlTouch: Text.seaStageRaceCtrlTouch, chipKeys: Text.seaStageRaceChipKeys, chipTouch: Text.seaStageRaceChipTouch,
    },
    over: false,
    hold: {},
    start(nextApi) {
      api = nextApi; stage.over = false; length = T.seaStages.raceLength;
      obstacles = genObstacles(length);
      me = { d: 0, lane: 1, x: LANES[1], jump: 0, slow: 0, sp: 0 };
      rival = { d: 0, lane: 0, x: LANES[0], jump: 0, slow: 0, sp: 0 };
      time = 0; countdown = COUNTDOWN; told = 0;
    },
    update(dt) {
      if (countdown > 0) { countdown -= dt; return; }
      time += dt;
      rivalAi(); run(me, dt, true); run(rival, dt, false);
      if (me.sp > 85 && Math.random() < 0.35 * dt * 60) speedLines();
      if (told === 0 && me.d > length / 3) { told = 1; api.toast(Text.seaStageRaceCanTip); }
      if (told === 1 && me.d > length * 2 / 3) { told = 2; api.toast(Text.seaStageRaceWallTip); }
      const meDone = me.d >= length; const rivalDone = rival.d >= length;
      if (meDone && (!rivalDone || me.d >= rival.d)) api.finish(true, Text.seaStageRaceWin.replace('{time}', time.toFixed(1)));
      else if (rivalDone) api.finish(false, Text.seaStageRaceLose);
    },
    onSwipe(dir: Dir) {
      if (stage.over) return;
      if (dir === 'u') jump();
      else if (dir === 'l') { me.lane = Math.max(0, me.lane - 1); sidestep(); }
      else if (dir === 'r') { me.lane = Math.min(2, me.lane + 1); sidestep(); }
    },
    onTap() { jump(); },
    onSpace() { jump(); },
    hud(): StageHud {
      return {
        chapter: Text.seaStageRaceChapter, stat: Text.seaStageRaceStat.replace('{time}', time.toFixed(1)), quest: Text.seaStageRaceQuest,
        meters: [{ label: api.catName, frac: me.d / length, color: '#ff7a59' }, { label: Text.seaNpcStray, frac: rival.d / length, color: '#a7a9b8' }],
        tags: [],
      };
    },
    draw(g, t): StageSfx | null {
      const off = me.d; const rowAt = (d: number) => PY - (d - off);
      R(g, 0, 0, W, H, '#5b5470');
      R(g, 0, 0, WALL_L, H, '#8a4a3a'); R(g, WALL_R, 0, W - WALL_R, H, '#7a4a5a');
      const k0 = Math.floor((off - (H - PY)) / 8);
      // Mortar lines run out to the screen edges; everything else in the alley keeps its authored size.
      for (let k = k0; ; k += 1) {
        const y = Math.round(rowAt(k * 8)); if (y < -8) break;
        R(g, 0, y, WALL_L, 1, '#6e3a2e'); R(g, WALL_R, y, W - WALL_R, 1, '#5e3a4a');
      }
      actor(() => {
        for (let k = k0; ; k += 1) {
          const y = Math.round(rowAt(k * 8)); if (y < -8) break;
          if (k % 2 === 0) R(g, WALL_L, y, WALL_R - WALL_L, 1, '#4d4762');
          const o = (k & 1) * 8;
          for (let x = o; x < WALL_L; x += 16) { R(g, x, y - 7, 1, 7, '#6e3a2e'); R(g, WALL_R + x, y - 7, 1, 7, '#5e3a4a'); }
        }
        for (let k = Math.floor((off - (H - PY)) / 200); ; k += 1) {
          const y = Math.round(rowAt(k * 200 + 60)); if (y < -30) break;
          R(g, 6, y - 14, 20, 16, '#2a2450'); R(g, 8, y - 12, 16, 12, k % 3 ? '#ffd36b' : '#8fe3ff'); R(g, 15, y - 12, 2, 12, '#6e3a2e');
          if (k % 2) { R(g, 152, y - 10, 22, 14, '#3a3340'); R(g, 154, y - 8, 18, 10, '#ffb76b'); }
          else { R(g, WALL_L, y - 30, WALL_R - WALL_L, 1, '#cfc9ee'); R(g, 60, y - 30, 6, 8, '#ff8fb1'); R(g, 100, y - 30, 6, 7, '#8fd3ff'); }
        }
        R(g, WALL_L - 1, -400, 1, H + 800, '#2b2140'); R(g, WALL_R, -400, 1, H + 800, '#2b2140');
        const fy = Math.round(rowAt(length));
        if (fy > -12 && fy < H + 12) for (let x = WALL_L; x < WALL_R; x += 6) for (let r2 = 0; r2 < 2; r2 += 1) R(g, x, fy - 6 + r2 * 6, 6, 6, ((x / 6 + r2) & 1) ? '#ffffff' : '#2b2140');
        for (const o of obstacles) { const y = rowAt(o.d); if (y > H + 30) continue; if (y < -30) break; drawObstacle(g, o, LANES[o.lane], y); }
        const ry = rowAt(rival.d);
        if (ry > 60 && ry < H + 20) drawRunner(g, rival, ry, SPRITES.strayBack, SPRITES.strayBackWalk, t);
        else {
          // Off-screen rival: arrow pointing to 깜냥 with the gap in metres.
          const up = ry <= 60; const y = up ? 66 : H - 10;
          R(g, rival.x - 3, up ? y : y + 4, 7, 2, '#a7a9b8'); R(g, rival.x - 2, up ? y - 2 : y + 6, 5, 2, '#a7a9b8'); R(g, rival.x - 1, up ? y - 4 : y + 8, 3, 2, '#a7a9b8');
          pxText(g, `${Math.round(Math.abs(rival.d - me.d) / 10)}m`, rival.x + 6, up ? y - 4 : y + 2, '#ffffff', true);
        }
        drawRunner(g, me, PY, SPRITES.catBack, SPRITES.catBackWalk, t);
      });
      api.fx.draw(g);
      if (countdown > 0) return { text: countdown > 2.2 ? '3' : countdown > 1.2 ? '2' : countdown > 0.2 ? '1' : Text.seaStageGo, size: 'big', y: 134 };
      return null;
    },
  };
  return stage;
}
