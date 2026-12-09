import { T } from './adventureConfig';
import { visibleEdges } from './minigames/pixel';
import { SEA_H as H, SEA_W as W } from './seaScentWorld';

/* Game feel shared by the explore scenes and the minigames, in authored world coordinates (180×320, drawn
   after the world translate): screen shake, particles (tap ripple, dust, sparkles, sweat, hearts, speed lines,
   drifting petals / fireflies), floating callout text, the cat's squash / breathing / blink, and per-place lighting. */

type Particle = {
  type: 'ripple' | 'circle' | 'sparkle' | 'leaf' | 'firefly' | 'heart' | 'line';
  x: number; y: number; vx: number; vy: number; alpha: number; decay: number; color: string;
  size?: number; r?: number; maxR?: number; rot?: number; wobble?: number; phase?: number; maxAlpha?: number; len?: number;
};
type Float = { x: number; y: number; text: string; color: string; scale: number; alpha: number; life: number };

// Internal constants: effects were tuned per 60 fps frame; FRAME converts seconds to those frames.
const FRAME = 60;
const SHAKE_PX = 7;
const BLINK_EVERY = 3.2;
const BLINK_LENGTH = 0.15;

let trauma = 0;
const offset = { x: 0, y: 0 };
const particles: Particle[] = [];
const floats: Float[] = [];
let squashX = 1; let squashY = 1;
let blinkTimer = 0;
let blinking = false;

export function shake(amount: number) { trauma = Math.min(1, trauma + amount * T.seaFx.shake); }
export function shakeOffset() { return trauma > 0.01 ? { x: Math.round(offset.x), y: Math.round(offset.y) } : { x: 0, y: 0 }; }
export function clearEffects() { particles.length = 0; floats.length = 0; trauma = 0; }

export function ripple(x: number, y: number, color = '#5effb1') { particles.push({ type: 'ripple', x, y, vx: 0, vy: 0, r: 2, maxR: 13, color, alpha: 0.9, decay: 0.055 }); }

export function dust(x: number, y: number, count = 3) {
  for (let i = 0; i < count; i += 1) particles.push({
    type: 'circle', x: x + (Math.random() * 6 - 3), y: y + (Math.random() * 3 - 1), vx: Math.random() * 1.4 - 0.7, vy: -(Math.random() * 0.7 + 0.25),
    size: Math.random() * 1.8 + 1.2, color: '#dfd3c3', alpha: 0.78, decay: 0.038 + Math.random() * 0.02,
  });
}

export function sparkles(x: number, y: number, color = '#ffcf3d', count = 10) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2; const speed = Math.random() * 2.4 + 0.8;
    particles.push({ type: 'sparkle', x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 0.7, size: Math.random() * 2.2 + 1.5, color, alpha: 1, decay: 0.026 + Math.random() * 0.018, rot: Math.random() * Math.PI });
  }
}

export function sweat(x: number, y: number) {
  for (let i = 0; i < 4; i += 1) particles.push({ type: 'circle', x: x + (Math.random() * 6 - 3), y: y - 6, vx: Math.random() * 1.8 - 0.9, vy: -(Math.random() * 1.6 + 0.6), size: 1.6, color: '#63d2ff', alpha: 0.95, decay: 0.042 });
}

export function hearts(x: number, y: number) {
  for (let i = 0; i < 4; i += 1) particles.push({ type: 'heart', x: x + (Math.random() * 10 - 5), y: y - 6, vx: Math.random() * 0.6 - 0.3, vy: -(Math.random() * 1.1 + 0.7), size: 3.5, color: '#ff6b8b', alpha: 1, decay: 0.022 });
}

// Speed lines along the alley walls while running fast.
export function speedLines() {
  for (let i = 0; i < 2; i += 1) particles.push({ type: 'line', x: Math.random() < 0.5 ? 4 + Math.random() * 28 : 148 + Math.random() * 28, y: -20, vx: 0, vy: Math.random() * 7 + 11, len: Math.random() * 16 + 10, color: 'rgba(255,255,255,0.38)', alpha: 0.6, decay: 0.07 });
}

