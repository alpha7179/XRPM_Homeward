import { T, WORLD } from './adventureConfig';
import type { Point, WorldActor } from './marketWorld';
import { drawCatShadow, drawEmptyBowl } from './ghostProps';

const C = WORLD.colors;
// Internal constants: authored pixel-art house, family and animal sprites.

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function outlined(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string) {
  rect(ctx, x - 1, y - 1, w + 2, h + 2, C.ink);
  rect(ctx, x, y, w, h, fill);
}

function drawGrandma(ctx: CanvasRenderingContext2D, x: number, y: number, stage: number, catName: string, stitchedCount: number) {
  rect(ctx, x - 7, y + 6, 5, 12, C.ink);
  rect(ctx, x + 2, y + 6, 5, 12, C.ink);
  outlined(ctx, x - 9, y - 8, 18, 17, stage >= 6 ? C.red : C.green);
  outlined(ctx, x - 7, y - 22, 14, 14, C.orange);
  rect(ctx, x - 8, y - 24, 16, 5, C.fishWood);
  rect(ctx, x - 5, y - 17, 2, 2, C.ink);
  rect(ctx, x + 3, y - 17, 2, 2, C.ink);
  if (stage < 6) {
    rect(ctx, x + 7, y - 1, 15, 3, C.red);
    rect(ctx, x + 18, y - 2, 7, 3, C.red);
    rect(ctx, x + 22, y - 4, 2, 2, C.yellow);
  } else {
    rect(ctx, x + 7, y - 2, 9, 3, C.orange);
    outlined(ctx, x + 13, y - 7, 42, 12, C.red);
    const stitched = Array.from(catName).slice(0, stitchedCount).join('');
    if (stitched) {
      ctx.fillStyle = C.cream;
      ctx.font = '7px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(stitched, x + 34, y - 1, 37);
    }
  }
  if (stage === 4) rect(ctx, x + 22, y - 6, 3, 3, C.cream);
}

function drawChild(ctx: CanvasRenderingContext2D, x: number, y: number, stage: number) {
  const headY = stage < 5 ? y - 16 : y - 22;
  outlined(ctx, x - 7, headY - 8, 14, 13, C.orange);
  rect(ctx, x - 8, headY - 10, 16, 5, C.otterBrown);
  rect(ctx, x - 4, headY - 3, 2, 2, C.ink);
  rect(ctx, x + 3, headY - 3, 2, 2, C.ink);
  if (stage < 5) rect(ctx, x - 2, headY + 3, 4, 2, C.red);
  else if (stage < 12) rect(ctx, x - 1, headY + 3, 3, 3, C.ink);
  else {
    rect(ctx, x - 3, headY + 3, 2, 1, C.ink);
    rect(ctx, x - 1, headY + 4, 4, 1, C.ink);
    rect(ctx, x + 3, headY + 3, 2, 1, C.ink);
  }
  outlined(ctx, x - 10, y - 1, 20, 14, C.blue);
  rect(ctx, x - 13, y + 8, 8, 4, C.blue);
  rect(ctx, x + 5, y + 8, 8, 4, C.blue);
  rect(ctx, x - 11, y + 12, 8, 3, C.ink);
  rect(ctx, x + 4, y + 12, 8, 3, C.ink);
  if (stage < 5) {
    rect(ctx, x - 5, headY + 2, 2, 5, C.waterLight);
    rect(ctx, x + 4, headY + 2, 2, 5, C.waterLight);
  }
}

function drawAnimal(ctx: CanvasRenderingContext2D, x: number, y: number, kind: number) {
  const fills = [C.white, C.benchLight, C.yellow, C.otterBrown];
  if (kind === 0) {
    outlined(ctx, x - 6, y - 5, 12, 10, C.cream);
    rect(ctx, x + 4, y - 2, 5, 3, C.yellow);
    rect(ctx, x - 2, y - 2, 2, 2, C.ink);
  } else if (kind === 1) {
    rect(ctx, x - 5, y - 12, 3, 8, C.white);
    rect(ctx, x + 2, y - 12, 3, 8, C.white);
    outlined(ctx, x - 7, y - 5, 14, 10, fills[kind]);
  } else if (kind === 2) {
    outlined(ctx, x - 7, y - 5, 14, 10, fills[kind]);
    rect(ctx, x + 4, y - 3, 4, 2, C.red);
  } else {
    outlined(ctx, x - 8, y - 6, 16, 12, fills[kind]);
    rect(ctx, x - 5, y - 3, 2, 2, C.ink);
    rect(ctx, x + 3, y - 3, 2, 2, C.ink);
  }
}

