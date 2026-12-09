import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import Text from '../locales/ko.json';
import { T } from './adventureConfig';
import { AREAS, findRoute, makeCars, npcPoint, type Point } from './seaScentWorld';
import { afterLines, againLines, splitSpeaker, ENDING_FLOW, getLine, itemName, MEET_FLOW, npcName, REWARD_FLOW, type DialogueChoice, type DialogueCompletion, type DialogueKey, type DialogueView, type StoryNpcId, type Tone } from './seaScentDialogue';
import { SeaChapterCard, SeaCutsceneOverlay, SeaDialogueOverlay, SeaEndingOverlay, SeaHud, SeaJournalOverlay, SeaTitleOverlay, SeaTravelChoiceOverlay } from './SeaScentStoryUI';
import { hasStoredSave, loadSave, newSave, SAVE_KEY, type Runtime, type SaveState, type Sequence } from './seaScentState';
import { useSeaScentRuntime } from './useSeaScentRuntime';
import { TRAVEL, type TravelOption } from './seaScentTravel';
import { useResponsiveCanvasLayout } from './seaScentViewport';
import { useDisplayMode } from './seaScentDisplay';
import { chapterChallenge, chapterStage, interludeAfter } from './minigames';
import { Fx, setPixelEdges } from './minigames/pixel';
import type { Dir, InputMode, Stage, StageApi, StageSfx, WorldPoint } from './minigames/types';
import { ensureAudio, isMuted, playMusic, sfx, toggleMute, type TrackName } from './seaAudio';
import { floatText, hearts, ripple, shake } from './seaJuice';
import { SeaStageOverlay, type PadKey, type StageAsk, type StageCard, type StageView } from './SeaStageOverlay';
import './SeaScentGame.css';

const DebugPanel = (window as any).DebugPanel;

/* TUNABLES CONTRACT — read before editing this file.
   1. Every gameplay/UI constant lives in adventureConfig.ts under DebugPanel.define.
   2. Tuning changes edit schema defaults only; never inline gameplay constants.
   3. The panel is platform-injected; never add a local panel copy or script tag.
   4. New tunable values belong in the existing schema before they are used here. */

// Background music: one theme per place, minigame, puzzle and story scene.
const CHAPTER_STAGE_MUSIC: TrackName[] = ['road', 'race', 'market', 'stealth', 'home'];
const INTERLUDE_MUSIC: Partial<Record<number, TrackName>> = { 0: 'sewer', 3: 'river' };

const STAGE_KEYS: Record<string, Dir> = { arrowleft: 'l', arrowright: 'r', arrowup: 'u', arrowdown: 'd', a: 'l', d: 'r', w: 'u', s: 'd' };

function nearNpc(runtime: Runtime) {
  const point = npcPoint(runtime.area, runtime.area === 4 && runtime.quests[4] === 'done');
  return Math.hypot(runtime.x - point.x, runtime.y - point.y) <= T.seaPlayer.talkRadius;
}

function dialogueView(npcId: StoryNpcId, areaIndex: number, flow: DialogueKey[], completion: DialogueCompletion, catName: string, remaining?: number): DialogueView {
  const key = flow[0];
  const data = getLine(npcId, key, null, flow.length > 1, null, catName, remaining);
  const first = splitSpeaker(data.lines[0] ?? '');
  return { npcId, areaIndex, flow, index: 0, lines: data.lines, lineIndex: 0, line: first.line, speaker: first.speaker, emotion: data.emotion, phase: 'typing', typed: 0, choices: data.choices, afterChoice: false, said: null, react: null, memory: data.memory, storyTitle: data.storyTitle, epilogue: data.epilogue, completion };
}

function canChoose(dialogue: DialogueView) {
  return !dialogue.afterChoice && dialogue.lineIndex >= dialogue.lines.length - 1 && dialogue.choices.length > 0;
}

function quickDialogueView(npcId: StoryNpcId, areaIndex: number, key: DialogueKey, lines: string[], emotion: DialogueView['emotion'], completion: DialogueCompletion = 'none'): DialogueView {
  const first = splitSpeaker(lines[0] ?? '');
  return { npcId, areaIndex, flow: [key], index: 0, lines, lineIndex: 0, line: first.line, speaker: first.speaker, emotion, phase: 'typing', typed: 0, choices: [], afterChoice: false, said: null, react: null, memory: null, storyTitle: null, epilogue: null, completion };
}

// A chapter challenge in progress: the stage, its card/play phase and the latest HUD snapshot.
export type ActiveStage = { stage: Stage; area: number; onWin: (() => void) | null; phase: StageView['phase']; card: StageCard | null; ask: StageAsk | null; resolveCard: (() => void) | null; resolveAsk: ((index: number) => void) | null; fx: Fx; clock: number; sfx: StageSfx | null; win: boolean; api: StageApi };

// Internal constants: pointer gesture thresholds for minigames.
const SWIPE_MS = 700;
const SWIPE_MIN_PX = 18;
const DRAG_START_PX = 10;
const STAGE_PREFIX = /^STAGE \d+ · /;

