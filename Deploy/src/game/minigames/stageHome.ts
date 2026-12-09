import Text from '../../locales/ko.json';
import { sfx } from '../seaAudio';
import { dust, floatText, shake, sparkles, speedLines, squash, sweat } from '../seaJuice';
import { SPRITES } from '../seaScentSprites';
import { SEA_H as H, SEA_W as W } from '../seaScentWorld';
import { circ, R } from './pixel';
import { cloud, house, HOUSE_W, pot, type HouseLook } from './houses';
import { actor, visibleEdges } from './pixel';
import { sideSprite, speechMark } from './stageHide';
import type { Stage, StageApi, StageHud, StageSfx, WorldPoint } from './types';

// Internal constants: village street layout (width, house ground row, walking row) and walk speed.
const STREET_W = 600;
const GY = 214;
const WALK_Y = 258;
const WALK_SPEED = 58;
const SKY = ['#6fc0ee', '#82caf2', '#98d4f5', '#b0def7', '#cbe9f9'];

type Feature = 'roof' | 'door' | 'pot';
// Only #4 matches all three clues: red∧blue = {2,4}, red∧sun = {0,4}, blue∧sun = {1,3,4}.
const HOUSES: Array<HouseLook & { x: number; home?: boolean }> = [
  { x: 14, roof: 'red', door: 'green', pot: 'sun', wall: '#fff1d6' },
  { x: 110, roof: 'blue', door: 'blue', pot: 'sun', wall: '#e6f4ea' },
  { x: 206, roof: 'red', door: 'blue', pot: 'cactus', wall: '#f8e1d6' },
  { x: 302, roof: 'yellow', door: 'blue', pot: 'sun', wall: '#ece4f6' },
  { x: 398, roof: 'red', door: 'blue', pot: 'sun', wall: '#fff6e0', home: true },
  { x: 494, roof: 'red', door: 'brown', pot: 'tulip', wall: '#e2eef8' },
];
const FEATURES: Record<Feature, { label: string; want: string; miss: string; color: string }> = {
  roof: { label: Text.seaStageHomeRoof, want: 'red', miss: Text.seaStageHomeMissRoof, color: '#e3524f' },
  door: { label: Text.seaStageHomeDoor, want: 'blue', miss: Text.seaStageHomeMissDoor, color: '#3d7fd6' },
  pot: { label: Text.seaStageHomePot, want: 'sun', miss: Text.seaStageHomeMissPot, color: '#ffcf3d' },
};
type SpotKind = 'poster' | 'trash' | 'cart' | 'bench' | 'paint';
const SPOTS: Array<{ x: number; k: SpotKind; clue?: Feature; title?: string; text: string }> = [
  { x: 97, k: 'poster', clue: 'roof', title: Text.seaStageHomePosterTitle, text: Text.seaStageHomePoster },
  { x: 193, k: 'trash', text: Text.seaStageHomeTrash },
  { x: 289, k: 'cart', clue: 'pot', title: Text.seaStageHomeCartTitle, text: Text.seaStageHomeCart },
  { x: 385, k: 'bench', text: Text.seaStageHomeBench },
  { x: 584, k: 'paint', clue: 'door', title: Text.seaStageHomePaintTitle, text: Text.seaStageHomePaint },
];
const SPOT_RECT: Record<SpotKind, (x: number) => [number, number, number, number]> = {
  poster: (x) => [x - 11, 174, 22, 70], trash: (x) => [x - 11, 212, 22, 32], cart: (x) => [x - 15, 206, 30, 38], bench: (x) => [x - 15, 212, 30, 32], paint: (x) => [x - 15, 220, 30, 24],
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function drawSpot(g: CanvasRenderingContext2D, kind: SpotKind, x: number) {
  x = Math.round(x); const b = 242;
  if (kind === 'poster') {
    R(g, x - 1, 118, 3, b - 118, '#8a7a6a'); R(g, x - 9, 122, 19, 2, '#6a5a4a'); R(g, x - 7, 180, 15, 19, '#fffaf0'); R(g, x - 5, 182, 11, 7, '#ffe2b8');
    g.drawImage(SPRITES.cat, 0, 0, 16, 16, x - 4, 182, 8, 8); R(g, x - 5, 191, 11, 1, '#e3524f'); R(g, x - 5, 194, 8, 1, '#e3524f'); R(g, x - 5, 196, 10, 1, '#c0504d');
  } else if (kind === 'trash') { R(g, x - 7, b - 20, 14, 20, '#5e8a6a'); R(g, x - 8, b - 22, 16, 3, '#7aa886'); R(g, x - 2, b - 24, 4, 2, '#7aa886'); R(g, x - 7, b - 12, 14, 1, '#4a7056'); }
  else if (kind === 'cart') { R(g, x - 14, b - 14, 28, 8, '#b98a52'); R(g, x - 14, b - 14, 28, 2, '#d9a86c'); circ(g, x - 9, b - 3, 3, '#5a4030'); circ(g, x + 9, b - 3, 3, '#5a4030'); [-8, 1, 9].forEach((o) => pot(g, x + o, b - 14, 'sun')); }
  else if (kind === 'bench') { R(g, x - 14, b - 10, 28, 3, '#a8743f'); R(g, x - 13, b - 7, 2, 7, '#7a5230'); R(g, x + 11, b - 7, 2, 7, '#7a5230'); g.drawImage(SPRITES.neighborSleep, x - 8, b - 24); }
  else { [-7, 6].forEach((o) => { R(g, x + o - 5, b - 12, 10, 12, '#dfe6ee'); R(g, x + o - 5, b - 12, 10, 3, '#3d7fd6'); R(g, x + o - 2, b - 9, 2, 4, '#3d7fd6'); }); R(g, x - 15, b - 1, 30, 2, '#3d7fd6'); }
}

type Action = { type: 'spot'; spot: (typeof SPOTS)[number] } | { type: 'house'; index: number };

export function createHomeStage(): Stage {
  let api: StageApi;
  const cat = { x: 30, tx: 30, dir: 1, moving: false };
  let cam = 0; let manual = false; let busy = false;
  let clues = new Set<Feature>(); let seen = new Set<SpotKind>(); let wrong = new Set<number>();
  let pending: Action | null = null; let dragStart: { x: number; cam: number } | null = null;

  const go = (x: number, action: Action | null) => { cat.tx = x; pending = action; manual = false; };
  const act = async (action: Action) => {
    busy = true;
    if (action.type === 'spot') {
      const spot = action.spot; seen.add(spot.k);
      if (spot.clue && !clues.has(spot.clue)) {
        clues.add(spot.clue); api.fx.burst(spot.x - cam, 200, '#ffcf3d', 16);
        sfx.chime(); floatText(spot.x - cam, 185, Text.seaFloatClue, '#ffcf3d', 1.15);
        await api.card(spot.title ?? '', spot.text);
        if (clues.size === 3) api.toast(Text.seaStageHomeAllClues);
      } else await api.card(spot.clue ? Text.seaStageHomeSeen : '', spot.text);
    } else {
      const home = HOUSES[action.index];
      if (clues.size < 3) await api.card('', Text.seaStageHomeBlurry.replace('{n}', String(clues.size)));
      else if (wrong.has(action.index)) await api.card('', Text.seaStageHomeChecked);
      else {
        const answer = await api.ask(Text.seaStageHomeAskLabel, Text.seaStageHomeAsk, [Text.seaStageHomeYes, Text.seaStageHomeNo]);
        if (answer === 0) {
          if (home.home) { busy = false; api.finish(true, Text.seaStageHomeWin); return; }
          wrong.add(action.index);
          const keys = Object.keys(FEATURES) as Feature[];
          const ok = keys.filter((k) => home[k] === FEATURES[k].want).map((k) => FEATURES[k].label);
          const miss = keys.filter((k) => home[k] !== FEATURES[k].want).map((k) => FEATURES[k].miss);
          await api.card(Text.seaStageHomeWrongTitle, Text.seaStageHomeWrong.replace('{ok}', ok.join(', ') || Text.seaStageHomeNone).replace('{miss}', miss.join(', ')));
        }
      }
    }
    busy = false;
  };

  const stage: Stage = {
    text: {
      title: Text.seaStageHomeTitle, tutorial: Text.seaStageHomeTutorial,
      ctrlKeys: Text.seaStageHomeCtrlKeys, ctrlTouch: Text.seaStageHomeCtrlTouch, chipKeys: Text.seaStageHomeChipKeys, chipTouch: Text.seaStageHomeChipTouch,
    },
    pad: 'walk',
    over: false,
    hold: {},
    start(nextApi) {
      api = nextApi; stage.over = false; stage.hold = {};
      Object.assign(cat, { x: 30, tx: 30, dir: 1, moving: false });
      cam = 0; manual = false; busy = false; clues = new Set(); seen = new Set(); wrong = new Set(); pending = null; dragStart = null;
    },
    update(dt) {
      if (busy) { cat.moving = false; return; }
      const move = (stage.hold.r ? 1 : 0) - (stage.hold.l ? 1 : 0);
      if (move) { pending = null; cat.x = clamp(cat.x + move * WALK_SPEED * dt, 8, STREET_W - 8); cat.tx = cat.x; cat.dir = move; cat.moving = true; manual = false; }
      else {
        const dx = cat.tx - cat.x;
        if (Math.abs(dx) > 1) { cat.dir = Math.sign(dx); cat.x += Math.sign(dx) * Math.min(Math.abs(dx), WALK_SPEED * dt); cat.moving = true; manual = false; }
        else { cat.moving = false; if (pending) { const action = pending; pending = null; void act(action); } }
      }
      if (!manual) { const goal = clamp(cat.x - 90, 0, STREET_W - W); cam += (goal - cam) * Math.min(1, dt * 5); }
    },
    onTap(p: WorldPoint) {
      if (busy) return;
      const wx = cam + p.x; const y = p.y;
      for (const spot of SPOTS) { const [rx, ry, rw, rh] = SPOT_RECT[spot.k](spot.x); if (wx >= rx && wx <= rx + rw && y >= ry && y <= ry + rh) { go(spot.x, { type: 'spot', spot }); return; } }
      for (let i = 0; i < HOUSES.length; i += 1) { const h = HOUSES[i]; if (wx >= h.x && wx <= h.x + HOUSE_W && y >= GY - 78 && y <= GY + 8) { go(h.x + HOUSE_W / 2, { type: 'house', index: i }); return; } }
      go(clamp(wx, 8, STREET_W - 8), null);
    },
    onDown(p) { dragStart = { x: p.x, cam }; },
    onDrag(p) { if (!dragStart) return; manual = true; cam = clamp(dragStart.cam - (p.x - dragStart.x), 0, STREET_W - W); },
    onUp() { dragStart = null; },
    hud(): StageHud {
      const keys = Object.keys(FEATURES) as Feature[];
      return {
        chapter: Text.seaStageHomeChapter, stat: Text.seaStageHomeStat.replace('{n}', String(clues.size)),
        quest: clues.size < 3 ? Text.seaStageHomeQuest : Text.seaStageHomeQuestReady,
        meters: [],
        tags: keys.map((k) => clues.has(k) ? { label: FEATURES[k].label, on: true, color: FEATURES[k].color } : { label: Text.seaStageHomeUnknown, on: false }),
      };
    },
    draw(g, t): StageSfx | null {
      const view = Math.round(cam); const { x0, x1 } = visibleEdges();
      SKY.forEach((color, i) => R(g, 0, i * 48, W, 48, color));
      R(g, 0, 128, W, 52, '#3fa7d6'); R(g, 0, 128, W, 2, '#d8f0fa');
      R(g, 0, 172, W, 10, '#f3dca2');
      R(g, 0, GY, W, 48, '#e3dccb'); R(g, 0, GY, W, 1, '#b5aa96');
      R(g, 0, GY + 48, W, 2, '#b5aa96'); R(g, 0, GY + 50, W, H - GY - 50, '#6a6480');
      actor(() => {
        [40, 150, 260].forEach((x) => cloud(g, x - view * 0.1, x === 150 ? 80 : x === 40 ? 96 : 104));
        for (let k = 0; k < 16; k += 1) { const x = x0 + (((k * 37 - view * 0.4) % (x1 - x0)) + (x1 - x0)) % (x1 - x0); if (Math.sin(t * 4 + k) > 0.2) R(g, Math.round(x), 134 + (k * 7) % 40, 4, 1, '#ffffff'); }
        const lx = Math.round(250 - view * 0.35);
        R(g, lx, 92, 10, 52, '#ffffff'); for (let y = 98; y < 144; y += 12) R(g, lx, y, 10, 5, '#e3524f'); R(g, lx - 2, 86, 14, 6, '#3a3340'); R(g, lx + 1, 88, 8, 3, '#fff6a0');
        for (let x = Math.floor((x0 + view * 0.5) / 30) * 30 - Math.round(view * 0.5); x < x1; x += 30) { R(g, x - 1, 160, 3, 14, '#7a5230'); circ(g, x, 152, 9, '#3f8f4f'); circ(g, x - 3, 149, 5, '#5fb35f'); }
        for (let x = Math.floor(x0 / 14) * 14 - (view % 14); x < x1; x += 14) R(g, x, GY, 1, 48, '#cfc6b0');
        for (let x = Math.floor(x0 / 28) * 28 - (view % 28); x < x1; x += 28) R(g, x, GY + 78, 14, 2, '#cfc9ee');
        HOUSES.forEach((h, i) => {
          const sx = h.x - view; if (sx < x0 - 80 || sx > x1 + 10) return;
          house(g, sx, GY, h);
          if (wrong.has(i)) for (let k = 0; k < 14; k += 1) { R(g, sx + 28 + k, GY - 24 + k, 2, 2, '#e3524f'); R(g, sx + 41 - k, GY - 24 + k, 2, 2, '#e3524f'); }
        });
        for (const spot of SPOTS) {
          const sx = spot.x - view; if (sx < x0 - 30 || sx > x1 + 30) continue;
          drawSpot(g, spot.k, sx);
          if (!seen.has(spot.k)) speechMark(g, sx, SPOT_RECT[spot.k](spot.x)[1] - 2, '?', 0);
        }
        sideSprite(g, cat.x - view, WALK_Y, cat.dir, cat.moving, SPRITES.catSide, SPRITES.catSideWalk, t);
        if (Math.sin(t * 5) > 0) {
          if (cam > 2) { R(g, x0 + 3, 236, 2, 8, '#ffffff'); R(g, x0 + 1, 238, 2, 4, '#ffffff'); }
          if (cam < STREET_W - W - 2) { R(g, x1 - 5, 236, 2, 8, '#ffffff'); R(g, x1 - 3, 238, 2, 4, '#ffffff'); }
        }
      });
      api.fx.draw(g, 0);
      return null;
    },
  };
  return stage;
}
