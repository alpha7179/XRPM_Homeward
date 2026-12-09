import { T, WORLD } from './adventureConfig';

export function drawCatShadow(ctx: CanvasRenderingContext2D, x: number, y: number, opacity: number) {
  if (opacity <= 0) return;
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.fillStyle = WORLD.colors.ink;
  ctx.beginPath();
  ctx.ellipse(Math.round(x), Math.round(y + 8), 8, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawEmptyBowl(ctx: CanvasRenderingContext2D, x: number, y: number, filled = false) {
  const size = T.advanced.emptyBowlSize;
  const left = x - size / 2;
  ctx.fillStyle = WORLD.colors.ink;
  ctx.fillRect(left - 1, y - 2, size + 2, Math.max(5, Math.round(size * 0.45)));
  ctx.fillStyle = WORLD.colors.cream;
  ctx.fillRect(left, y - 1, size, Math.max(3, Math.round(size * 0.3)));
  ctx.fillStyle = filled ? WORLD.colors.orange : WORLD.colors.white;
  if (filled) ctx.fillRect(left + 2, y - 3, size - 4, 2);
  ctx.fillStyle = WORLD.colors.ink;
  ctx.fillRect(left + 2, y + 3, size - 4, 1);
}
