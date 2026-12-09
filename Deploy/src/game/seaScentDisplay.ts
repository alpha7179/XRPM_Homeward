import { useCallback, useEffect, useState } from 'react';

/* Display modes: browser fullscreen and a portrait (9:16 column) view.
   - Fullscreen uses the Fullscreen API on the whole page (with the webkit prefix). Browsers without it (iPhone Safari) hide the button.
   - Portrait view is a layout choice remembered on this device; while fullscreen, it also asks the device to lock to portrait
     (works on Android Chrome; other browsers ignore the request and the 9:16 column still applies). */

const PORTRAIT_KEY = 'sea-scent-portrait';

type FullscreenDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type FullscreenEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type LockableOrientation = ScreenOrientation & { lock?: (orientation: 'portrait' | 'landscape') => Promise<void> };

function fullscreenElement() {
  const doc = document as FullscreenDoc;
  return document.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function supportsFullscreen() {
  const doc = document as FullscreenDoc;
  return !!(document.fullscreenEnabled || doc.webkitFullscreenEnabled);
}

function readPortrait() {
  try { return window.localStorage.getItem(PORTRAIT_KEY) === '1'; } catch { return false; }
}

function lockPortrait(on: boolean) {
  try {
    const orientation = screen.orientation as LockableOrientation | undefined;
    if (!orientation) return;
    if (on) void orientation.lock?.('portrait')?.catch(() => {});
    else orientation.unlock?.();
  } catch { /* orientation lock is optional */ }
}

export function useDisplayMode() {
  const [portrait, setPortrait] = useState(readPortrait);
  const [fullscreen, setFullscreen] = useState(() => !!fullscreenElement());
  const [canFullscreen] = useState(supportsFullscreen);

  useEffect(() => {
    const sync = () => {
      const active = !!fullscreenElement();
      setFullscreen(active);
      if (!active) lockPortrait(false);
    };
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => { document.removeEventListener('fullscreenchange', sync); document.removeEventListener('webkitfullscreenchange', sync); };
  }, []);

  const toggleFullscreen = useCallback(() => {
    const doc = document as FullscreenDoc;
    if (fullscreenElement()) {
      void (document.exitFullscreen?.() ?? doc.webkitExitFullscreen?.());
      return;
    }
    const root = document.documentElement as FullscreenEl;
    const request = root.requestFullscreen?.({ navigationUI: 'hide' }) ?? root.webkitRequestFullscreen?.();
    void Promise.resolve(request).then(() => { if (readPortrait()) lockPortrait(true); }).catch(() => {});
  }, []);

  // Side effects stay out of the state updater so StrictMode's double invocation cannot repeat them.
  const togglePortrait = useCallback(() => {
    const next = !portrait;
    setPortrait(next);
    try { window.localStorage.setItem(PORTRAIT_KEY, next ? '1' : '0'); } catch { /* storage may be blocked */ }
    if (fullscreenElement()) lockPortrait(next);
  }, [portrait]);

  return { portrait, fullscreen, canFullscreen, toggleFullscreen, togglePortrait };
}
