import type { Fx } from './pixel';

export type Dir = 'u' | 'd' | 'l' | 'r';
export type WorldPoint = { x: number; y: number };
export type InputMode = 'keys' | 'touch';
export type StageSfx = { text: string; size: 'big' | 'small' | 'whisper'; y: number };
export type StageMeter = { label: string; frac: number; color: string };
export type StageTag = { label: string; on: boolean; color?: string };
export type StageHud = { chapter: string; stat: string; quest: string; meters: StageMeter[]; tags: StageTag[] };
export type StageText = { title: string; tutorial: string; ctrlKeys: string; ctrlTouch: string; chipKeys: string; chipTouch: string };

// What a stage can ask of the game while it runs.
export type StageApi = {
  catName: string;
  fx: Fx;
  toast: (message: string) => void;
  finish: (win: boolean, message: string) => void;
  // Pause-the-stage interactions: a card the player taps away, and a question with button answers (resolves to the option index).
  card: (title: string, text: string) => Promise<void>;
  ask: (label: string, question: string, options: string[]) => Promise<number>;
};

export interface Stage {
  text: StageText;
  pad?: 'hide' | 'puz' | 'walk';
  over: boolean;
  hold: Record<string, boolean>;
  start(api: StageApi): void;
  update(dt: number, t: number): void;
  draw(g: CanvasRenderingContext2D, t: number): StageSfx | null;
  hud(): StageHud;
  onSwipe?(dir: Dir): void;
  onTap?(p: WorldPoint): void;
  onDown?(p: WorldPoint): void;
  onDrag?(p: WorldPoint): void;
  onUp?(p: WorldPoint): void;
  onSpace?(): void;
  onGo?(): void;
  onReset?(): void;
  onHint?(): void;
  // Labels for the puzzle buttons (hint / go); null hides that button.
  padLabels?(keys: boolean): { hint: string | null; go: string | null };
}