// Petals (park), sunflower petals (field) and sea spray (village) drift down; fireflies glow at night and dusk.
function ambient(area: number, dt: number) {
  if (!T.seaFx.ambientParticles) return;
  const chance = dt * FRAME;
  const { x0, x1, y0, y1 } = visibleEdges();
  if ((area === 1 || area === 3 || area === 4) && Math.random() < 0.07 * chance * (x1 - x0) / W) {
    const colors = area === 1 ? ['#ff9eb5', '#ffd1dc', '#98d868'] : area === 3 ? ['#ffcf3d', '#ffa847', '#8fcb52'] : ['#d8f4ff', '#ffffff'];
    particles.push({ type: 'leaf', x: x0 + Math.random() * (x1 - x0 + 10) - 10, y: y0 - 8, vx: Math.random() * 0.6 + 0.25, vy: Math.random() * 0.7 + 0.45, size: Math.random() * 1.5 + 1.5, color: colors[Math.floor(Math.random() * colors.length)], alpha: 0.85, decay: 0.0025 * (H / Math.max(H, y1 - y0)), wobble: Math.random() * 10 });
  }
  if ((area === 0 || area === 2) && particles.filter((p) => p.type === 'firefly').length < 10 * (x1 - x0) / W && Math.random() < 0.06 * chance) {
    const maxAlpha = 0.75 + Math.random() * 0.25;
    particles.push({ type: 'firefly', x: x0 + Math.random() * (x1 - x0), y: Math.random() * 270 + 25, vx: Math.random() * 0.3 - 0.15, vy: Math.random() * 0.3 - 0.15, size: 1.4, color: area === 0 ? '#ffe066' : '#ffb86c', alpha: 0.2, maxAlpha, phase: Math.random() * Math.PI * 2, decay: 0.002 });
  }
}

export function floatText(x: number, y: number, text: string, color = '#fff', scale = 1) { floats.push({ x, y, text, color, scale, alpha: 1, life: 1 }); }

export function squash(sx: number, sy: number) { squashX = sx; squashY = sy; }
// The cat's body sits 1px lower on landing / after a squash (head squashes into the body).
export function isSquashed() { return squashY < 0.93; }
export function isBlinking() { return blinking; }

// One update per frame; `area` (explore only) drives the drifting ambient particles.
export function updateEffects(dt: number, area: number | null) {
  const f = dt * FRAME;
  if (trauma > 0) {
    trauma = Math.max(0, trauma - dt * 2.8);
    const p = trauma * trauma;
    offset.x = (Math.random() * 2 - 1) * p * SHAKE_PX; offset.y = (Math.random() * 2 - 1) * p * SHAKE_PX;
  } else { offset.x = 0; offset.y = 0; }
  if (area !== null) ambient(area, dt);
  const { x0, x1, y1 } = visibleEdges();
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.x += p.vx * f; p.y += p.vy * f;
    if (p.type === 'ripple') { p.r! += (p.maxR! - p.r!) * Math.min(1, 0.22 * f); p.alpha -= p.decay * f; }
    else if (p.type === 'leaf') { p.wobble! += 0.06 * f; p.x += Math.sin(p.wobble!) * 0.45 * f; p.alpha -= p.decay * f; }
    else if (p.type === 'firefly') { p.phase! += 0.05 * f; p.alpha = Math.max(0, Math.sin(p.phase!) * p.maxAlpha!); if (p.phase! > Math.PI * 4) p.alpha = 0; }
    else p.alpha -= p.decay * f;
    if (p.alpha <= 0 || p.y > y1 + 20 || p.x < x0 - 25 || p.x > x1 + 25) particles.splice(i, 1);
  }
  for (let i = floats.length - 1; i >= 0; i -= 1) {
    const fl = floats[i];
    fl.y -= 0.9 * f; fl.life -= dt * 1.35; fl.alpha = Math.max(0, Math.min(1, fl.life * 1.5));
    if (fl.life <= 0) floats.splice(i, 1);
  }
  squashX += (1 - squashX) * Math.min(1, 0.2 * f); squashY += (1 - squashY) * Math.min(1, 0.2 * f);
  blinkTimer += dt;
  blinking = blinkTimer > BLINK_EVERY;
  if (blinkTimer > BLINK_EVERY + BLINK_LENGTH) blinkTimer = 0;
}

