import Text from '../../locales/ko.json';
import { sfx } from '../seaAudio';
import { dust, floatText, shake, sparkles, speedLines, squash, sweat } from '../seaJuice';
import { T } from '../adventureConfig';
import { SPRITES } from '../seaScentSprites';
import { SEA_W as W } from '../seaScentWorld';
import { actor, bld, R, shadow, sparkle, sunflower, tiled, visibleEdges } from './pixel';
import type { Dir, Stage, StageApi, StageHud, StageSfx } from './types';

// Internal constants: authored grid of the crossing (row 0 = start sidewalk, 4 = median checkpoint, 7 = goal sidewalk).
const rowY = (row: number) => 298 - row * 30;
const colX = (col: number) => 10 + col * 20;
const ROAD_ROWS = [1, 2, 3, 5, 6];
const GOAL_ROW = 7;
const MEDIAN_ROW = 4;
const COLS = 8;
const HOP_SECONDS = 0.13;
const CAR_COLORS = ['#ff7a59', '#4fc3f7', '#ffcf3d', '#8fd88a', '#c9a8ff', '#ff8fb1'];

type Kind = 'car' | 'mix' | 'moto';
type Round = { name: string; lanes: Array<[dir: number, speed: number, kind: Kind]>; gap: [number, number]; surge?: boolean };
type Car = { x: number; w: number; h: number; k: 'car' | 'truck' | 'moto'; col: string };
type Lane = { row: number; dir: number; sp: number; kind: Kind; cars: Car[]; until: number };

const ROUNDS: Round[] = [
  { name: Text.seaStageRoadRound1, lanes: [[1, 34, 'car'], [-1, 44, 'car'], [1, 38, 'car'], [-1, 48, 'car'], [1, 36, 'car']], gap: [56, 96] },
  { name: Text.seaStageRoadRound2, lanes: [[1, 46, 'mix'], [-1, 60, 'mix'], [1, 52, 'mix'], [-1, 66, 'mix'], [1, 50, 'mix']], gap: [54, 92] },
  { name: Text.seaStageRoadRound3, lanes: [[1, 56, 'mix'], [-1, 100, 'moto'], [1, 62, 'mix'], [-1, 72, 'mix'], [1, 106, 'moto']], gap: [52, 90], surge: true },
];

function drawCar(g: CanvasRenderingContext2D, x: number, y: number, c: Car, dir: number) {
  x = Math.round(x); y = Math.round(y);
  if (c.k === 'moto') {
    R(g, x, y + 4, c.w, 3, '#2b2140'); R(g, x + 3, y + 2, c.w - 6, 7, c.col);
    R(g, x + (dir > 0 ? c.w - 8 : 4), y, 4, 10, '#ffd9b8'); R(g, x + (dir > 0 ? c.w - 8 : 4), y, 4, 3, '#3a3340');
    R(g, dir > 0 ? x + c.w - 1 : x, y + 4, 1, 3, '#fff3a0');
    return;
  }
  R(g, x + 3, y - 1, 5, 1, '#1a1630'); R(g, x + c.w - 8, y - 1, 5, 1, '#1a1630'); R(g, x + 3, y + c.h, 5, 1, '#1a1630'); R(g, x + c.w - 8, y + c.h, 5, 1, '#1a1630');
  R(g, x, y, c.w, c.h, c.col); R(g, x, y, c.w, 1, 'rgba(255,255,255,.35)'); R(g, x, y + c.h - 2, c.w, 2, 'rgba(0,0,0,.25)');
  if (c.k === 'truck') R(g, dir > 0 ? x + 1 : x + 13, y + 2, c.w - 14, c.h - 4, '#e8e2d0');
  R(g, dir > 0 ? x + c.w - 11 : x + 4, y + 2, 7, c.h - 4, '#2a2450');
  const front = dir > 0 ? x + c.w - 1 : x;
  R(g, front, y + 2, 1, 3, '#fff3a0'); R(g, front, y + c.h - 5, 1, 3, '#fff3a0');
}

