import Text from '../../locales/ko.json';
import { sfx } from '../seaAudio';
import { drawDog } from '../seaCatActor';
import { dust, floatText, shake, sparkles, speedLines, squash, sweat } from '../seaJuice';
import { SPRITES } from '../seaScentSprites';
import { SEA_H as H, SEA_W as W } from '../seaScentWorld';
import { cloud } from './houses';
import { actor, ell, R, shadow, tiled, visibleEdges } from './pixel';
import { sideSprite } from './stageHide';
import type { Stage, StageApi, StageHud, StageSfx, WorldPoint } from './types';

// Internal constants: river banks, raft stops, sail time and item spacing on each bank.
const RAFT_LEFT = 64; const RAFT_RIGHT = 116; const RAFT_Y = 178;
const SAIL_SECONDS = 1.1;

// Name + subject particle: 보리 → 보리가, 깜냥 → 깜냥이.
function withSubject(name: string) {
  const code = name.charCodeAt(name.length - 1);
  return name + (code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 ? '이' : '가');
}
const SKY = ['#6fc0ee', '#82caf2', '#98d4f5', '#b0def7', '#cbe9f9'];
type Item = 'D' | 'K' | 'S' | 'C';
const ITEM_LABEL: Record<Item, string> = { D: Text.seaStageFerryDog, K: Text.seaStageFerryDuck, S: Text.seaStageFerrySeed, C: Text.seaStageFerryFish };
const ROUNDS: Array<{ name: string; items: Item[]; bad: Array<[Item, Item, string]>; min: number }> = [
  { name: Text.seaStageFerryRound1, items: ['D', 'K', 'S'], bad: [['D', 'K', Text.seaStageFerryDogDuck], ['K', 'S', Text.seaStageFerryDuckSeed]], min: 7 },
  { name: Text.seaStageFerryRound2, items: ['D', 'K', 'S', 'C'], bad: [['D', 'K', Text.seaStageFerryDogDuck], ['D', 'C', Text.seaStageFerryDogFish]], min: 9 },
];

// Riverside: bright sky, far hills, grass banks around a sandy-edged river; the otter's raft bobs when drawn for the talk scenes.
export function drawRiverside(g: CanvasRenderingContext2D, t: number, withOtter: boolean) {
  const { x0, x1 } = visibleEdges();
  SKY.forEach((color, i) => R(g, 0, i * 48, W, 48, color));
  actor(() => {
    cloud(g, 40, 48); cloud(g, 140, 70);
    for (let x = Math.floor(x0); x < x1; x += 1) { const v = Math.round(30 + 10 * Math.sin(x / 360 * Math.PI * 2 + 1) + 5 * Math.sin(x / 360 * Math.PI * 10)); R(g, x, 152 - v, 1, v, '#9cc7dc'); }
  });
  R(g, 0, 128, W, H - 128, '#8cc95a');
  actor(() => { R(g, 36, 128, 106, H - 128 + 400, '#d8b07a'); R(g, 40, 128, 100, H - 128 + 400, '#3fa7d6'); R(g, 40, 128, 100, 2, '#d8f0fa'); });
  actor(() => { for (let k = 0; k < 12; k += 1) { const x = 40 + ((k * 37 + Math.round(t * 9)) % 92); const y = 140 + (k * 23) % 150; R(g, x, y, 7, 1, '#d8f0fa'); } });
  tiled(g, () => { for (let y = 140; y < 300; y += 22) [8, 28, 152, 170].forEach((x) => R(g, x, y, 1, 3, '#5fa84a')); });
  if (!withOtter) return;
  actor(() => {
    const by = Math.round(Math.sin(t * 1.6));
    R(g, 60, 206 + by, 40, 9, '#a8743f'); R(g, 60, 206 + by, 40, 2, '#c9945a'); shadow(g, 80, 222, 22); g.drawImage(SPRITES.otter, 64, 176 + by, 32, 32);
  });
}

