import Text from '../../locales/ko.json';
import { sfx } from '../seaAudio';
import { dust, floatText, shake, sparkles, speedLines, squash, sweat } from '../seaJuice';
import { T } from '../adventureConfig';
import { SPRITES } from '../seaScentSprites';
import { SEA_H as H, SEA_W as W } from '../seaScentWorld';
import { actor, ell, R, shadow, sparkle, tiled } from './pixel';
import type { Stage, StageApi, StageHud, StageSfx, WorldPoint } from './types';

// Internal constants: platform play area, pickup reach, spawn mix per phase and the late/mid phase thresholds.
const MIN_X = 10; const MAX_X = 170; const MIN_Y = 84; const MAX_Y = 306;
const COUNTDOWN = 3.2;
const REACH = 10;
const LATE_SECONDS = 25;
const MID_SECONDS = 50;
const FISH = [
  { key: 'fish1', pts: 1 }, { key: 'fish3', pts: 3 }, { key: 'fish5', pts: 5 }, { key: 'fish10', pts: 10 },
] as const;
const WEIGHTS = { late: [0.25, 0.35, 0.27, 0.13], mid: [0.45, 0.33, 0.17, 0.05], early: [0.62, 0.3, 0.08, 0] };

type Fish = { x: number; y: number; pts: number; key: (typeof FISH)[number]['key']; life: number };
type Mover = { x: number; y: number; moving: boolean };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function createFishStage(): Stage {
  let api: StageApi;
  let me: Mover & { tx: number; ty: number };
  let rival: Mover & { target: Fish | null; think: number };
  let fish: Fish[] = [];
  let stride = 0;
  let time = 0; let spawn = 0; let mine = 0; let theirs = 0; let countdown = 0; let lateTold = false;

  const moveTo = (o: Mover, tx: number, ty: number, speed: number, dt: number) => {
    const dx = tx - o.x; const dy = ty - o.y; const d = Math.hypot(dx, dy);
    if (d > 1) { const s = Math.min(d, speed * dt); o.x += dx / d * s; o.y += dy / d * s; o.moving = true; } else o.moving = false;
    // 보리's footsteps: a step sound and a puff of dust on every stride.
    if (o === me && o.moving) { const before = stride; stride += dt * 9; if (Math.floor(stride / Math.PI) !== Math.floor(before / Math.PI)) { sfx.step(); dust(o.x, o.y + 1, 2); } }
  };
  // 깜냥 heads for the best value fish it can still reach in time.
  const pick = (speed: number) => {
    let best: Fish | null = null; let bestValue = 0;
    for (const f of fish) {
      const d = Math.hypot(f.x - rival.x, f.y - rival.y);
      if (d / speed > f.life - 0.1) continue;
      const value = f.pts / (d + 30);
      if (value > bestValue) { bestValue = value; best = f; }
    }
    return best;
  };
  const spawnFish = (late: boolean, mid: boolean) => {
    const weights = late ? WEIGHTS.late : mid ? WEIGHTS.mid : WEIGHTS.early;
    const roll = Math.random();
    let i = 0; let acc = 0;
    for (; i < 3; i += 1) { acc += weights[i]; if (roll < acc) break; }
    const kind = FISH[i];
    const life = (late ? 2.6 : mid ? 3.8 : 5) * (kind.pts >= 10 ? 0.75 : 1);
    fish.push({ x: 16 + Math.random() * 148, y: 86 + Math.random() * 204, pts: kind.pts, key: kind.key, life });
  };
  const take = (f: Fish, byMe: boolean) => {
    fish.splice(fish.indexOf(f), 1);
    if (byMe) {
      mine += f.pts; api.fx.burst(f.x, f.y, '#fff6a0', 8); squash(1.24, 0.8);
      if (f.pts >= 10) { sfx.chime(); shake(0.3); floatText(f.x, f.y - 12, Text.seaFloatGoldFish, '#ffcf3d', 1.2); }
      else { sfx.pickup(); floatText(f.x, f.y - 10, Text.seaFloatPoints.replace('{n}', String(f.pts)), '#5effb1', 1); }
    }
    else { theirs += f.pts; api.fx.pop(f.x, f.y - 8, `+${f.pts}`, '#cfd2dc'); }
  };
  const setTarget = (p: WorldPoint) => {
    let best: Fish | null = null; let bestDistance = 18;
    for (const f of fish) { const d = Math.hypot(f.x - p.x, f.y - p.y); if (d < bestDistance) { bestDistance = d; best = f; } }
    const q = best ?? p;
    me.tx = clamp(q.x, MIN_X, MAX_X); me.ty = clamp(q.y + 4, MIN_Y, MAX_Y);
  };

  const stage: Stage = {
    text: {
      title: Text.seaStageFishTitle, tutorial: Text.seaStageFishTutorial.replace('{seconds}', String(T.seaStages.fishSeconds)),
      ctrlKeys: Text.seaStageFishCtrlKeys, ctrlTouch: Text.seaStageFishCtrlTouch, chipKeys: Text.seaStageFishChipKeys, chipTouch: Text.seaStageFishChipTouch,
    },
    over: false,
    hold: {},
    start(nextApi) {
      api = nextApi; stage.over = false; stage.hold = {};
      me = { x: 60, y: 240, tx: 60, ty: 240, moving: false };
      rival = { x: 120, y: 240, target: null, think: 0, moving: false };
      fish = []; time = T.seaStages.fishSeconds; spawn = 0; mine = 0; theirs = 0; countdown = COUNTDOWN; lateTold = false;
    },
    update(dt) {
      if (countdown > 0) { countdown -= dt; return; }
      time -= dt;
      const late = time < LATE_SECONDS; const mid = time < MID_SECONDS;
      spawn -= dt; if (spawn <= 0) { spawnFish(late, mid); spawn = late ? 0.42 : mid ? 0.62 : 0.8; }
      for (const f of fish) f.life -= dt;
      fish = fish.filter((f) => f.life > 0);
      const h = stage.hold; const hx = (h.r ? 1 : 0) - (h.l ? 1 : 0); const hy = (h.d ? 1 : 0) - (h.u ? 1 : 0);
      if (hx || hy) { me.tx = clamp(me.x + hx * 30, MIN_X, MAX_X); me.ty = clamp(me.y + hy * 30, MIN_Y, MAX_Y); }
      moveTo(me, me.tx, me.ty, T.seaStages.fishSpeed, dt);
      const rivalSpeed = T.seaStages.fishRivalSpeed * (late ? 1.27 : mid ? 1.14 : 1);
      rival.think -= dt;
      if (rival.think <= 0 || (rival.target && !fish.includes(rival.target))) { rival.target = pick(rivalSpeed); rival.think = 0.8; }
      if (rival.target) moveTo(rival, rival.target.x, rival.target.y + 4, rivalSpeed, dt); else moveTo(rival, 90, 200, rivalSpeed * 0.5, dt);
      for (const f of [...fish]) {
        if (Math.hypot(f.x - me.x, f.y - (me.y - 4)) < REACH) take(f, true);
        else if (Math.hypot(f.x - rival.x, f.y - (rival.y - 4)) < REACH) take(f, false);
      }
      if (late && !lateTold) { lateTold = true; api.toast(Text.seaStageFishLateTip); }
      if (time <= 0) {
        time = 0;
        const fill = (s: string) => s.replace('{me}', String(mine)).replace('{rival}', String(theirs));
        if (mine > theirs) api.finish(true, fill(Text.seaStageFishWin));
        else api.finish(false, fill(mine === theirs ? Text.seaStageFishTie : Text.seaStageFishLose));
      }
    },
    onDown(p) { if (countdown <= 0) setTarget(p); },
    onTap(p) { if (countdown <= 0) setTarget(p); },
    onDrag(p) { if (countdown <= 0) { me.tx = clamp(p.x, MIN_X, MAX_X); me.ty = clamp(p.y + 4, MIN_Y, MAX_Y); } },
    hud(): StageHud {
      const top = Math.max(20, mine, theirs);
      return {
        chapter: Text.seaStageFishChapter, stat: Text.seaStageFishStat.replace('{time}', String(Math.ceil(time))),
        quest: time < LATE_SECONDS ? Text.seaStageFishQuestLate : Text.seaStageFishQuest,
        meters: [{ label: `${api.catName} ${mine}`, frac: mine / top, color: '#ff7a59' }, { label: `${Text.seaNpcStray} ${theirs}`, frac: theirs / top, color: '#a7a9b8' }],
        tags: [],
      };
    },
    draw(g, t): StageSfx | null {
      R(g, 0, 0, W, H, '#d8c7b0');
      for (let y = 72; y < H; y += 12) R(g, 0, y, W, 1, '#c7b499');
      tiled(g, () => { for (let x = 0; x < W; x += 12) R(g, x, 72, 1, H - 72, '#c7b499'); });
      R(g, 0, 0, W, 62, '#c45a4a'); R(g, 0, 58, W, 4, '#a0443a');
      tiled(g, () => { for (let x = 4; x < W; x += 14) R(g, x, 0, 1, 58, '#a8483c'); });
      R(g, 70, 8, 40, 50, '#2a1a1a'); R(g, 74, 12, 32, 46, '#3a2a20'); R(g, 80, 44, 20, 14, '#b98a52');
      R(g, 0, 62, W, 6, '#9b8a74'); R(g, 0, 68, W, 4, '#f2c94c');
      tiled(g, () => { for (let x = 2; x < W; x += 6) R(g, x, 69, 3, 2, '#d9a92f'); });
      actor(() => {
        [[6, 300], [154, 100], [150, 300]].forEach(([x, y]) => { R(g, x, y - 12, 20, 14, '#b98a52'); R(g, x, y - 12, 20, 2, '#d9a86c'); R(g, x + 9, y - 12, 2, 14, '#8a5a30'); });
        ell(g, 40, 150, 12, 4, '#b8a88a');
        g.drawImage(SPRITES.chizu, 156, 74 + (Math.sin(t * 6) > 0 ? -1 : 0));
        for (const f of fish) {
          if (f.life < 1.2 && Math.sin(t * 22) > 0) continue;
          shadow(g, f.x, f.y + 4, 4); g.drawImage(SPRITES[f.key], Math.round(f.x - 5), Math.round(f.y - 3 + Math.sin(t * 6 + f.x)));
          if (f.pts >= 10 && Math.sin(t * 8 + f.y) > 0.3) sparkle(g, Math.round(f.x + 5), Math.round(f.y - 4), 1);
        }
        const ents: Array<[Mover, HTMLCanvasElement, HTMLCanvasElement, string]> = [[rival, SPRITES.stray, SPRITES.strayWalk, '#a7a9b8'], [me, SPRITES.cat, SPRITES.catWalk, '#ff7a59']];
        ents.sort((a, b) => a[0].y - b[0].y);
        for (const [o, a, b, c] of ents) {
          shadow(g, o.x, o.y, 6);
          const frame = o.moving && Math.sin(t * 14) > 0;
          g.drawImage(frame ? b : a, Math.round(o.x - 8), Math.round(o.y - 16 - (frame ? 1 : 0)));
          R(g, Math.round(o.x - 2), Math.round(o.y - 21), 5, 2, c); R(g, Math.round(o.x - 1), Math.round(o.y - 19), 3, 1, c);
        }
        if (!stage.over && countdown <= 0 && Math.hypot(me.tx - me.x, me.ty - me.y) > 3) { R(g, Math.round(me.tx - 3), Math.round(me.ty - 4), 7, 1, '#ffffff'); R(g, Math.round(me.tx), Math.round(me.ty - 7), 1, 7, '#ffffff'); }
      });
      api.fx.draw(g);
      if (countdown > 0) return { text: countdown > 2.2 ? '3' : countdown > 1.2 ? '2' : countdown > 0.2 ? '1' : Text.seaStageStart, size: 'big', y: 134 };
      return null;
    },
  };
  return stage;
}