export function drawEffects(g: CanvasRenderingContext2D) {
  for (const p of particles) {
    g.save();
    g.globalAlpha = Math.max(0, Math.min(1, p.alpha));
    if (p.type === 'ripple') { g.strokeStyle = p.color; g.lineWidth = 1.2; g.beginPath(); g.ellipse(p.x, p.y, p.r!, p.r! * 0.55, 0, 0, Math.PI * 2); g.stroke(); }
    else if (p.type === 'circle') { g.fillStyle = p.color; g.beginPath(); g.arc(p.x, p.y, p.size!, 0, Math.PI * 2); g.fill(); }
    else if (p.type === 'sparkle') { g.fillStyle = p.color; g.translate(p.x, p.y); g.rotate(p.rot ?? 0); g.fillRect(-p.size!, -0.6, p.size! * 2, 1.2); g.fillRect(-0.6, -p.size!, 1.2, p.size! * 2); }
    else if (p.type === 'leaf') { g.fillStyle = p.color; g.beginPath(); g.ellipse(p.x, p.y, p.size!, p.size! * 0.55, p.wobble!, 0, Math.PI * 2); g.fill(); }
    else if (p.type === 'firefly') {
      g.fillStyle = p.color; g.beginPath(); g.arc(p.x, p.y, p.size!, 0, Math.PI * 2); g.fill();
      g.globalAlpha = p.alpha * 0.35; g.beginPath(); g.arc(p.x, p.y, p.size! * 2.8, 0, Math.PI * 2); g.fill();
    } else if (p.type === 'heart') {
      g.fillStyle = p.color; g.translate(p.x, p.y); g.beginPath(); g.moveTo(0, 0);
      g.bezierCurveTo(-2, -3, -4, 0, 0, 3); g.bezierCurveTo(4, 0, 2, -3, 0, 0); g.fill();
    } else { g.strokeStyle = p.color; g.lineWidth = 1; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x, p.y + p.len!); g.stroke(); }
    g.restore();
  }
  for (const fl of floats) {
    g.save();
    g.globalAlpha = fl.alpha;
    g.font = `bold ${Math.round(8 * fl.scale)}px 'Jua', 'Malgun Gothic', sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.strokeStyle = '#2b2140'; g.lineWidth = 2.5; g.lineJoin = 'round';
    g.strokeText(fl.text, Math.round(fl.x), Math.round(fl.y));
    g.fillStyle = fl.color; g.fillText(fl.text, Math.round(fl.x), Math.round(fl.y));
    g.restore();
  }
}

// Place lighting over the explore scene: street-lamp glow, morning sun, dusk wash, the lighthouse beam.
export function drawLighting(g: CanvasRenderingContext2D, area: number, t: number) {
  if (!T.seaFx.lighting) return;
  const { x0, x1, y0, y1 } = visibleEdges();
  g.save();
  if (area === 0) {
    for (const [lx, ly] of [[22, 92], [158, 92], [22, 232], [158, 232], [132, 120]]) {
      const glow = g.createRadialGradient(lx, ly, 2, lx, ly, 34);
      glow.addColorStop(0, 'rgba(255, 235, 150, 0.26)'); glow.addColorStop(0.5, 'rgba(255, 200, 100, 0.09)'); glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = glow; g.beginPath(); g.arc(lx, ly, 34, 0, Math.PI * 2); g.fill();
    }
  } else if (area === 1) {
    const sun = g.createLinearGradient(x0, y0, x0 + (x1 - x0), y0 + (x1 - x0));
    sun.addColorStop(0, 'rgba(255, 255, 210, 0.14)'); sun.addColorStop(0.6, 'rgba(255, 245, 180, 0.04)'); sun.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = sun; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  } else if (area === 2) {
    const dusk = g.createLinearGradient(0, y0, 0, y1);
    dusk.addColorStop(0, 'rgba(255, 130, 80, 0.14)'); dusk.addColorStop(0.5, 'rgba(220, 90, 120, 0.1)'); dusk.addColorStop(1, 'rgba(60, 30, 90, 0.14)');
    g.fillStyle = dusk; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  } else if (area === 4) {
    const angle = Math.sin(t * 0.9) * 0.55 + 0.4;
    g.translate(117, 24); g.rotate(angle);
    const beam = g.createRadialGradient(0, 0, 3, 70, 0, 85);
    beam.addColorStop(0, 'rgba(255, 252, 190, 0.38)'); beam.addColorStop(0.6, 'rgba(255, 252, 160, 0.12)'); beam.addColorStop(1, 'rgba(255, 252, 120, 0)');
    g.fillStyle = beam; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 85, -0.26, 0.26); g.closePath(); g.fill();
  }
  g.restore();
}