export function createFerryStage(): Stage {
  let api: StageApi;
  let round = 0; let slips = 0; let counts: number[] = [];
  let pos: Partial<Record<Item, number>> = {}; let load: Item | null = null; let side = 0; let sail = 0; let from = 0;
  let moves = 0; let doneTime = 0; let banner = 0; let shakeTime = 0;
  let snapshot: { pos: Partial<Record<Item, number>>; load: Item | null; side: number } | null = null;
  const cfg = () => ROUNDS[Math.min(round, ROUNDS.length - 1)];

  const setup = () => { pos = {}; cfg().items.forEach((k) => { pos[k] = 0; }); load = null; side = 0; sail = 0; from = 0; moves = 0; doneTime = 0; banner = 1.8; snapshot = null; shakeTime = 0; };
  const itemXY = (k: Item, bank: number) => [bank ? 160 : 20, 148 + cfg().items.indexOf(k) * 36] as const;
  const raftX = () => {
    if (sail > 0) { const k = 1 - sail / SAIL_SECONDS; const e = k * k * (3 - 2 * k); const a = from ? RAFT_RIGHT : RAFT_LEFT; const b = from ? RAFT_LEFT : RAFT_RIGHT; return a + (b - a) * e; }
    return side ? RAFT_RIGHT : RAFT_LEFT;
  };
  const hitItem = (p: WorldPoint) => {
    for (const k of cfg().items) { if (load === k) continue; const [x, y] = itemXY(k, pos[k] ?? 0); if (Math.abs(p.x - x) < 17 && Math.abs(p.y - y) < 19) return k; }
    return null;
  };
  const arrive = () => {
    moves += 1; const old = side; side = 1 - old;
    if (load) pos[load] = side;
    const left = cfg().items.filter((k) => pos[k] === old && load !== k);
    for (const [a, b, message] of cfg().bad) if (left.includes(a) && left.includes(b)) {
      slips += 1; shakeTime = 0.5; sfx.hit(); api.toast(Text.seaStageFerrySlip.replace('{msg}', message));
      if (snapshot) { pos = snapshot.pos; load = snapshot.load; side = snapshot.side; }
      snapshot = null; return;
    }
    load = null;
    if (cfg().items.every((k) => pos[k] === 1)) {
      doneTime = 1.3; counts.push(moves); api.fx.burst(150, 150, '#fff6a0', 16);
      api.toast(Text.seaStageFerryCrossed.replace('{moves}', String(moves)).replace('{min}', String(cfg().min)));
    }
  };
  const nextRound = () => {
    round += 1;
    if (round >= ROUNDS.length) { api.finish(true, Text.seaStageFerryWin.replace('{counts}', counts.join('번 · ')).replace('{slips}', String(slips))); return; }
    setup(); api.toast(Text.seaStageFerryMore);
  };
  const drawItem = (g: CanvasRenderingContext2D, k: Item, x: number, y: number, t: number) => {
    x = Math.round(x); y = Math.round(y);
    if (k === 'D') { drawDog(g, x, y + 8, { dir: side ? -1 : 1 }, t); return; }
    shadow(g, x, y + 8, 7);
    if (k === 'K') g.drawImage(SPRITES.duck, x - 8, y - 8, 16, 16);
    else if (k === 'S') { R(g, x - 7, y - 4, 14, 12, '#c9945a'); R(g, x - 7, y - 4, 14, 2, '#e0b07a'); R(g, x - 3, y - 7, 6, 4, '#c9945a'); R(g, x - 1, y - 9, 2, 3, '#a8743f'); R(g, x - 4, y, 2, 2, '#2b2140'); R(g, x, y + 2, 2, 2, '#2b2140'); R(g, x + 3, y, 2, 2, '#2b2140'); }
    else { R(g, x - 8, y - 1, 16, 9, '#b98a52'); R(g, x - 8, y - 1, 16, 2, '#d9a86c'); g.drawImage(SPRITES.fish3, x - 5, y - 8); }
  };

  const stage: Stage = {
    text: {
      title: Text.seaStageFerryTitle, tutorial: Text.seaStageFerryTutorial,
      ctrlKeys: Text.seaStageFerryCtrlKeys, ctrlTouch: Text.seaStageFerryCtrlTouch, chipKeys: Text.seaStageFerryChipKeys, chipTouch: Text.seaStageFerryChipTouch,
    },
    pad: 'puz',
    over: false,
    hold: {},
    start(nextApi) {
      api = nextApi; stage.over = false; round = 0; slips = 0; counts = []; setup();
      stage.text = { ...stage.text, tutorial: Text.seaStageFerryTutorial.split('{catIga}').join(withSubject(api.catName)).split('{cat}').join(api.catName) };
    },
    update(dt) {
      banner = Math.max(0, banner - dt); shakeTime = Math.max(0, shakeTime - dt);
      if (doneTime > 0) { doneTime -= dt; if (doneTime <= 0) nextRound(); return; }
      if (sail > 0) { sail -= dt; if (sail <= 0) { sail = 0; arrive(); } }
    },
    onTap(p) {
      if (stage.over || sail > 0 || doneTime > 0) return;
      const rx = raftX();
      if (load && Math.abs(p.x - rx) < 22 && Math.abs(p.y - (RAFT_Y - 10)) < 22) { pos[load] = side; load = null; sfx.jump(); dust(rx, RAFT_Y - 10, 3); return; }
      const k = hitItem(p); if (!k) return;
      if (pos[k] !== side) { sfx.hit(); api.toast(Text.seaStageFerryOtherSide); return; }
      if (load) { sfx.hit(); api.toast(Text.seaStageFerryOneOnly); return; }
      load = k; sfx.jump(); squash(0.85, 1.2); dust(rx, RAFT_Y - 10, 4);
    },
    onGo() { if (stage.over || sail > 0 || doneTime > 0) return; sfx.splash(); sparkles(raftX(), RAFT_Y, '#8fd3ff', 10); snapshot = { pos: { ...pos }, load, side }; from = side; sail = SAIL_SECONDS; },
    onReset() { if (stage.over || sail > 0 || doneTime > 0) return; setup(); banner = 0; api.toast(Text.seaStageFerryReset); },
    padLabels(keys) { return { hint: null, go: keys ? Text.seaStageFerryGoKey : Text.seaStageFerryGo }; },
    hud(): StageHud {
      return {
        chapter: Text.seaStageFerryChapter, stat: Text.seaStageFerryStat.replace('{moves}', String(moves)).replace('{min}', String(cfg().min)),
        quest: Text.seaStageFerryQuest.split('{catIga}').join(withSubject(api.catName)),
        meters: [],
        tags: cfg().bad.map(([a, b]) => ({ label: `${ITEM_LABEL[a]} ✕ ${ITEM_LABEL[b]}`, on: true, color: '#e3524f' })),
      };
    },
    draw(g, t): StageSfx | null {
      const ox = shakeTime > 0 ? Math.round(Math.sin(t * 60) * 2) : 0;
      drawRiverside(g, t, false);
      actor(() => {
        for (const k of cfg().items) {
          if (load === k) continue;
          const [x, y] = itemXY(k, pos[k] ?? 0); const can = pos[k] === side && sail <= 0 && !load;
          drawItem(g, k, x, y + (can && Math.sin(t * 5 + x) > 0.6 ? -1 : 0), t);
        }
        const rx = Math.round(raftX()) + ox; const ry = RAFT_Y;
        ell(g, rx, ry + 13, 22, 3, '#2f86c4'); R(g, rx - 19, ry + 4, 38, 9, '#a8743f'); R(g, rx - 19, ry + 4, 38, 2, '#c9945a');
        for (let x = rx - 14; x < rx + 18; x += 8) R(g, x, ry + 6, 1, 7, '#8a5a30'); R(g, rx - 19, ry + 12, 38, 1, '#6a4422');
        if (load) drawItem(g, load, rx - 8, ry - 4, t);
        const face = sail > 0 ? (from ? -1 : 1) : (side ? -1 : 1);
        sideSprite(g, rx + 11, ry + 5 - (Math.sin(t * 3) > 0.5 ? 1 : 0), face, false, SPRITES.catSide, SPRITES.catSideWalk, t);
        if (sail > 0) for (let k = 0; k < 3; k += 1) R(g, rx - 22 + k * 3, ry + 14 + (k & 1), 2, 1, '#d8f0fa');
      });
      api.fx.draw(g);
      return banner > 0 ? { text: cfg().name, size: 'small', y: 128 } : null;
    },
  };
  return stage;
}
