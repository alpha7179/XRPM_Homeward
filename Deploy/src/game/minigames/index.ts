import type { DialogueCompletion, DialogueKey, StoryNpcId } from '../seaScentDialogue';
import Text from '../../locales/ko.json';
import { createFerryStage, drawRiverside } from './stageFerry';
import { createFishStage } from './stageFish';
import { createLockStage, drawSewer } from './stageLock';
import { createHideStage } from './stageHide';
import { createHomeStage } from './stageHome';
import { createRaceStage } from './stageRace';
import { createRoadStage } from './stageRoad';
import type { Stage } from './types';

// Each chapter's challenge: an optional chat before the match, the stage, and what follows a win
// (an optional cutscene, then a talk that ends with the given completion). Without `after`, the chapter NPC's reward talk follows.
export type ChapterChallenge = {
  create: () => Stage;
  before?: { npc: StoryNpcId; flow: DialogueKey[] };
  after?: { cutscene?: 'meal'; npc: StoryNpcId; flow: DialogueKey[]; completion: DialogueCompletion };
};

const CHALLENGES: Partial<Record<number, ChapterChallenge>> = {
  0: { create: createRoadStage },
  1: { create: createRaceStage, before: { npc: 'stray', flow: ['raceOpen', 'raceGo'] } },
  2: { create: createFishStage, before: { npc: 'stray', flow: ['fishOpen', 'fishGo'] }, after: { cutscene: 'meal', npc: 'stray', flow: ['mealBye'], completion: 'postStage' } },
  3: { create: createHideStage, before: { npc: 'dog', flow: ['dogMeet'] } },
  4: { create: createHomeStage, after: { npc: 'kkiruk', flow: ['clear'], completion: 'reward' } },
};

export function chapterChallenge(area: number) {
  return CHALLENGES[area] ?? null;
}

export function chapterStage(area: number) {
  return CHALLENGES[area]?.create ?? null;
}

// Puzzle interludes played on the way to the next chapter: a title card, a talk, the puzzle, a closing talk.
export type Interlude = {
  create: () => Stage; npc: StoryNpcId; intro: DialogueKey[]; outro: DialogueKey[];
  title: string; text: string; background: (g: CanvasRenderingContext2D, t: number) => void;
};

const INTERLUDES: Partial<Record<number, Interlude>> = {
  0: { create: createLockStage, npc: 'mole', intro: ['sewerIntro'], outro: ['sewerOutro'], title: Text.seaInterSewerTitle, text: Text.seaInterSewer, background: (g, t) => drawSewer(g, t, true) },
  3: { create: createFerryStage, npc: 'otter', intro: ['riverIntro'], outro: ['riverOutro'], title: Text.seaInterRiverTitle, text: Text.seaInterRiver, background: (g, t) => drawRiverside(g, t, true) },
};

// The interlude played when leaving chapter `area`, if any.
export function interludeAfter(area: number) {
  return INTERLUDES[area] ?? null;
}

export type { Stage } from './types';