export function createRoadStage(): Stage {
  let api: StageApi;
  let round = 0; let lives = 0; let hits = 0; let wait = 0; let checkpoint = 0;
  let flash = 0; let banner = 0; let clock = 0;
  let lanes: Lane[] = [];
  let cfg = ROUNDS[0];
  const cat = { row: 0, col: 4, hop: 0, fx: colX(4), fy: rowY(0), inv: 0, face: 'back' as 'back' | 'front' };

  const laneSpeed = (lane: Lane) => lane.sp * T.seaStages.roadSpeedScale * (cfg.surge ? 1 + 0.35 * Math.sin(clock * 0.9 + lane.row) : 1);
  const makeCar = (lane: Lane): Car => {
    const kind = lane.kind === 'mix' ? (Math.random() < 0.3 ? 'truck' : 'car') : lane.kind;
    if (kind === 'truck') return { x: 0, w: 42, h: 18, k: 'truck', col: '#3d7fd6' };
    if (kind === 'moto') return { x: 0, w: 16, h: 10, k: 'moto', col: '#e3524f' };
    return { x: 0, w: 26, h: 15, k: 'car', col: CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)] };
  };
  const stepCars = (dt: number) => {
    // Cars enter and leave just outside the visible screen, so wide screens never see them pop in.
    const { x0, x1 } = visibleEdges();
    for (const lane of lanes) {
      const speed = laneSpeed(lane);
      for (const car of lane.cars) car.x += lane.dir * speed * dt;
      lane.cars = lane.cars.filter((car) => car.x > x0 - 70 && car.x < x1 + 70);
      lane.until -= speed * dt;
      if (lane.until <= 0) {
        const car = makeCar(lane);
        car.x = lane.dir > 0 ? x0 - car.w - 2 : x1 + 2;
        lane.cars.push(car);
        lane.until = car.w + cfg.gap[0] + Math.random() * (cfg.gap[1] - cfg.gap[0]);
      }
    }
  };
  const setupRound = () => {
    cfg = ROUNDS[round];
    lanes = cfg.lanes.map(([dir, sp, kind], index) => ({ row: ROAD_ROWS[index], dir, sp, kind, cars: [], until: 0 }));
    const { x0, x1 } = visibleEdges();
    const warmup = Math.ceil((x1 - x0 + 140) / 30 / 0.1);
    for (let k = 0; k < warmup; k += 1) stepCars(0.1);
    Object.assign(cat, { row: 0, col: 4, hop: 0, fx: colX(4), fy: rowY(0), inv: 0, face: 'back' });
    checkpoint = 0; flash = 0; banner = 1.6;
  };
  const hit = () => {
    lives -= 1; hits += 1; flash = 0.35;
    sfx.horn(); sfx.hit(); shake(0.75); squash(1.4, 0.6); sweat(colX(cat.col), rowY(cat.row) - 8);
    floatText(colX(cat.col), rowY(cat.row) - 14, Text.seaFloatOuch, '#ff7a59', 1.15);
    api.fx.burst(colX(cat.col), rowY(cat.row) - 6, '#fff6a0', 14);
    if (lives <= 0) { api.finish(false, Text.seaStageRoadLose.replace('{lives}', String(T.seaStages.roadLives))); return; }
    api.toast(Text.seaStageRoadHit.replace('{spot}', checkpoint === MEDIAN_ROW ? Text.seaStageRoadSpotMedian : Text.seaStageRoadSpotStart));
    Object.assign(cat, { row: checkpoint, col: 4, inv: T.seaStages.roadInvincibleSeconds, hop: 0, face: 'back' });
  };
  const roundDone = () => {
    round += 1;
    api.fx.burst(colX(cat.col), rowY(GOAL_ROW) - 8, '#ffcf3d', 18);
    sfx.chime(); floatText(colX(cat.col), rowY(GOAL_ROW) - 16, Text.seaFloatPassed, '#ffcf3d', 1.2);
    if (round >= ROUNDS.length) { api.finish(true, Text.seaStageRoadWin.replace('{hits}', String(hits))); return; }
    api.toast(Text.seaStageRoadRoundDone.replace('{n}', String(round)).replace('{next}', ROUNDS[round].name));
    wait = 0.9;
  };

  const stage: Stage = {
    text: {
      title: Text.seaStageRoadTitle, tutorial: Text.seaStageRoadTutorial.replace('{lives}', String(T.seaStages.roadLives)),
      ctrlKeys: Text.seaStageRoadCtrlKeys, ctrlTouch: Text.seaStageRoadCtrlTouch, chipKeys: Text.seaStageRoadChipKeys, chipTouch: Text.seaStageRoadChipTouch,
    },
    over: false,
    hold: {},
    start(nextApi) {
      api = nextApi; stage.over = false; round = 0; lives = T.seaStages.roadLives; hits = 0; wait = 0; clock = 0;
      setupRound();
    },
    update(dt) {
      clock += dt;
      stepCars(dt); flash = Math.max(0, flash - dt); banner = Math.max(0, banner - dt);
      if (wait > 0) { wait -= dt; if (wait <= 0) setupRound(); return; }
      cat.hop = Math.max(0, cat.hop - dt); cat.inv = Math.max(0, cat.inv - dt);
      if (cat.inv > 0) return;
      const lane = lanes.find((entry) => entry.row === cat.row);
      if (!lane) return;
      const cx = colX(cat.col);
      if (lane.cars.some((car) => cx + 5 > car.x && cx - 5 < car.x + car.w)) hit();
    },
    onSwipe(dir: Dir) {
      if (stage.over || wait > 0) return;
      let row = cat.row; let col = cat.col;
      if (dir === 'u') row += 1; else if (dir === 'd') row -= 1; else if (dir === 'l') col -= 1; else col += 1;
      row = Math.max(0, Math.min(GOAL_ROW, row)); col = Math.max(0, Math.min(COLS, col));
      if (row === cat.row && col === cat.col) return;
      Object.assign(cat, { fx: colX(cat.col), fy: rowY(cat.row), row, col, hop: HOP_SECONDS, face: dir === 'd' ? 'front' : 'back' });
      sfx.jump(); squash(0.82, 1.24); dust(cat.fx, cat.fy, 3);
      if (row >= MEDIAN_ROW && checkpoint < MEDIAN_ROW) {
        checkpoint = MEDIAN_ROW; api.toast(Text.seaStageRoadCheckpoint);
        sfx.chime(); sparkles(colX(col), rowY(row), '#5effb1', 14); floatText(colX(col), rowY(row) - 12, Text.seaFloatCheckpoint, '#5effb1', 1.1);
      }
      if (row === GOAL_ROW) roundDone();
    },
    hud(): StageHud {
      return {
        chapter: Text.seaStageRoadChapter,
        stat: Text.seaStageRoadStat.replace('{lives}', String(lives)).replace('{round}', String(Math.min(ROUNDS.length, round + 1))),
        quest: cat.row >= MEDIAN_ROW ? Text.seaStageRoadQuestNear : Text.seaStageRoadQuest,
        meters: [{ label: Text.seaStageRoadProgress, frac: cat.row / GOAL_ROW, color: '#2bb3a8' }],
        tags: [],
      };
    },
    draw(g, t): StageSfx | null {
      R(g, 0, 0, W, 320, '#2c284f');
      tiled(g, () => { bld(g, 0, 0, 58, 64, '#4a3f7d', '#3a3166', 3); bld(g, 62, 0, 56, 60, '#5d3f73', '#48305a', 5); bld(g, 122, 0, 58, 66, '#3f5a8a', '#2f4670', 9); });
      if (Math.sin(t * 9) > -0.85) { g.globalAlpha = 0.9; R(g, 70, 38, 40, 8, '#ff5fa2'); R(g, 72, 40, 36, 4, '#ffd0e6'); g.globalAlpha = 1; }
      [0, MEDIAN_ROW, GOAL_ROW].forEach((row) => {
        const y = rowY(row) - 15;
        if (row === MEDIAN_ROW) { R(g, 0, y, W, 30, '#3f6a4a'); tiled(g, () => { for (let x = 6; x < W; x += 18) sunflower(g, x, y + 14); }); }
        else { R(g, 0, y, W, 30, '#5a5488'); tiled(g, () => { for (let x = 0; x < W; x += 12) R(g, x, y, 1, 30, '#4d477a'); }); }
        R(g, 0, y, W, 1, '#6a62a3'); R(g, 0, y + 29, W, 1, '#6a62a3');
      });
      ROAD_ROWS.forEach((row) => R(g, 0, rowY(row) - 15, W, 30, '#24213d'));
      g.drawImage(SPRITES.gugu, 150, rowY(GOAL_ROW) - 14 + (Math.sin(t * 4) > 0 ? -1 : 0));
      tiled(g, () => { [2, 3, 6].forEach((row) => { const y = rowY(row) + 15; for (let x = 0; x < W; x += 16) R(g, x + 3, y, 8, 1, '#cfc9ee'); }); });
      [1, 5].forEach((row) => R(g, 0, rowY(row) + 14, W, 1, '#ffcf3d')); [3, 6].forEach((row) => R(g, 0, rowY(row) - 15, W, 1, '#ffcf3d'));
      actor(() => { for (const lane of lanes) for (const car of lane.cars) drawCar(g, car.x, rowY(lane.row) - car.h / 2, car, lane.dir); });
      if (Math.sin(t * 5) > 0) for (let x = 10; x < W; x += 40) sparkle(g, x, rowY(GOAL_ROW) - 4, 1);
      const k = cat.hop > 0 ? 1 - cat.hop / HOP_SECONDS : 1;
      const x = cat.fx + (colX(cat.col) - cat.fx) * k; const y = cat.fy + (rowY(cat.row) - cat.fy) * k;
      const lift = cat.hop > 0 ? Math.sin(k * Math.PI) * 5 : 0;
      if (!(cat.inv > 0 && Math.sin(t * 30) > 0)) { shadow(g, x, y + 6, 6); g.drawImage(cat.face === 'back' ? SPRITES.catBack : SPRITES.cat, Math.round(x - 8), Math.round(y - 10 - lift)); }
      api.fx.draw(g);
      if (flash > 0) { g.globalAlpha = flash; R(g, 0, 0, W, 320, '#ff5a5a'); g.globalAlpha = 1; }
      return banner > 0 ? { text: cfg.name, size: 'small', y: 147 } : null;
    },
  };
  return stage;
}
