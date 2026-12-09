import type { PointerEvent } from 'react';
import type { MutableRefObject } from 'react';
import type { Point } from './marketWorld';
import type { Run, Target } from './gameTypes';
import { targetAtPoint, targetIsUnlocked } from './navigation';

export function moveToCanvasTap(event: PointerEvent<HTMLCanvasElement>, run: Run, setDestination: (x: number, y: number, target?: Target, allowDetection?: boolean) => void) {
  const canvas = event.currentTarget;
  const box = canvas.getBoundingClientRect();
  const x = (event.clientX - box.left) * (canvas.width / box.width);
  const y = (event.clientY - box.top) * (canvas.height / box.height);
  const target = targetAtPoint(run, x, y);
  const allowedTarget = targetIsUnlocked(run, target) ? target : null;
  setDestination(x, y, allowedTarget ?? undefined, Boolean(allowedTarget));
}

export function bindJoystick(keysRef: MutableRefObject<Point>) {
  const update = (event: PointerEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - (box.left + box.width / 2)) / (box.width / 2);
    const y = (event.clientY - (box.top + box.height / 2)) / (box.height / 2);
    const magnitude = Math.hypot(x, y) || 1;
    keysRef.current = { x: x / magnitude, y: y / magnitude };
  };
  return {
    start: (event: PointerEvent<HTMLButtonElement>) => { event.currentTarget.setPointerCapture(event.pointerId); update(event); },
    move: (event: PointerEvent<HTMLButtonElement>) => { if (event.buttons) update(event); },
    end: () => { keysRef.current = { x: 0, y: 0 }; },
  };
}
