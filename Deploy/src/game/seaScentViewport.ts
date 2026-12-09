import { useEffect, useRef, useState } from 'react';
import { BASE_H, BASE_W } from './seaScentWorld';
import { T } from './adventureConfig';

export const BASE_WIDTH = BASE_W;
export const BASE_HEIGHT = BASE_H;

export type ViewportLayout = {
  width: number;
  height: number;
  scale: number;
  logicalW: number;
  logicalH: number;
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
  frameLogicalX: number;
  frameLogicalY: number;
  frameLogicalW: number;
  frameLogicalH: number;
  offX: number;
  offY: number;
  uiScale: number;
  uiOffsetX: number;
  uiOffsetY: number;
};

export function createViewportLayout(width: number, height: number): ViewportLayout {
  const viewportW = Math.max(1, width);
  const viewportH = Math.max(1, height);
  const frameW = viewportW;
  const frameH = viewportH;
  const frameX = 0;
  const frameY = 0;
  const scale = Math.min(viewportW / BASE_WIDTH, viewportH / BASE_HEIGHT);
  const logicalW = Math.ceil(viewportW / scale);
  const logicalH = Math.ceil(viewportH / scale);
  const logicalFrameX = Math.floor(frameX / scale);
  const logicalFrameY = Math.floor(frameY / scale);
  const logicalFrameW = Math.ceil(frameW / scale);
  const logicalFrameH = Math.ceil(frameH / scale);
  const offX = (logicalW - BASE_WIDTH) / 2;
  const offY = (logicalH - BASE_HEIGHT) / 2;
  // Keep UI proportional to the canvas scale, bounded for readability and capped-width panels.
  const uiScale = Math.min(T.advanced.seaUiMaxScale, Math.max(T.advanced.seaUiMinScale, scale / T.advanced.seaUiReferenceScale));
  const uiOffsetX = 0;
  const uiOffsetY = 0;
  return { width: viewportW, height: viewportH, scale, logicalW, logicalH, frameX, frameY, frameW, frameH, frameLogicalX: logicalFrameX, frameLogicalY: logicalFrameY, frameLogicalW: logicalFrameW, frameLogicalH: logicalFrameH, offX, offY, uiScale, uiOffsetX, uiOffsetY };
}

function sameLayout(a: ViewportLayout, b: ViewportLayout) {
  return a.width === b.width && a.height === b.height && a.scale === b.scale && a.logicalW === b.logicalW && a.logicalH === b.logicalH && a.offX === b.offX && a.offY === b.offY && a.uiScale === b.uiScale;
}

// Portrait mode keeps the stage a centered 9:16 column (never wider than the viewport); otherwise it fills the viewport.
export function measureStage(portrait: boolean) {
  const viewport = window.visualViewport;
  const viewW = viewport?.width ?? window.innerWidth;
  const viewH = viewport?.height ?? window.innerHeight;
  const width = portrait ? Math.min(viewW, Math.floor(viewH * T.advanced.seaPortraitAspect)) : viewW;
  return createViewportLayout(width, viewH);
}

export function useResponsiveCanvasLayout(portrait = false) {
  const portraitRef = useRef(portrait);
  portraitRef.current = portrait;
  const [layout, setLayout] = useState(() => measureStage(portrait));
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  useEffect(() => {
    const measure = () => measureStage(portraitRef.current);
    const update = () => {
      const next = measure();
      setLayout((previous) => sameLayout(previous, next) ? previous : next);
    };
    const viewport = window.visualViewport;
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    update();
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
    };
  }, [portrait]);

  return { layout, layoutRef };
}
