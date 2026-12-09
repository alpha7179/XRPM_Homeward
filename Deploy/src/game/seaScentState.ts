import Text from '../locales/ko.json';
import { T } from './adventureConfig';
import { AREAS, type Car, type Point } from './seaScentWorld';
import type { NpcId, Tone } from './seaScentDialogue';

export type Quest = 'new' | 'active' | 'ready' | 'done';
export type RouteMemory = { from: number; to: number; tone: Tone; memory: string };
export type Sequence =
  | { kind: 'intro' | 'reunion' | 'sleep'; elapsed: number }
  | { kind: 'meal'; area: number; elapsed: number }
  | { kind: 'opening'; elapsed: number }
  | { kind: 'houseCard' }
  | { kind: 'interlude'; from: number; step: 'card' | 'talk' }
  | { kind: 'chapterCard'; area: number }
  | { kind: 'travel'; from: number; to: number; phase: 'fadeIn' | 'ride' | 'choose' | 'branch' | 'fadeOut'; elapsed: number; tone?: Tone; scene?: string };
export type SaveState = {
  area: number;
  quests: Quest[];
  taken: number[][];
  x: number;
  y: number;
  catName: string;
  ownerMet: boolean;
  finished: boolean;
  traits: Record<Tone, number>;
  clues: number[];
  memories: number[];
  storyMemories: string[];
  routeMemories: RouteMemory[];
  journal: Array<{ npcId: NpcId; text: string; tone: Tone; area: number }>;
  endingTitle: string | null;
  epilogue: string | null;
};
export type Runtime = SaveState & { cars: Car[]; elapsed: number; moving: boolean; facing: number; path: Point[]; toast: string; toastUntil: number; walk: number; side: boolean };

export const SAVE_KEY = 'sea-scent-adventure-v1';

export const newSave = (catName = Text.seaCatNamePlaceholder): SaveState => ({
  area: 0, quests: ['new', 'new', 'new', 'new', 'new'], taken: [[], [], [], [], []],
  x: AREAS[0].start.x, y: AREAS[0].start.y, catName,
  ownerMet: false, finished: false, traits: { kind: 0, brave: 0, playful: 0, curious: 0 },
  clues: [], memories: [], storyMemories: [], routeMemories: [], journal: [], endingTitle: null, epilogue: null,
});

export function hasStoredSave() {
  try { return localStorage.getItem(SAVE_KEY) !== null; } catch { return false; }
}

export function isTone(value: unknown): value is Tone {
  return value === 'kind' || value === 'brave' || value === 'playful' || value === 'curious';
}

export function loadSave(): SaveState {
  try {
    const value = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!value || !Array.isArray(value.quests) || !Array.isArray(value.taken)) return newSave();
    const base = newSave();
    const area = Math.max(0, Math.min(AREAS.length - 1, Number(value.area) || 0));
    const quests = AREAS.map((_, index): Quest => ['new', 'active', 'ready', 'done'].includes(value.quests[index]) ? value.quests[index] : 'new');
    const taken = AREAS.map((_, index) => Array.isArray(value.taken[index]) ? [...new Set(value.taken[index].map(Number).filter((item: number) => item >= 0 && item < 3))] : []);
    const traits = { ...base.traits };
    if (value.traits && typeof value.traits === 'object') Object.keys(traits).forEach((key) => {
      if (Number.isFinite(value.traits[key])) traits[key as Tone] = Math.max(0, Number(value.traits[key]));
    });
    const clues = Array.isArray(value.clues) ? [...new Set(value.clues.map(Number).filter((id: number) => id >= 0 && id < AREAS.length))] : quests.flatMap((quest, index) => quest === 'done' ? [index] : []);
    const memories = Array.isArray(value.memories) ? [...new Set(value.memories.map(Number).filter((id: number) => id >= 0 && id < AREAS.length))] : [];
    const storyMemories = Array.isArray(value.storyMemories) ? value.storyMemories.filter((memory: unknown): memory is string => typeof memory === 'string') : [];
    const routeMemories = Array.isArray(value.routeMemories) ? value.routeMemories.filter((entry: any) => Number.isInteger(entry.from) && entry.from >= 0 && entry.from < AREAS.length - 1 && entry.to === entry.from + 1 && isTone(entry.tone) && typeof entry.memory === 'string') : [];
    const journal = Array.isArray(value.journal) ? value.journal.filter((entry: any) => AREAS[entry.area] && ['gugu', 'mongsil', 'chizu', 'kkwak', 'kkiruk', 'suah', 'stray', 'dog', 'mole', 'otter', 'route'].includes(entry.npcId) && isTone(entry.tone) && typeof entry.text === 'string').slice(-80) : [];
    return {
      ...base, ...value, area, quests, taken, traits, clues, memories, storyMemories, routeMemories, journal,
      catName: typeof value.catName === 'string' ? value.catName.slice(0, T.advanced.seaCatNameMaxLength) : base.catName,
    };
  } catch {
    return newSave();
  }
}
