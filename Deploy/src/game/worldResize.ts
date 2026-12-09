import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { resizeWorldWidth, WORLD } from './adventureConfig';
import type { Cart, Point, WorldActor } from './marketWorld';
import type { Run } from './gameTypes';
import { STORAGE_KEY } from './runState';

type ResizeRefs = {
  actorRef: MutableRefObject<WorldActor>;
  cartsRef: MutableRefObject<Cart[]>;
  pathRef: MutableRefObject<Point[]>;
  runRef: MutableRefObject<Run>;
  setRun: Dispatch<SetStateAction<Run>>;
  setCanvasWidth: Dispatch<SetStateAction<number>>;
};

export function observeWorldWidth(frame: HTMLElement, refs: ResizeRefs) {
  const fitWorld = () => {
    const cssHeight = Math.max(1, Math.min(window.innerHeight <= 710 ? 340 : WORLD.height, window.innerHeight - 320));
    const logicalWidth = Math.max(240, Math.round(frame.clientWidth * WORLD.height / cssHeight));
    const scale = resizeWorldWidth(logicalWidth);
    if (scale !== 1) {
      refs.actorRef.current.x = Math.round(refs.actorRef.current.x * scale);
      refs.cartsRef.current.forEach((cart) => { cart.x *= scale; });
      refs.pathRef.current = refs.pathRef.current.map((point) => ({ ...point, x: point.x * scale }));
      const next = {
        ...refs.runRef.current,
        worldWidth: WORLD.width,
        x: refs.actorRef.current.x,
        droppedFish: refs.runRef.current.droppedFish.map((fish) => ({ ...fish, x: fish.x * scale })),
        droppedLunches: refs.runRef.current.droppedLunches.map((lunch) => ({ ...lunch, x: lunch.x * scale })),
      };
      refs.runRef.current = next;
      refs.setRun(next);
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* optional */ }
    }
    refs.setCanvasWidth(WORLD.width);
  };
  const observer = new ResizeObserver(fitWorld);
  observer.observe(frame);
  window.addEventListener('resize', fitWorld);
  fitWorld();
  return () => {
    observer.disconnect();
    window.removeEventListener('resize', fitWorld);
  };
}