export default function SeaScentGame() {
  const [state, setState] = useState<SaveState>(loadSave);
  const [titleCatName, setTitleCatName] = useState(state.catName);
  const [hasSave, setHasSave] = useState(hasStoredSave);
  const [screen, setScreen] = useState<'title' | 'explore' | 'ending'>('title');
  const [sequence, setSequence] = useState<Sequence | null>(null);
  const [dialogue, setDialogue] = useState<DialogueView | null>(null);
  const [journalOpen, setJournalOpen] = useState(false);
  const [nearby, setNearby] = useState(false);
  const [stageView, setStageView] = useState<StageView | null>(null);
  const [muted, setMuted] = useState(isMuted);
  const [inputMode, setInputMode] = useState<InputMode>(() => (window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'keys'));
  const stageRef = useRef<ActiveStage | null>(null);
  const pointerRef = useRef<{ sx: number; sy: number; t: number; drag: boolean; id: number } | null>(null);
  const { portrait, fullscreen, canFullscreen, toggleFullscreen, togglePortrait } = useDisplayMode();
  const { layout, layoutRef } = useResponsiveCanvasLayout(portrait);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runtimeRef = useRef<Runtime>({ ...state, cars: makeCars(), elapsed: 0, moving: false, facing: 1, path: [], toast: '', toastUntil: 0, walk: 0, side: false });
  const stateRef = useRef(state);
  const screenRef = useRef<'title' | 'explore' | 'ending'>('title');
  const sequenceRef = useRef<Sequence | null>(null);
  const dialogueRef = useRef<DialogueView | null>(null);
  const journalRef = useRef(false);
  const inputLockedRef = useRef(true);
  const dialogueTimeRef = useRef(0);
  const talkActionRef = useRef<() => void>(() => undefined);
  const advanceDialogueRef = useRef<() => void>(() => undefined);
  const openJournalRef = useRef<() => void>(() => undefined);
  const closeJournalRef = useRef<() => void>(() => undefined);
  const keysRef = useRef({ x: 0, y: 0 });
  const heldKeysRef = useRef(new Set<string>());
  stateRef.current = state;

  const showScreen = useCallback((next: 'title' | 'explore' | 'ending') => {
    screenRef.current = next;
    inputLockedRef.current = next !== 'explore';
    setNearby(false);
    setScreen(next);
  }, []);

  const updateDialogue = useCallback((next: DialogueView | null) => {
    const previous = dialogueRef.current;
    if (next && next.phase === 'typing' && next.typed === 0 && (!previous || previous.line !== next.line || previous.speaker !== next.speaker)) {
      sfx.click();
      if (next.speaker === 'cat' && Math.random() < 0.45) sfx.meow(next.emotion === 'happy');
    }
    dialogueRef.current = next;
    setDialogue(next);
  }, []);

  const updateSequence = useCallback((next: Sequence | null) => {
    sequenceRef.current = next;
    setSequence(next);
  }, []);

  const save = useCallback((next: SaveState) => {
    stateRef.current = next;
    Object.assign(runtimeRef.current, next);
    setState(next);
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(next)); setHasSave(true); } catch { /* Keep the current run playable without storage. */ }
  }, []);

  const toast = useCallback((message: string) => {
    runtimeRef.current.toast = message;
    runtimeRef.current.toastUntil = performance.now() + T.advanced.seaToastMs;
  }, []);

  const beginSequence = useCallback((next: Sequence) => {
    inputLockedRef.current = true;
    keysRef.current = { x: 0, y: 0 };
    runtimeRef.current.path = [];
    runtimeRef.current.moving = false;
    updateSequence(next);
  }, [updateSequence]);

  const finishSleepCutscene = useCallback(() => {
    save({ ...stateRef.current, finished: true });
    updateSequence(null);
    showScreen('ending');
  }, [save, showScreen, updateSequence]);

  const beginDialogue = useCallback((npcId: StoryNpcId, areaIndex: number, flow: DialogueKey[], completion: DialogueCompletion, remaining?: number) => {
    const runtime = runtimeRef.current;
    runtime.path = [];
    runtime.moving = false;
    dialogueTimeRef.current = 0;
    inputLockedRef.current = true;
    setNearby(false);
    updateDialogue(dialogueView(npcId, areaIndex, flow, completion, runtime.catName, remaining));
  }, [updateDialogue]);

  const beginQuickDialogue = useCallback((npcId: StoryNpcId, areaIndex: number, key: DialogueKey, lines: string[], emotion: DialogueView['emotion'], completion: DialogueCompletion = 'none') => {
    const runtime = runtimeRef.current;
    runtime.path = [];
    runtime.moving = false;
    dialogueTimeRef.current = 0;
    inputLockedRef.current = true;
    setNearby(false);
    updateDialogue(quickDialogueView(npcId, areaIndex, key, lines, emotion, completion));
  }, [updateDialogue]);

  const publishStage = useCallback(() => {
    const active = stageRef.current;
    setStageView(active ? { phase: active.phase, card: active.card, ask: active.ask, pad: active.stage.pad ?? null, hud: active.stage.hud(), sfx: active.sfx, text: active.stage.text } : null);
  }, []);

  const startStage = useCallback((area: number, create: (() => Stage) | null = chapterStage(area), onWin: (() => void) | null = null) => {
    if (!create) return;
    const stage = create();
    const fx = new Fx();
    const runtime = runtimeRef.current;
    runtime.path = []; runtime.moving = false; runtime.toast = '';
    inputLockedRef.current = true;
    setNearby(false);
    const api: StageApi = {
      catName: runtime.catName,
      fx,
      toast,
      finish: (win, message) => {
        const active = stageRef.current;
        if (!active || active.stage !== stage || stage.over) return;
        stage.over = true;
        if (win) { sfx.fanfare(); shake(0.35); } else { sfx.hit(); shake(0.5); }
        window.setTimeout(() => {
          if (stageRef.current !== active) return;
          active.phase = 'result'; active.win = win;
          active.card = { title: win ? Text.seaStageClear : Text.seaStageFail, text: win ? message : `${message}\n\n${Text.seaStageRetryHint}` };
          publishStage();
        }, T.seaStages.resultDelayMs);
      },
      card: (title, text) => new Promise<void>((resolve) => {
        const active = stageRef.current;
        if (!active) { resolve(); return; }
        active.card = { title, text }; active.resolveCard = resolve;
        publishStage();
      }),
      ask: (label, question, options) => new Promise<number>((resolve) => {
        const active = stageRef.current;
        if (!active) { resolve(options.length - 1); return; }
        active.ask = { label, question, options }; active.resolveAsk = resolve;
        publishStage();
      }),
    };
    const layout = layoutRef.current;
    setPixelEdges(Math.floor(layout.offX), Math.floor(layout.offY), layout.logicalW, layout.logicalH);
    stage.start(api);
    stageRef.current = { stage, area, onWin, phase: 'card', ask: null, resolveCard: null, resolveAsk: null, card: { title: stage.text.title, text: `${stage.text.tutorial}\n\n${inputMode === 'keys' ? stage.text.ctrlKeys : stage.text.ctrlTouch}` }, fx, clock: 0, sfx: null, win: false, api };
    publishStage();
  }, [inputMode, publishStage, toast]);

  const beginDialogueRef = useRef<(npcId: StoryNpcId, areaIndex: number, flow: DialogueKey[], completion: DialogueCompletion) => void>(() => undefined);
  const beginRewardRef = useRef<(area: number) => void>(() => undefined);
  const startTravelRef = useRef<(to: number) => void>(() => undefined);
  const startChallenge = useCallback((area: number) => {
    const before = chapterChallenge(area)?.before;
    if (before) beginDialogueRef.current(before.npc, area, before.flow, 'stage');
    else startStage(area);
  }, [startStage]);

  const finishDialogue = useCallback(() => {
    const current = dialogueRef.current;
    if (!current) return;
    updateDialogue(null);
    if (current.completion === 'challenge') {
      startChallenge(current.areaIndex);
      return;
    }
    if (current.completion === 'stage') {
      startStage(current.areaIndex);
      return;
    }
    if (current.completion === 'interludeStage') {
      const between = interludeAfter(current.areaIndex);
      if (between) startStage(current.areaIndex, between.create, () => beginDialogueRef.current(between.npc, current.areaIndex, between.outro, 'interludeDone'));
      return;
    }
    if (current.completion === 'interludeDone') {
      if (current.memory) save({ ...stateRef.current, storyMemories: [...stateRef.current.storyMemories, current.memory] });
      startTravelRef.current(current.areaIndex + 1);
      return;
    }
    if (current.completion === 'postStage') {
      if (current.memory) save({ ...stateRef.current, storyMemories: [...stateRef.current.storyMemories, current.memory] });
      beginRewardRef.current(current.areaIndex);
      return;
    }
    if (current.completion === 'activate') {
      const quests = [...stateRef.current.quests];
      quests[current.areaIndex] = 'active';
      save({ ...stateRef.current, quests });
      if (chapterStage(current.areaIndex)) {
        startChallenge(current.areaIndex);
        return;
      }
      toast(Text[`seaQuestStart${current.areaIndex + 1}` as keyof typeof Text] as string);
      inputLockedRef.current = false;
      setNearby(nearNpc(runtimeRef.current));
      return;
    }
    if (current.completion === 'reward') {
      const friend = AREAS[current.areaIndex].npcAt;
      sfx.fanfare(); hearts(friend.x, friend.y - 14); floatText(friend.x, friend.y - 18, Text.seaFloatClueGot, '#ffcf3d', 1.2);
      const quests = [...stateRef.current.quests];
      quests[current.areaIndex] = 'done';
      save({
        ...stateRef.current, quests,
        clues: [...new Set([...stateRef.current.clues, current.areaIndex])],
        memories: [...new Set([...stateRef.current.memories, current.areaIndex])],
        storyMemories: current.memory ? [...stateRef.current.storyMemories, current.memory] : stateRef.current.storyMemories,
      });
      toast(current.areaIndex === AREAS.length - 1 ? Text.seaSuahAppears : Text.seaExitOpen);
      if (current.areaIndex === AREAS.length - 1) {
        beginSequence({ kind: 'reunion', elapsed: 0 });
        return;
      }
      inputLockedRef.current = false;
      setNearby(nearNpc(runtimeRef.current));
      return;
    }
    if (current.completion === 'ending') {
      save({ ...stateRef.current, ownerMet: true, endingTitle: current.storyTitle, epilogue: current.epilogue });
      beginSequence({ kind: 'sleep', elapsed: 0 });
      return;
    }
    inputLockedRef.current = false;
    setNearby(nearNpc(runtimeRef.current));
  }, [beginSequence, save, startChallenge, startStage, toast, updateDialogue]);

  const advanceDialogue = useCallback(() => {
    const current = dialogueRef.current;
    if (!current || current.phase === 'choices') return;
    dialogueTimeRef.current = 0;
    const charCount = Array.from(current.line).length;
    if (current.phase === 'typing' && current.typed < charCount) {
      updateDialogue({ ...current, typed: charCount });
      return;
    }
    if (current.phase === 'typing') {
      updateDialogue({ ...current, phase: canChoose(current) ? 'choices' : 'waiting' });
      return;
    }
    const nextIndex = current.index + 1;
    if (current.lineIndex < current.lines.length - 1) {
      const lineIndex = current.lineIndex + 1;
      updateDialogue({ ...current, lineIndex, ...splitSpeaker(current.lines[lineIndex]), phase: 'typing', typed: 0, afterChoice: false });
      return;
    }
    if (nextIndex >= current.flow.length) {
      finishDialogue();
      return;
    }
    const key = current.flow[nextIndex];
    const data = getLine(current.npcId, key, current.said, nextIndex < current.flow.length - 1, current.react, stateRef.current.catName);
    updateDialogue({ ...current, index: nextIndex, lines: data.lines, lineIndex: 0, ...splitSpeaker(data.lines[0] ?? ''), emotion: data.emotion, phase: 'typing', typed: 0, choices: data.choices, afterChoice: false, said: null, react: null, memory: data.memory, storyTitle: data.storyTitle, epilogue: data.epilogue });
  }, [finishDialogue, updateDialogue]);

  const stageCard = useCallback(() => {
    const active = stageRef.current;
    if (!active || !active.card) return;
    sfx.click();
    if (active.phase === 'play') {
      const resolve = active.resolveCard;
      active.card = null; active.resolveCard = null;
      publishStage();
      resolve?.();
      return;
    }
    if (active.phase === 'card') {
      active.card = null; active.phase = 'play';
      publishStage();
      return;
    }
    if (active.phase !== 'result') return;
    if (!active.win) {
      active.fx.clear();
      active.stage.start(active.api);
      active.phase = 'card'; active.sfx = null;
      active.card = { title: Text.seaStageRetry, text: active.stage.text.title.replace(STAGE_PREFIX, '') };
      publishStage();
      return;
    }
    stageRef.current = null;
    setStageView(null);
    runtimeRef.current.toast = '';
    if (active.onWin) { active.onWin(); return; }
    const quests = [...stateRef.current.quests];
    quests[active.area] = 'ready';
    save({ ...stateRef.current, quests });
    const after = chapterChallenge(active.area)?.after;
    if (after?.cutscene) beginSequence({ kind: 'meal', area: active.area, elapsed: 0 });
    else if (after) beginDialogue(after.npc, active.area, after.flow, after.completion);
    else beginDialogue(AREAS[active.area].npc, active.area, REWARD_FLOW, 'reward');
  }, [beginDialogue, beginSequence, publishStage, save]);
  beginDialogueRef.current = beginDialogue;
  beginRewardRef.current = (area: number) => beginDialogue(AREAS[area].npc, area, REWARD_FLOW, 'reward');

  const finishMealCutscene = useCallback((area: number) => {
    updateSequence(null);
    const after = chapterChallenge(area)?.after;
    if (after) beginDialogue(after.npc, area, after.flow, after.completion);
    else beginDialogue(AREAS[area].npc, area, REWARD_FLOW, 'reward');
  }, [beginDialogue, updateSequence]);
  const stageAnswer = useCallback((index: number) => {
    const active = stageRef.current;
    if (!active?.ask) return;
    sfx.click();
    const resolve = active.resolveAsk;
    active.ask = null; active.resolveAsk = null;
    publishStage();
    resolve?.(index);
  }, [publishStage]);
  const stagePad = useCallback((key: PadKey, down: boolean) => {
    const stage = stageRef.current?.stage;
    if (!stage) return;
    if (key === 'l' || key === 'r' || key === 'hide') stage.hold[key] = down;
    else if (key === 'reset') stage.onReset?.();
    else if (key === 'hint') stage.onHint?.();
    else stage.onGo?.();
  }, []);
  const stageCardRef = useRef(stageCard);
  stageCardRef.current = stageCard;

  const chooseTone = useCallback((choice: DialogueChoice) => {
    const current = dialogueRef.current;
    if (!current || current.phase !== 'choices') return;
    dialogueTimeRef.current = 0;
    sfx.click();
    const { tone, text } = choice;
    save({
      ...stateRef.current,
      traits: { ...stateRef.current.traits, [tone]: stateRef.current.traits[tone] + 1 },
      journal: [...stateRef.current.journal, { npcId: current.npcId, text, tone, area: current.areaIndex }].slice(-80),
    });
    updateDialogue({ ...current, lines: [text], lineIndex: 0, line: text, speaker: 'cat', emotion: 'neutral', phase: 'typing', typed: 0, choices: [], afterChoice: true, said: text, react: choice.react, memory: null, storyTitle: null, epilogue: null });
  }, [save, updateDialogue]);

  const talk = useCallback(() => {
    const runtime = runtimeRef.current;
    if (screenRef.current !== 'explore' || inputLockedRef.current || !nearNpc(runtime)) return;
    const quest = runtime.quests[runtime.area];
    const npcId: StoryNpcId = runtime.area === AREAS.length - 1 && quest === 'done' ? 'suah' : AREAS[runtime.area].npc;
    if (quest === 'new') beginDialogue(npcId, runtime.area, MEET_FLOW, 'activate');
    else if (quest === 'active' && chapterStage(runtime.area)) beginQuickDialogue(npcId, runtime.area, 'again', againLines(npcId, runtime.catName), 'neutral', 'challenge');
    else if (quest === 'active') beginDialogue(npcId, runtime.area, ['react'], 'none', 3 - runtime.taken[runtime.area].length);
    else if (quest === 'ready') beginDialogue(npcId, runtime.area, REWARD_FLOW, 'reward');
    else if (runtime.area === AREAS.length - 1 && !runtime.ownerMet) beginDialogue('suah', runtime.area, ENDING_FLOW, 'ending');
    else beginQuickDialogue(npcId, runtime.area, 'talk', afterLines(npcId, runtime.catName), 'happy');
  }, [beginDialogue, beginQuickDialogue]);
  talkActionRef.current = talk;
  advanceDialogueRef.current = advanceDialogue;

  const openJournal = useCallback(() => {
    if (screenRef.current !== 'explore' || inputLockedRef.current) return;
    sfx.click();
    journalRef.current = true;
    inputLockedRef.current = true;
    setNearby(false);
    setJournalOpen(true);
  }, []);
  openJournalRef.current = openJournal;

  const closeJournal = useCallback(() => {
    sfx.click();
    journalRef.current = false;
    setJournalOpen(false);
    inputLockedRef.current = screenRef.current !== 'explore';
    if (screenRef.current === 'explore') setNearby(nearNpc(runtimeRef.current));
  }, []);
  closeJournalRef.current = closeJournal;

  const continueGame = useCallback(() => showScreen(stateRef.current.finished ? 'ending' : 'explore'), [showScreen]);
  const startNewGame = useCallback(() => {
    const name = titleCatName.trim().slice(0, T.advanced.seaCatNameMaxLength) || Text.seaCatNamePlaceholder;
    const fresh = newSave(name);
    runtimeRef.current.cars = makeCars();
    runtimeRef.current.elapsed = 0;
    runtimeRef.current.path = [];
    runtimeRef.current.moving = false;
    save(fresh);
    showScreen('explore');
    beginSequence({ kind: 'opening', elapsed: 0 });
  }, [beginSequence, save, showScreen, titleCatName]);

  const restartToTitle = useCallback(() => {
    const fresh = newSave();
    try { localStorage.removeItem(SAVE_KEY); } catch { /* Keep the in-memory title usable without storage. */ }
    stateRef.current = fresh;
    Object.assign(runtimeRef.current, fresh);
    runtimeRef.current.cars = makeCars();
    runtimeRef.current.path = [];
    runtimeRef.current.toast = '';
    setState(fresh);
    setHasSave(false);
    setTitleCatName(fresh.catName);
    updateSequence(null);
    showScreen('title');
  }, [showScreen, updateSequence]);

  const continueSequence = useCallback(() => {
    const current = sequenceRef.current;
    if (current?.kind === 'houseCard' || current?.kind === 'chapterCard' || (current?.kind === 'interlude' && current.step === 'card')) sfx.click();
    if (current?.kind === 'houseCard') { updateSequence({ kind: 'chapterCard', area: 0 }); return; }
    if (current?.kind === 'interlude') {
      if (current.step !== 'card') return;
      const between = interludeAfter(current.from);
      updateSequence({ ...current, step: 'talk' });
      if (between) beginDialogueRef.current(between.npc, current.from, between.intro, 'interludeStage');
      return;
    }
    if (!current || current.kind !== 'chapterCard') return;
    updateSequence(null);
    inputLockedRef.current = false;
    setNearby(nearNpc(runtimeRef.current));
  }, [updateSequence]);

  const setTitleName = useCallback((value: string) => setTitleCatName(value.slice(0, T.advanced.seaCatNameMaxLength)), []);

  const setTarget = useCallback((point: Point) => {
    const runtime = runtimeRef.current;
    runtime.path = findRoute(runtime.area, { x: runtime.x, y: runtime.y }, point, runtime.quests[runtime.area], runtime.area === 4 && runtime.quests[4] === 'done' && !runtime.ownerMet, layoutRef.current);
    keysRef.current = { x: 0, y: 0 };
  }, []);

  const arriveAtArea = useCallback((areaIndex: number) => {
    const runtime = runtimeRef.current;
    const next = { ...stateRef.current, area: areaIndex, x: AREAS[areaIndex].start.x, y: AREAS[areaIndex].start.y };
    runtime.path = []; runtime.moving = false;
    save(next);
    toast(Text[`seaChapterToast${areaIndex + 1}` as keyof typeof Text] as string);
    updateSequence({ kind: 'chapterCard', area: areaIndex });
  }, [save, toast, updateSequence]);

  const skipCutscene = useCallback(() => {
    const current = sequenceRef.current;
    if (!current || current.kind === 'chapterCard' || current.kind === 'houseCard' || current.kind === 'interlude') return;
    if (current.kind === 'opening') updateSequence({ kind: 'intro', elapsed: 0 });
    else if (current.kind === 'intro') updateSequence({ kind: 'houseCard' });
    else if (current.kind === 'travel') {
      if (current.phase === 'choose') return;
      if (current.phase === 'fadeIn' || current.phase === 'ride') updateSequence({ ...current, phase: 'choose', elapsed: 0 });
      else if (current.phase === 'branch') updateSequence({ ...current, phase: 'fadeOut', elapsed: 0 });
      else arriveAtArea(current.to);
    } else if (current.kind === 'meal') {
      finishMealCutscene(current.area);
    } else if (current.kind === 'reunion') {
      updateSequence(null);
      inputLockedRef.current = false;
      setNearby(nearNpc(runtimeRef.current));
    } else finishSleepCutscene();
  }, [arriveAtArea, finishMealCutscene, finishSleepCutscene, updateSequence]);

  const startTravel = useCallback((to: number) => {
    const runtime = runtimeRef.current;
    beginSequence({ kind: 'travel', from: runtime.area, to, phase: 'fadeIn', elapsed: 0 });
  }, [beginSequence]);

  const chooseRoute = useCallback((option: TravelOption) => {
    const current = sequenceRef.current;
    if (!current || current.kind !== 'travel' || current.phase !== 'choose') return;
    sfx.click();
    const { tone } = option;
    save({
      ...stateRef.current,
      traits: { ...stateRef.current.traits, [tone]: stateRef.current.traits[tone] + 1 },
      journal: [...stateRef.current.journal, { npcId: 'route' as const, text: option.label, tone, area: current.from }].slice(-80),
      routeMemories: [...stateRef.current.routeMemories, { from: current.from, to: current.to, tone, memory: option.memory }],
    });
    updateSequence({ ...current, phase: 'branch', elapsed: 0, tone, scene: option.scene });
  }, [save, updateSequence]);

  const enterNextArea = useCallback(() => {
    const runtime = runtimeRef.current;
    if (runtime.quests[runtime.area] !== 'done') return;
    if (runtime.area === AREAS.length - 1) {
      if (!runtime.ownerMet) return;
      save({ ...stateRef.current, finished: true });
      showScreen('ending');
      return;
    }
    if (interludeAfter(runtime.area)) beginSequence({ kind: 'interlude', from: runtime.area, step: 'card' });
    else startTravel(runtime.area + 1);
  }, [beginSequence, startTravel, save, showScreen, toast]);
  startTravelRef.current = startTravel;

  useSeaScentRuntime({
    canvasRef, runtimeRef, stateRef, keysRef, inputLockedRef, dialogueRef, dialogueTimeRef, sequenceRef, layoutRef, stageRef,
    setNearby, setState, save, toast, updateDialogue, updateSequence, finishSleepCutscene, finishMealCutscene, arriveAtArea, enterNextArea, publishStage,
  });

  // Minigame pointer input: swipe = quick long move, tap = short press, drag = held move.
  const toWorld = useCallback((clientX: number, clientY: number): WorldPoint => {
    const canvas = canvasRef.current; const layout = layoutRef.current;
    const bounds = canvas?.getBoundingClientRect();
    if (!bounds) return { x: 0, y: 0 };
    return {
      x: (clientX - bounds.left) * layout.logicalW / bounds.width - Math.floor(layout.offX),
      y: (clientY - bounds.top) * layout.logicalH / bounds.height - Math.floor(layout.offY),
    };
  }, []);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const start = pointerRef.current; const active = stageRef.current;
      if (!start || start.id !== event.pointerId || !active || active.phase !== 'play') return;
      if (!start.drag && Math.hypot(event.clientX - start.sx, event.clientY - start.sy) > DRAG_START_PX) start.drag = true;
      if (start.drag) active.stage.onDrag?.(toWorld(event.clientX, event.clientY));
    };
    const up = (event: PointerEvent) => {
      const start = pointerRef.current;
      if (!start || start.id !== event.pointerId) return;
      pointerRef.current = null;
      const active = stageRef.current;
      if (!active || active.phase !== 'play') return;
      const point = toWorld(event.clientX, event.clientY);
      active.stage.onUp?.(point);
      const dx = event.clientX - start.sx; const dy = event.clientY - start.sy;
      const threshold = Math.max(SWIPE_MIN_PX, layoutRef.current.scale * 180 * 0.06);
      if (Math.hypot(dx, dy) >= threshold && active.stage.onSwipe && performance.now() - start.t < SWIPE_MS) active.stage.onSwipe(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : (dy > 0 ? 'd' : 'u'));
      else if (!start.drag) active.stage.onTap?.(point);
    };
    const cancel = () => { pointerRef.current = null; };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); };
  }, [toWorld]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (target instanceof Element && target.closest('button')) return;
      setInputMode('keys');
      const key = event.key.toLowerCase();
      const active = stageRef.current;
      if (active) {
        if (active.card) {
          if (!event.repeat && (key === ' ' || key === 'enter')) { event.preventDefault(); stageCardRef.current(); }
          return;
        }
        if (active.phase !== 'play' || active.ask) return;
        const dir = STAGE_KEYS[key];
        const stage = active.stage;
        if (dir) { event.preventDefault(); stage.hold[dir] = true; if (!event.repeat) stage.onSwipe?.(dir); return; }
        if (key === ' ') { event.preventDefault(); stage.hold.hide = true; if (!event.repeat) { stage.onSpace?.(); stage.onGo?.(); } return; }
        if (event.repeat) return;
        if (key === 'enter' && stage.onGo) { event.preventDefault(); stage.onGo(); return; }
        if (key === 'r' && stage.onReset) { event.preventDefault(); stage.onReset(); return; }
        if (key === 'h' && stage.onHint) { event.preventDefault(); stage.onHint(); }
        return;
      }
      if (event.repeat) return;
      if (key === 'escape' && journalRef.current) { event.preventDefault(); closeJournalRef.current(); return; }
      if (dialogueRef.current && (key === ' ' || key === 'enter')) { event.preventDefault(); advanceDialogueRef.current(); return; }
      if (key === 'j' && screenRef.current === 'explore' && !inputLockedRef.current) { event.preventDefault(); openJournalRef.current(); return; }
      if (screenRef.current !== 'explore' || inputLockedRef.current) return;
      heldKeysRef.current.add(key);
      keysRef.current = {
        x: Number(heldKeysRef.current.has('arrowright') || heldKeysRef.current.has('d')) - Number(heldKeysRef.current.has('arrowleft') || heldKeysRef.current.has('a')),
        y: Number(heldKeysRef.current.has('arrowdown') || heldKeysRef.current.has('s')) - Number(heldKeysRef.current.has('arrowup') || heldKeysRef.current.has('w')),
      };
      if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'w', 's'].includes(key)) {
        runtimeRef.current.path = [];
        event.preventDefault();
      }
      if (key === ' ') { event.preventDefault(); talkActionRef.current(); }
      if (key === 'escape') runtimeRef.current.path = [];
    };
    const up = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const stage = stageRef.current?.stage;
      if (stage) { const dir = STAGE_KEYS[key]; if (dir) stage.hold[dir] = false; if (key === ' ') stage.hold.hide = false; }
      heldKeysRef.current.delete(key);
      keysRef.current = {
        x: Number(heldKeysRef.current.has('arrowright') || heldKeysRef.current.has('d')) - Number(heldKeysRef.current.has('arrowleft') || heldKeysRef.current.has('a')),
        y: Number(heldKeysRef.current.has('arrowdown') || heldKeysRef.current.has('s')) - Number(heldKeysRef.current.has('arrowup') || heldKeysRef.current.has('w')),
      };
    };
    const blur = () => { heldKeysRef.current.clear(); keysRef.current = { x: 0, y: 0 }; const stage = stageRef.current?.stage; if (stage) stage.hold = {}; };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, []);

  const area = AREAS[state.area];
  const count = state.taken[state.area]?.length ?? 0;
  const updateCatName = (value: string) => {
    const next = { ...stateRef.current, catName: value.slice(0, T.advanced.seaCatNameMaxLength) };
    save(next);
  };
  const handleCanvasTap = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    setInputMode(event.pointerType === 'mouse' ? 'keys' : 'touch');
    const active = stageRef.current;
    if (active) {
      if (active.phase !== 'play' || active.card || active.ask) return;
      pointerRef.current = { sx: event.clientX, sy: event.clientY, t: performance.now(), drag: false, id: event.pointerId };
      const point = toWorld(event.clientX, event.clientY);
      ripple(point.x, point.y, '#ffcf3d');
      active.stage.onDown?.(point);
      return;
    }
    if (screenRef.current !== 'explore' || inputLockedRef.current || runtimeRef.current.finished) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const canvasX = (event.clientX - bounds.left) * layoutRef.current.logicalW / bounds.width;
    const canvasY = (event.clientY - bounds.top) * layoutRef.current.logicalH / bounds.height;
    if (canvasX < layoutRef.current.frameLogicalX || canvasX > layoutRef.current.frameLogicalX + layoutRef.current.frameLogicalW || canvasY < layoutRef.current.frameLogicalY || canvasY > layoutRef.current.frameLogicalY + layoutRef.current.frameLogicalH) return;
    ripple(canvasX - layoutRef.current.offX, canvasY - layoutRef.current.offY);
    setTarget({ x: canvasX - layoutRef.current.offX, y: canvasY - layoutRef.current.offY });
  };

  // Which theme should play right now (title, story scenes, the current place, or the running minigame / puzzle).
  const interludeFrom = sequence?.kind === 'interlude' ? sequence.from : null;
  const music: TrackName = screen === 'title' ? 'title'
    : screen === 'ending' || sequence?.kind === 'reunion' || sequence?.kind === 'sleep' ? 'ending'
      : interludeFrom !== null ? (INTERLUDE_MUSIC[interludeFrom] ?? 'travel')
        : stageView ? CHAPTER_STAGE_MUSIC[state.area]
          : sequence?.kind === 'opening' || sequence?.kind === 'intro' || sequence?.kind === 'houseCard' ? 'opening'
            : sequence?.kind === 'travel' ? 'travel'
              : (`area${state.area}` as TrackName);
  useEffect(() => { playMusic(music); }, [music]);
  // Browsers start audio only after the first tap or key press.
  useEffect(() => {
    const unlock = () => { ensureAudio(); playMusic(music); };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, [music]);
  const switchSound = () => { const next = toggleMute(); setMuted(next); if (!next) sfx.click(); };
  const questState = state.quests[state.area];
  const questNpc = npcName(state.area === AREAS.length - 1 && questState === 'done' ? 'suah' : area.npc);
  const questPrompt = questState === 'new' ? Text.seaQuestMeet
    : questState === 'active' && chapterStage(state.area) ? Text.seaStageQuestActive.replace('{npc}', questNpc)
    : questState === 'active' ? Text.seaQuestCollectHud.replace('{npc}', questNpc).replace('{item}', itemName(state.area)).replace('{got}', String(count))
      : questState === 'ready' ? Text.seaQuestReadyHud.replace('{npc}', npcName(area.npc))
        : Text.seaQuestDoneHud.replace('{exit}', Text[`seaExitHint${state.area + 1}` as keyof typeof Text] as string);
  const continueLabel = Text.seaContinueSummary.replace('{cat}', state.catName).replace('{chapter}', Text[`seaChapterShort${state.area + 1}` as keyof typeof Text] as string);
  const travelFade = sequence?.kind === 'travel'
    ? sequence.phase === 'fadeIn' ? 1 - Math.min(1, sequence.elapsed / T.advanced.seaTravelFadeMs)
      : sequence.phase === 'fadeOut' ? Math.min(1, sequence.elapsed / T.advanced.seaTravelFadeMs) : undefined
    : undefined;

  return <main className="sea-page">
    <section className={`sea-stage${portrait ? ' portrait' : ''}`} aria-label={Text.seaGameAria} style={{ '--u': `${layout.uiScale}px`, '--ui-scale': layout.uiScale, ...(portrait ? { width: `${layout.width}px` } : null) } as CSSProperties}>
      <div className="sea-tools" data-ui>
        <button className={`sea-tool-button${muted ? ' muted' : ''}`} data-ui aria-label={muted ? Text.seaSoundOn : Text.seaSoundOff} aria-pressed={!muted} onClick={switchSound}>{muted ? '🔇' : '🔊'}</button>
        {canFullscreen && <button className={`sea-tool-button${fullscreen ? ' on' : ''}`} data-ui aria-label={fullscreen ? Text.seaFullscreenOff : Text.seaFullscreenOn} title={fullscreen ? Text.seaFullscreenOff : Text.seaFullscreenOn} aria-pressed={fullscreen} onClick={toggleFullscreen}>{fullscreen ? '🗗' : '⛶'}</button>}
        <button className={`sea-tool-button${portrait ? ' on' : ''}`} data-ui aria-label={portrait ? Text.seaPortraitOff : Text.seaPortraitOn} title={portrait ? Text.seaPortraitOff : Text.seaPortraitOn} aria-pressed={portrait} onClick={togglePortrait}>📱</button>
      </div>
      <canvas ref={canvasRef} className="sea-canvas" width={layout.logicalW} height={layout.logicalH} style={{ width: `${layout.logicalW * layout.scale}px`, height: `${layout.logicalH * layout.scale}px` }} onPointerDown={handleCanvasTap} aria-label={Text.seaCanvasAria} data-ui />
      {screen === 'explore' && !stageView && <SeaHud chapter={Text[area.title as keyof typeof Text] as string} clues={state.clues} quest={questPrompt} onJournal={openJournal} nameInput={<input className="sea-name-input" aria-label={Text.seaCatNameLabel} placeholder={Text.seaCatNamePlaceholder} value={state.catName} maxLength={T.advanced.seaCatNameMaxLength} onChange={(event) => updateCatName(event.target.value)} />} />}
      {runtimeRef.current.toast && screen === 'explore' && <div className="sea-toast" role="status">{runtimeRef.current.toast}</div>}
      {stageView && <SeaStageOverlay view={stageView} layout={layout} inputMode={inputMode} onCard={() => stageCardRef.current()} onAnswer={stageAnswer} onPad={stagePad}
        padLabels={{ reset: inputMode === 'keys' ? Text.seaPadResetKey : Text.seaPadReset, ...(stageRef.current?.stage.padLabels?.(inputMode === 'keys') ?? { hint: null, go: null }) }} />}
      {screen === 'explore' && nearby && !stageView && !dialogue && !journalOpen && <button className="sea-talk-button" data-ui aria-label={Text.seaTalkAria} onClick={() => talkActionRef.current()}>{Text.seaTalkButton}<span className="sea-talk-key">{Text.seaTalkKey}</span></button>}
      {screen === 'title' && <SeaTitleOverlay hasSave={hasSave} catName={titleCatName} continueLabel={continueLabel} nameMaxLength={T.advanced.seaCatNameMaxLength} onCatNameChange={setTitleName} onContinue={continueGame} onNewGame={startNewGame} />}
      {dialogue && <SeaDialogueOverlay dialogue={dialogue} catName={state.catName} onAdvance={() => advanceDialogueRef.current()} onChoose={chooseTone} />}
      {journalOpen && <SeaJournalOverlay catName={state.catName} traits={state.traits} clues={state.clues} memories={state.memories} storyMemories={state.storyMemories} routeMemories={state.routeMemories} choices={state.journal} onClose={() => closeJournalRef.current()} />}
      {sequence?.kind === 'intro' && <SeaCutsceneOverlay layout={layout} kind="intro" elapsed={sequence.elapsed} onSkip={skipCutscene} />}
      {sequence?.kind === 'reunion' && <SeaCutsceneOverlay layout={layout} kind="reunion" elapsed={sequence.elapsed} />}
      {sequence?.kind === 'opening' && <SeaCutsceneOverlay layout={layout} kind="opening" elapsed={sequence.elapsed} catName={state.catName} onSkip={skipCutscene} />}
      {sequence?.kind === 'houseCard' && <div className="sea-chapter-card sea-stage-card" role="button" tabIndex={0} aria-label={Text.seaCardContinue} onPointerDown={continueSequence} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') continueSequence(); }} data-ui>
        <h2>{Text.seaHouseMemoTitle}</h2><p>{Text.seaHouseMemo}</p><small>{Text.seaCardContinue}</small>
      </div>}
      {sequence?.kind === 'interlude' && sequence.step === 'card' && <div className="sea-chapter-card sea-stage-card" role="button" tabIndex={0} aria-label={Text.seaCardContinue} onPointerDown={continueSequence} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') continueSequence(); }} data-ui>
        <h2>{interludeAfter(sequence.from)?.title}</h2><p>{interludeAfter(sequence.from)?.text}</p><small>{Text.seaCardContinue}</small>
      </div>}
      {sequence?.kind === 'meal' && <SeaCutsceneOverlay layout={layout} kind="meal" elapsed={sequence.elapsed} onSkip={skipCutscene} />}
      {sequence?.kind === 'sleep' && <SeaCutsceneOverlay layout={layout} kind="sleep" elapsed={sequence.elapsed} />}
      {sequence?.kind === 'travel' && <SeaCutsceneOverlay layout={layout} kind="travel" elapsed={sequence.elapsed} from={sequence.from} to={sequence.to} tone={sequence.tone} branchScene={sequence.scene} fade={travelFade} onSkip={sequence.phase === 'choose' ? undefined : skipCutscene} />}
      {sequence?.kind === 'travel' && sequence.phase === 'choose' && <SeaTravelChoiceOverlay route={TRAVEL[sequence.from]} onChoose={chooseRoute} />}
      {sequence?.kind === 'chapterCard' && <SeaChapterCard area={sequence.area} chapter={Text[AREAS[sequence.area].title as keyof typeof Text] as string} onContinue={continueSequence} />}
      {screen === 'ending' && <SeaEndingOverlay title={state.endingTitle ?? Text.seaEndingTitle} epilogue={state.epilogue ?? Text.seaEnding} traits={state.traits} memories={state.memories} storyMemories={state.storyMemories} routeMemories={state.routeMemories} onRestart={restartToTitle} />}
    </section>
  </main>;
}