function drawCat(ctx: CanvasRenderingContext2D, actor: WorldActor, elapsed: number) {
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
  ctx.restore();
}

export function homeApproachPoint(width: number): Point {
  return { x: Math.round(width * 0.72), y: WORLD.height - 84 };
}

export function drawHome(ctx: CanvasRenderingContext2D, actor: WorldActor, elapsed: number, stage: number, catName: string, stitchedCount: number) {
  const width = WORLD.width;
  const tileSize = T.advanced.tileSize;
  const grandmaX = Math.round(width * 0.58);
  const childX = Math.round(width * 0.8);
  ctx.imageSmoothingEnabled = false;
  rect(ctx, 0, 0, width, WORLD.height, C.parkGrass);
  rect(ctx, 0, 0, width, 118, C.yellow);
  rect(ctx, 0, 93, width, 25, C.orange);
  for (let y = 118; y < WORLD.height; y += tileSize) {
    for (let x = 0; x < width; x += tileSize) {
      if ((x / tileSize + y / tileSize) % 2 === 0) rect(ctx, x, y, tileSize, tileSize, C.parkGrassAlt);
      if ((x * 3 + y * 5) % 19 === 0) rect(ctx, x + 6, y + 8, 2, 2, C.green);
    }
  }
  rect(ctx, width - 46, 21, 20, 20, C.cream);
  rect(ctx, 0, 0, width, 4, C.orange);
  const houseX = Math.round(width * 0.48);
  outlined(ctx, houseX - 62, 72, 124, 102, C.stall);
  rect(ctx, houseX - 71, 66, 142, 12, C.stallInterior);
  rect(ctx, houseX - 53, 56, 108, 12, C.stallInterior);
  rect(ctx, houseX - 35, 88, 24, 25, C.waterLight);
  rect(ctx, houseX + 13, 88, 24, 25, C.waterLight);
  rect(ctx, houseX - 4, 130, 24, 44, C.gateDoor);
  rect(ctx, houseX + 12, 151, 3, 3, C.yellow);
  rect(ctx, 0, 190, width, 4, C.fence);
  for (let x = 8; x < width; x += 25) {
    rect(ctx, x, 180, 4, 20, C.fence);
    rect(ctx, x - 3, 179, 10, 4, C.fence);
  }
  const mailboxX = Math.max(24, Math.round(width * 0.22));
  outlined(ctx, mailboxX - 10, 216, 20, 20, C.blue);
  rect(ctx, mailboxX - 7, 221, 14, 3, C.cream);
  rect(ctx, mailboxX - 1, 236, 3, 18, C.fence);
  rect(ctx, mailboxX + 7, 215, 3, 8, C.red);
  rect(ctx, mailboxX + 7, 215, 8, 3, C.red);
  for (let index = 0; index < 7; index += 1) {
    const flowerX = Math.round(width * (0.12 + index * 0.12));
    const flowerY = 351 + (index % 2) * 18;
    rect(ctx, flowerX, flowerY, 3, 10, C.leaf);
    rect(ctx, flowerX - 4, flowerY - 3, 5, 5, index % 2 ? C.pink : C.cream);
    rect(ctx, flowerX + 3, flowerY - 3, 5, 5, index % 2 ? C.pink : C.cream);
  }
  drawGrandma(ctx, grandmaX, 285, stage, catName, stitchedCount);
  drawChild(ctx, childX, 328, stage);
  drawEmptyBowl(ctx, childX - 16, WORLD.height - 33, stage >= 12);
  if (stage >= 8) [0, 1, 2, 3].forEach((kind) => drawAnimal(ctx, Math.round(width * (0.18 + kind * 0.2)), 185, kind));
  if (stage === 2) {
    const pass = (elapsed * 1.5) % 1;
    const pawX = actor.x + (childX - actor.x) * pass;
    ctx.save();
    ctx.globalAlpha = 0.42;
    rect(ctx, pawX - 5, 318, 9, 5, C.cream);
    rect(ctx, pawX - 4, 314, 3, 4, C.cream);
    rect(ctx, pawX + 1, 315, 3, 3, C.cream);
    ctx.restore();
  }
  drawCatShadow(ctx, actor.x, actor.y, T.advanced.shadowHome);
  drawCat(ctx, actor, elapsed);
  if (stage >= 8) {
    ctx.save();
    ctx.globalAlpha = 0.15;
    rect(ctx, 0, 0, width, WORLD.height, C.yellow);
    ctx.restore();
  }
  rect(ctx, 0, WORLD.height - 14, width, 14, C.green);
}
