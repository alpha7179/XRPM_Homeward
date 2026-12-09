import { useCallback, useEffect, useRef, useState } from 'react';
import Text from '../locales/ko.json';
import { T, WORLD } from './adventureConfig';
import { Cart, createCarts, drawMarket, hitboxList, Point, WorldActor } from './marketWorld';
import { canStandInPark, drawPark, parkHitboxes } from './parkWorld';
import { drawRiver, riverCollision, riverHitboxes } from './riverWorld';
import { canStandInConstruction, constructionEntityAt, constructionHitAt, constructionHitboxes, constructionImpactEvents, constructionWarningEvents, drawConstruction, forkliftDistance } from './constructionWorld';
import { constructionFailureText } from './constructionQuest';
import { chapterPresentation } from './chapterPresentation';
import { DialoguePanel, MapPanel, UnlockCard } from './GameOverlays';
import { Choice, Dialogue, FishDrop, Run, Target } from './gameTypes';
import PixelCat from './PixelCat';
import { drawHome, homeApproachPoint } from './homeWorld';
import { homeDialogueForStage } from './homeStory';
import { FinishScreen, GameSceneScreen, HomeSceneScreen, TitleScreen } from './GameScreens';
import { MemoryAlbum, MemoryFlashback, NameEntryPanel, SewingOverlay } from './StoryOverlays';
import { bindJoystick, moveToCanvasTap } from './canvasInput';
import { choiceLabel } from './dialogueLabels';
import { createWorldAction } from './worldActions';
import { actionTarget, actorFromRun, freshRun, nearTarget, readSave, STORAGE_KEY, targetPoint } from './runState';
import { canMoveInMarket, resolvePath } from './navigation';
import { getMuted, playEffect, setDialogueDucking, setMusicView, startMusic, toggleMute } from './sound';
import { observeWorldWidth } from './worldResize';

const DebugPanel = (window as any).DebugPanel;

export default function AdventureGame() {
  const [run, setRun] = useState<Run>(() => readSave() ?? freshRun());
  const [hasSave, setHasSave] = useState(() => readSave() !== null);
  const [screen, setScreen] = useState<'title' | 'game' | 'finish'>('title');
  const [dialogue, setDialogue] = useState<Dialogue | null>(null);
  const [revealed, setRevealed] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState(0);
  const [cardOpen, setCardOpen] = useState(false);
  const [rewardChapter, setRewardChapter] = useState<'market' | 'park' | 'river' | 'construction'>('market');
  const [mapOpen, setMapOpen] = useState(false);
  const [memoryIndex, setMemoryIndex] = useState<number | null>(null);
  const [memoryAlbumOpen, setMemoryAlbumOpen] = useState(false);
  const [nameEntryOpen, setNameEntryOpen] = useState(false);
  const [sewingActive, setSewingActive] = useState(false);
  const [muted, setMuted] = useState(getMuted);
  const [statusMessage, setStatusMessage] = useState('');
  const [uiTick, setUiTick] = useState(0);
  const [canvasWidth, setCanvasWidth] = useState(WORLD.width);
  const gameWindowRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const actorRef = useRef<WorldActor>(actorFromRun(freshRun()));
  const runRef = useRef(run);
  const cartsRef = useRef<Cart[]>(createCarts());
  const pathRef = useRef<Point[]>([]);
  const keysRef = useRef({ x: 0, y: 0 });
  const pendingRef = useRef<Target | null>(null);
  const timeRef = useRef(0);
  const homePassMsRef = useRef(0);
  const cooldownRef = useRef(0);
  const actionRef = useRef<() => void>(() => undefined);
  const statusTimerRef = useRef<number | undefined>();
  const fishFailureOpenRef = useRef(false);
  const constructionFailureOpenRef = useRef(false);
  const constructionWarningRef = useRef<Set<string>>(new Set());
  const constructionImpactRef = useRef<Set<string>>(new Set());
  const forkliftHornCooldownRef = useRef(0);

  runRef.current = run;

  const commit = useCallback((patch: Partial<Run>) => {
    const next = { ...runRef.current, ...patch, worldWidth: WORLD.width };
    runRef.current = next;
    actorRef.current.fish = next.heldFish > 0;
    actorRef.current.fishCount = next.heldFish;
    setRun(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setHasSave(true);
    } catch {
      // Progress remains playable for this visit when storage is unavailable.
    }
  }, []);

  const revealMemory = useCallback((index: number, onlyIfNew = false) => {
    const seen = runRef.current.memoriesSeen;
    if (onlyIfNew && seen.includes(index)) return;
    if (!seen.includes(index)) commit({ memoriesSeen: [...seen, index] });
    setMemoryIndex(index);
    playEffect('memory');
  }, [commit]);

  useEffect(() => {
    if (screen !== 'game' || !gameWindowRef.current) return;
    return observeWorldWidth(gameWindowRef.current, { actorRef, cartsRef, pathRef, runRef, setRun, setCanvasWidth });
  }, [screen]);

  const flashStatus = useCallback((message: string) => {
    setStatusMessage(message);
    if (statusTimerRef.current !== undefined) window.clearTimeout(statusTimerRef.current);
    statusTimerRef.current = window.setTimeout(() => setStatusMessage(''), 2100);
  }, []);

  const enterRiver = useCallback(() => {
    actorRef.current.x = WORLD.width / 2;
    actorRef.current.y = WORLD.height - 40;
    actorRef.current.walking = false;
    pathRef.current = [];
    pendingRef.current = null;
    commit({ chapter: 'river', riverAccepted: false, shellsHeld: 0, shellsCollected: false, x: actorRef.current.x, y: actorRef.current.y });
    setMapOpen(false);
    setScreen('game');
    flashStatus(Text.chapterRiverToast);
    playEffect('door');
  }, [commit, flashStatus]);

  const enterConstruction = useCallback(() => {
    actorRef.current.x = WORLD.construction.start.x;
    actorRef.current.y = WORLD.construction.start.y;
    actorRef.current.walking = false;
    actorRef.current.fish = false;
    actorRef.current.fishCount = 0;
    pathRef.current = [];
    pendingRef.current = null;
    constructionWarningRef.current.clear();
    constructionImpactRef.current.clear();
    forkliftHornCooldownRef.current = 0;
    commit({ chapter: 'construction', riverComplete: true, shellsHeld: 0, constructionAccepted: false, heldLunches: 0, lunchBundleStarted: false, droppedLunches: [], constructionDelivered: false, constructionRewarded: false, constructionComplete: false, x: actorRef.current.x, y: actorRef.current.y });
    setDialogue(null);
    setCardOpen(false);
    setMapOpen(false);
    setMemoryIndex(null);
    setMemoryAlbumOpen(false);
    setNameEntryOpen(false);
    setSewingActive(false);
    homePassMsRef.current = 0;
    setScreen('game');
    flashStatus(Text.chapterConstructionToast);
    playEffect('door');
  }, [commit, flashStatus]);

  const showDialogue = useCallback((next: Dialogue) => {
    setRevealed(0);
    setSelectedChoice(0);
    setDialogue(next);
  }, []);

  const enterHome = useCallback(() => {
    actorRef.current.x = Math.round(WORLD.width * 0.2);
    actorRef.current.y = WORLD.height - 54;
    actorRef.current.walking = false;
    actorRef.current.fish = false;
    actorRef.current.fishCount = 0;
    pathRef.current = [];
    pendingRef.current = null;
    homePassMsRef.current = 0;
    commit({ chapter: 'home', constructionComplete: true, roadStamps: 4, memoryPieces: 4, homeStage: 0, homeComplete: false, x: actorRef.current.x, y: actorRef.current.y });
    setMapOpen(false);
    setCardOpen(false);
    setNameEntryOpen(false);
    setSewingActive(false);
    setMemoryIndex(null);
    setMemoryAlbumOpen(false);
    setDialogue(null);
    setScreen('game');
    playEffect('door');
  }, [commit]);

  const submitCatName = useCallback((name: string) => {
    commit({ catName: name, homeStage: 6, memoryPieces: 5 });
    setNameEntryOpen(false);
    setSewingActive(true);
  }, [commit]);

  const completeSewing = useCallback(() => {
    setSewingActive(false);
    commit({ homeStage: 7 });
    showDialogue(homeDialogueForStage(7, runRef.current.catName)!);
  }, [commit, showDialogue]);

  const approachHome = useCallback(() => {
    if (runRef.current.homeStage !== 0) return;
    const point = homeApproachPoint(WORLD.width);
    pathRef.current = [point];
    pendingRef.current = null;
    actorRef.current.walking = true;
    homePassMsRef.current = 0;
    commit({ homeStage: 1 });
  }, [commit]);

  const continueMemory = useCallback(() => {
    setMemoryIndex(null);
    if (memoryIndex === 5 && runRef.current.homeStage === 3) {
      commit({ homeStage: 4 });
      showDialogue(homeDialogueForStage(4, runRef.current.catName)!);
    }
  }, [memoryIndex, commit, showDialogue]);

  const showFishFailure = useCallback(() => {
    if (fishFailureOpenRef.current) return;
    fishFailureOpenRef.current = true;
    const retryLines = [Text.fishRetry1, Text.fishRetry2, Text.fishRetry3, Text.fishRetry4];
    showDialogue({ speaker: Text.bird, text: retryLines[Math.floor(Math.random() * retryLines.length)], portrait: 'bird', choices: ['retry'] });
  }, [showDialogue]);

  const showConstructionFailure = useCallback(() => {
    if (constructionFailureOpenRef.current) return;
    constructionFailureOpenRef.current = true;
    showDialogue({ speaker: Text.foreman, text: constructionFailureText(), choices: ['retry'] });
  }, [showDialogue]);

  const beginNewGame = useCallback(() => {
    const next = freshRun();
    runRef.current = next;
    actorRef.current = actorFromRun(next);
    cartsRef.current = createCarts();
    pathRef.current = [];
    pendingRef.current = null;
    setRun(next);
    setDialogue(null);
    setCardOpen(false);
    setMapOpen(false);
    setMemoryIndex(null);
    setMemoryAlbumOpen(false);
    setNameEntryOpen(false);
    setSewingActive(false);
    homePassMsRef.current = 0;
    fishFailureOpenRef.current = false;
    constructionFailureOpenRef.current = false;
    constructionWarningRef.current.clear();
    constructionImpactRef.current.clear();
    forkliftHornCooldownRef.current = 0;
    setScreen('game');
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setHasSave(true);
    } catch { /* Ignore unavailable storage. */ }
    startMusic('market');
    playEffect('button');
  }, []);

  const beginContinue = useCallback(() => {
    const saved = readSave() ?? freshRun();
    fishFailureOpenRef.current = false;
    runRef.current = saved;
    actorRef.current = actorFromRun(saved);
    setRun(saved);
    setDialogue(null);
    setCardOpen(false);
    setMapOpen(false);
    setMemoryIndex(null);
    setMemoryAlbumOpen(false);
    setNameEntryOpen(false);
    setSewingActive(false);
    setScreen(saved.chapter === 'home' ? 'game' : saved.homeComplete ? 'finish' : 'game');
    if (saved.chapter === 'home') {
      if (saved.homeStage === 1) {
        pathRef.current = [homeApproachPoint(WORLD.width)];
        actorRef.current.walking = true;
      } else if (saved.homeStage === 2) {
        if (saved.memoriesSeen.includes(5)) {
          commit({ homeStage: 4 });
          showDialogue(homeDialogueForStage(4, saved.catName)!);
        } else homePassMsRef.current = 0;
      } else if (saved.homeStage === 3) {
        if (saved.memoriesSeen.includes(5)) {
          commit({ homeStage: 4 });
          showDialogue(homeDialogueForStage(4, saved.catName)!);
        } else revealMemory(5, true);
      } else if (saved.homeStage === 5) setNameEntryOpen(true);
      else if (saved.homeStage === 6) setSewingActive(true);
      else {
        const homeDialogue = homeDialogueForStage(saved.homeStage, saved.catName);
        if (homeDialogue) showDialogue(homeDialogue);
      }
    }
    startMusic(saved.chapter === 'home' ? 'market' : saved.chapter);
    playEffect('button');
  }, [showDialogue, commit, revealMemory]);

  useEffect(() => {
    setMusicView(run.chapter === 'home' ? 'market' : run.chapter, screen === 'title' || screen === 'finish' || mapOpen ? 'menu' : 'game');
  }, [run.chapter, screen, mapOpen]);

  useEffect(() => {
    setDialogueDucking(Boolean(dialogue));
  }, [dialogue]);

  useEffect(() => {
    const onButtonPress = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const button = target.closest('button');
      if (button && !button.classList.contains('joystick')) playEffect('button');
    };
    document.addEventListener('pointerdown', onButtonPress);
    return () => document.removeEventListener('pointerdown', onButtonPress);
  }, []);

  const performAction = createWorldAction({ runRef, actorRef, pathRef, pendingRef, timeRef, commit, showDialogue, clearDialogue: () => setDialogue(null), setMapOpen, flashStatus, enterRiver, enterConstruction });
  actionRef.current = performAction;

  const setDestination = useCallback((x: number, y: number, directTarget?: Target, allowDetection = true) => {
    const result = resolvePath(runRef.current, actorRef.current, x, y, directTarget, allowDetection, timeRef.current);
    pendingRef.current = result.target;
    pathRef.current = result.path;
  }, []);

  useEffect(() => {
    const keyState = new Set<string>();
    const down = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (event.repeat) return;
      const key = event.key.toLowerCase();
      if (dialogue?.choices && revealed >= Array.from(dialogue.text).length && (key === 'arrowup' || key === 'arrowdown')) {
        event.preventDefault();
        const direction = key === 'arrowdown' ? 1 : -1;
        setSelectedChoice((index) => (index + direction + dialogue.choices!.length) % dialogue.choices!.length);
        return;
      }
      if (target instanceof Element && target.closest('button')) {
        if (key === ' ' && target.closest('.choice-button')) event.preventDefault();
        return;
      }
      const isAdvanceKey = key === ' ' || key === 'enter';
      if (isAdvanceKey && (dialogue || memoryIndex !== null)) {
        event.preventDefault();
        if (dialogue) {
          if (revealed < Array.from(dialogue.text).length) closeDialogue();
          else if (!dialogue.choices) closeDialogue();
          else if (key === 'enter' && dialogue.choices[selectedChoice]) closeDialogue(dialogue.choices[selectedChoice]);
        } else continueMemory();
        return;
      }
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd', ' '].includes(key)) event.preventDefault();
      keyState.add(key);
      keysRef.current = {
        x: Number(keyState.has('arrowright') || keyState.has('d')) - Number(keyState.has('arrowleft') || keyState.has('a')),
        y: Number(keyState.has('arrowdown') || keyState.has('s')) - Number(keyState.has('arrowup') || keyState.has('w')),
      };
      if (key === ' ' && screen === 'game' && !dialogue && !cardOpen && !mapOpen) {
        playEffect('button');
        actionRef.current();
      }
    };
    const up = (event: KeyboardEvent) => {
      keyState.delete(event.key.toLowerCase());
      keysRef.current = {
        x: Number(keyState.has('arrowright') || keyState.has('d')) - Number(keyState.has('arrowleft') || keyState.has('a')),
        y: Number(keyState.has('arrowdown') || keyState.has('s')) - Number(keyState.has('arrowup') || keyState.has('w')),
      };
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [dialogue, revealed, selectedChoice, memoryIndex, cardOpen, mapOpen, screen]);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    let uiAccumulator = 0;
    const animate = (now: number) => {
      const raw = Math.min((now - last) / 1000, 0.05);
      last = now;
      const dt = DebugPanel.frame(raw);
      const actor = actorRef.current;
      let current = runRef.current;
      const ctx = canvasRef.current?.getContext('2d');
      if (dt > 0 && screen === 'game' && !dialogue && !cardOpen && !mapOpen) {
        timeRef.current += dt;
        cooldownRef.current = Math.max(0, cooldownRef.current - dt);
        actor.invincible = Math.max(0, actor.invincible - dt);
        if (current.chapter === 'market' && current.droppedFish.length) {
          const droppedFish = current.droppedFish.filter((fish) => fish.expiresAt > Date.now());
          if (droppedFish.length !== current.droppedFish.length) {
            commit({ droppedFish });
            current = runRef.current;
            flashStatus(Text.fishDropExpired);
          }
        }
        if (current.chapter === 'market' && current.fishBundleStarted && current.heldFish === 0 && current.droppedFish.length === 0 && current.delivered === 0) showFishFailure();
        if (current.chapter === 'construction' && current.droppedLunches.length) {
          const droppedLunches = current.droppedLunches.filter((lunch) => lunch.expiresAt > Date.now());
          if (droppedLunches.length !== current.droppedLunches.length) {
            commit({ droppedLunches });
            current = runRef.current;
            flashStatus(Text.lunchRecoveredExpired);
          }
        }
        if (current.chapter === 'construction' && current.lunchBundleStarted && current.heldLunches === 0 && current.droppedLunches.length === 0 && !current.constructionDelivered) showConstructionFailure();
        if (current.chapter === 'market') {
          cartsRef.current.forEach((cart) => {
            const speed = T.traffic[cart.speedKey];
            cart.x += speed * dt;
            const width = WORLD.width;
            if (cart.x < -cart.w) cart.x = width + cart.w;
            if (cart.x > width + cart.w) cart.x = -cart.w;
          });
        }
        let dx = current.chapter === 'home' ? 0 : keysRef.current.x;
        let dy = current.chapter === 'home' ? 0 : keysRef.current.y;
        if (dx || dy) pathRef.current = [];
        if (!dx && !dy && pathRef.current.length) {
          const waypoint = pathRef.current[0];
          const gapX = waypoint.x - actor.x;
          const gapY = waypoint.y - actor.y;
          const length = Math.hypot(gapX, gapY);
          if (length < 2) pathRef.current.shift();
          else { dx = gapX / length; dy = gapY / length; }
        }
        const length = Math.hypot(dx, dy) || 1;
        dx /= length;
        dy /= length;
        const moveX = dx * T.player.speed * dt;
        const moveY = dy * T.player.speed * dt;
        const nextX = actor.x + moveX;
        const nextY = actor.y + moveY;
        const canMove = current.chapter === 'home'
          ? (x: number, y: number) => x > T.advanced.worldEdgeInset && x < WORLD.width - T.advanced.worldEdgeInset && y > 12 && y < WORLD.height - 9
          : current.chapter === 'river'
            ? (x: number, y: number) => x > T.advanced.worldEdgeInset && x < WORLD.width - T.advanced.worldEdgeInset && y > 12 && y < WORLD.height - 9
          : current.chapter === 'park'
            ? (x: number, y: number) => canStandInPark(x, y, current.parkRewarded)
            : current.chapter === 'construction'
              ? (x: number, y: number) => canStandInConstruction(x, y, current.constructionRewarded)
            : canMoveInMarket;
        if (canMove(nextX, actor.y)) actor.x = nextX;
        if (canMove(actor.x, nextY)) actor.y = nextY;
        actor.walking = Boolean(dx || dy);
        if (Math.abs(dx) > 0.01) actor.facing = dx < 0 ? -1 : 1;

        if (current.chapter === 'market' && current.heldFish > 0 && cooldownRef.current <= 0 && actor.invincible <= 0) {
          const hit = cartsRef.current.some((cart) => Math.abs(cart.x - actor.x) < cart.w / 2 + 7 && Math.abs(cart.y - actor.y) < 10);
          if (hit) {
            const droppedFish: FishDrop = { id: Math.max(0, ...current.droppedFish.map((fish) => fish.id)) + 1, x: actor.x, y: actor.y, expiresAt: Date.now() + T.advanced.fishDropLifetimeMs };
            const heldFish = Math.max(0, current.heldFish - 1);
            const drops = [...current.droppedFish, droppedFish];
            actor.x = WORLD.market.fishStart.x;
            actor.y = WORLD.market.fishStart.y;
            actor.invincible = T.player.invincibleMs / 1000;
            cooldownRef.current = T.player.invincibleMs / 1000;
            pathRef.current = [];
            pendingRef.current = null;
            commit({ fish: heldFish > 0, heldFish, droppedFish: drops, x: actor.x, y: actor.y });
            current = runRef.current;
            playEffect('bump');
            flashStatus(Text.fishBumpRemaining.replace('{n}', String(heldFish)));
          }
        }
        if (current.chapter === 'river' && cooldownRef.current <= 0 && actor.invincible <= 0 && riverCollision(actor.x, actor.y, timeRef.current)) {
          const lostShell = current.shellsHeld > 0;
          const riverAccepted = current.riverAccepted;
          const shellsHeld = Math.max(0, current.shellsHeld - Number(lostShell));
          actor.x = WORLD.width / 2;
          actor.y = WORLD.height - 40;
          actor.walking = false;
          actor.invincible = T.player.invincibleMs / 1000;
          cooldownRef.current = T.player.invincibleMs / 1000;
          pathRef.current = [];
          pendingRef.current = null;
          commit({ shellsHeld, shellsCollected: shellsHeld >= 3, x: actor.x, y: actor.y });
          current = runRef.current;
          playEffect('splash');
          if (lostShell) flashStatus(Text.shellBumpRemaining.replace('{n}', String(shellsHeld)));
          else flashStatus(Text.riverSplashEmpty);
          if (shellsHeld === 0 && riverAccepted && lostShell) {
            const retryLines = [Text.duckRetry1, Text.duckRetry2, Text.duckRetry3];
            showDialogue({ speaker: Text.duck, text: retryLines[Math.floor(Math.random() * retryLines.length)], choices: ['retry'] });
          }
        }
        if (current.chapter === 'construction') {
          forkliftHornCooldownRef.current = Math.max(0, forkliftHornCooldownRef.current - dt);
          const forkliftGap = forkliftDistance(actor.x, actor.y, timeRef.current);
          if (forkliftGap < 140 && forkliftHornCooldownRef.current <= 0) {
            playEffect('horn', Math.max(0.08, (140 - forkliftGap) / 120));
            forkliftHornCooldownRef.current = 1.4;
          }
          const warningEvents = constructionWarningEvents(timeRef.current);
          warningEvents.forEach((event) => { if (!constructionWarningRef.current.has(event)) playEffect('warning'); });
          constructionWarningRef.current = new Set(warningEvents);
          const impactEvents = constructionImpactEvents(timeRef.current);
          impactEvents.forEach((event) => { if (!constructionImpactRef.current.has(event)) playEffect('drop'); });
          constructionImpactRef.current = new Set(impactEvents);
          if (cooldownRef.current <= 0 && actor.invincible <= 0) {
            const hit = constructionHitAt(actor.x, actor.y, timeRef.current);
            if (hit) {
              const heldLunches = Math.max(0, current.heldLunches - Number(current.heldLunches > 0));
              const droppedLunches = current.heldLunches > 0
                ? [...current.droppedLunches, { id: Math.max(0, ...current.droppedLunches.map((lunch) => lunch.id)) + 1, x: actor.x, y: actor.y, expiresAt: Date.now() + T.advanced.fishDropLifetimeMs }]
                : current.droppedLunches;
              actor.x = WORLD.construction.workbenchStart.x;
              actor.y = WORLD.construction.workbenchStart.y;
              actor.walking = false;
              actor.invincible = T.player.invincibleMs / 1000;
              cooldownRef.current = T.player.invincibleMs / 1000;
              pathRef.current = [];
              pendingRef.current = null;
              commit({ heldLunches, droppedLunches, x: actor.x, y: actor.y });
              current = runRef.current;
              if (hit === 'forklift') playEffect('bump');
              if (heldLunches || droppedLunches.length) flashStatus(Text.lunchHit.replace('{n}', String(heldLunches)));
            }
          }
        }
        const pending = pendingRef.current;
        if (pending && nearTarget(current, actor, pending)) actionRef.current();
        if (current.chapter === 'home' && current.homeStage === 1 && !pathRef.current.length && Math.hypot(homeApproachPoint(WORLD.width).x - actor.x, homeApproachPoint(WORLD.width).y - actor.y) <= T.player.interactRadius) {
          actor.walking = false;
          homePassMsRef.current = 0;
          commit({ homeStage: 2 });
          current = runRef.current;
        }
        if (current.chapter === 'home' && current.homeStage === 2) {
          homePassMsRef.current += dt * 1000;
          if (homePassMsRef.current >= T.advanced.homePassThroughMs) {
            homePassMsRef.current = 0;
            commit({ homeStage: 3, memoryPieces: 5 });
            current = runRef.current;
            if (current.memoriesSeen.includes(5)) {
              commit({ homeStage: 4 });
              showDialogue(homeDialogueForStage(4, current.catName)!);
            } else revealMemory(5, true);
          }
        }
        if (actor.walking && Math.hypot(moveX, moveY) > 0) {
          // Position is checkpointed at a relaxed cadence, not on every animation frame.
        }
      }
      current = runRef.current;
      if (ctx && current.chapter === 'market') drawMarket(ctx, actor, cartsRef.current, current.delivered, timeRef.current, actionTarget(current), Text.fishDeliveryCount.replace('{n}', String(current.heldFish)), statusMessage, current.droppedFish);
      if (ctx && current.chapter === 'park') drawPark(ctx, actor, current.petals, timeRef.current, actionTarget(current), Text.petalCount.replace('{n}', String(current.petals.length)), statusMessage, current.parkRewarded);
      if (ctx && current.chapter === 'river') drawRiver(ctx, actor, current.shellsHeld, timeRef.current, actionTarget(current), Text.progressOfThree.replace('{n}', String(current.shellsHeld)), statusMessage);
      if (ctx && current.chapter === 'construction') drawConstruction(ctx, actor, current, timeRef.current, actionTarget(current), Text.progressOfThree.replace('{n}', String(current.heldLunches)), statusMessage);
      if (ctx && current.chapter === 'home') drawHome(ctx, actor, timeRef.current, current.homeStage, current.catName, current.homeStage >= 7 ? Array.from(current.catName).length : 0);
      uiAccumulator += raw;
      if (uiAccumulator >= 0.12) {
        uiAccumulator = 0;
        if (screen === 'game' && !dialogue && !cardOpen && !mapOpen) {
          actorRef.current.walking = actorRef.current.walking;
          setUiTick((n) => n + 1);
          const saved = { ...runRef.current, x: Math.round(actorRef.current.x), y: Math.round(actorRef.current.y), fish: actorRef.current.fish, heldFish: actorRef.current.fishCount };
          runRef.current = saved;
          setRun(saved);
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); } catch { /* optional */ }
        }
      }
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [screen, dialogue, cardOpen, mapOpen, commit, flashStatus, showDialogue, showFishFailure, revealMemory, statusMessage]);

  useEffect(() => {
    DebugPanel.box('Cat', () => [{ x: actorRef.current.x - 7, y: actorRef.current.y - 8, w: 14, h: 16, color: WORLD.colors.pink }]);
    DebugPanel.box('Market, park and river hitboxes', () => runRef.current.chapter === 'river' ? riverHitboxes(actorRef.current, runRef.current.shellsHeld, timeRef.current) : runRef.current.chapter === 'park' ? parkHitboxes(actorRef.current, runRef.current.petals) : hitboxList(actorRef.current, cartsRef.current, runRef.current.droppedFish));
    DebugPanel.stat('Fish delivered', () => runRef.current.delivered);
    DebugPanel.stat('Petals found', () => runRef.current.petals.length);
    DebugPanel.stat('Shells carried', () => runRef.current.shellsHeld);
    DebugPanel.stat('Road stamps', () => runRef.current.roadStamps);
    return () => { if (statusTimerRef.current !== undefined) window.clearTimeout(statusTimerRef.current); };
  }, []);

  useEffect(() => {
    if (!dialogue) return;
    const count = Array.from(dialogue.text).length;
    if (revealed >= count) return;
       const timer = window.setTimeout(() => {
         if ((revealed + 1) % 2 === 0) playEffect('typing');
         setRevealed((value) => Math.min(count, value + 1));
       }, 26);
    return () => window.clearTimeout(timer);
  }, [dialogue, revealed]);

  const closeDialogue = useCallback((choice?: Choice) => {
    if (!dialogue) return;
    if (revealed < Array.from(dialogue.text).length) {
      setRevealed(Array.from(dialogue.text).length);
      return;
    }
    if (choice === 'accept') {
      if (runRef.current.chapter === 'construction') {
        commit({ constructionAccepted: true });
        setDialogue(null);
        return;
      }
      if (runRef.current.chapter === 'river') {
        commit({ riverAccepted: true });
        setDialogue(null);
        return;
      }
      if (runRef.current.chapter === 'park') {
        commit({ parkAccepted: true });
        setDialogue(null);
        return;
      }
      commit({ accepted: true });
      showDialogue({ speaker: Text.bird, text: Text.birdOfferThanks, follow: 'accepted' });
      return;
    }
    if (choice === 'later') {
      const chapter = runRef.current.chapter;
      showDialogue({ speaker: chapter === 'construction' ? Text.foreman : chapter === 'river' ? Text.duck : chapter === 'park' ? Text.momo : Text.bird, text: chapter === 'construction' ? Text.foremanLater : chapter === 'river' ? Text.duckLater : chapter === 'park' ? Text.parkLater : Text.birdLater, follow: 'close' });
      return;
    }
    if (choice === 'ask') {
      const chapter = runRef.current.chapter;
      const questions = chapter === 'construction' ? [Text.foremanAsk1, Text.foremanAsk2, Text.foremanAsk3, Text.foremanForeshadow] : chapter === 'river' ? [Text.duckAsk1, Text.duckAsk2, Text.duckAsk3, Text.duckForeshadow] : chapter === 'park' ? [Text.parkAsk1, Text.parkAsk2, Text.parkAsk3, Text.momoForeshadow] : [Text.birdAsk1, Text.birdAsk2, Text.birdAsk3, Text.birdForeshadow];
      showDialogue({ speaker: chapter === 'construction' ? Text.foreman : chapter === 'river' ? Text.duck : chapter === 'park' ? Text.momo : Text.bird, text: questions[Math.floor(Math.random() * questions.length)], follow: chapter === 'construction' ? 'constructionOffers' : chapter === 'river' ? 'riverOffers' : chapter === 'park' ? 'parkOffers' : 'offers' });
      return;
    }
    if (choice === 'next') {
      setDialogue(null);
      const chapter = runRef.current.chapter;
      setRewardChapter(chapter === 'construction' ? 'construction' : chapter === 'river' ? 'river' : chapter === 'park' ? 'park' : 'market');
      const memory = chapter === 'construction' ? 4 : chapter === 'river' ? 3 : chapter === 'park' ? 2 : 1;
      if (chapter === 'construction') commit({ constructionRewarded: true, memoryPieces: 4, roadStamps: 4 });
      else if (chapter === 'river') commit({ riverRewarded: true, memoryPieces: 3, roadStamps: 3 });
      else commit({ parkRewarded: true, demoComplete: true, memoryPieces: 2, roadStamps: 2 });
      setCardOpen(true);
      playEffect('deliver');
      playEffect('unlock');
      playEffect('bump');
      revealMemory(memory, true);
      return;
    }
    if (choice === 'retry') {
      if (runRef.current.chapter === 'market') {
        const spawn = WORLD.market.fishStart;
        fishFailureOpenRef.current = false;
        actorRef.current.x = spawn.x;
        actorRef.current.y = spawn.y;
        actorRef.current.fish = false;
        pathRef.current = [];
        pendingRef.current = null;
        commit({ accepted: true, delivered: 0, fish: false, heldFish: 0, fishBundleStarted: false, droppedFish: [], x: spawn.x, y: spawn.y });
      } else if (runRef.current.chapter === 'river') {
        actorRef.current.x = WORLD.width / 2;
        actorRef.current.y = WORLD.height - 40;
        pathRef.current = [];
        pendingRef.current = null;
        commit({ riverAccepted: true, shellsHeld: 0, shellsCollected: false, x: actorRef.current.x, y: actorRef.current.y });
      } else if (runRef.current.chapter === 'construction') {
        constructionFailureOpenRef.current = false;
        actorRef.current.x = WORLD.construction.workbenchStart.x;
        actorRef.current.y = WORLD.construction.workbenchStart.y;
        pathRef.current = [];
        pendingRef.current = null;
        commit({ constructionAccepted: true, heldLunches: 0, lunchBundleStarted: false, droppedLunches: [], constructionDelivered: false, constructionRewarded: false, constructionComplete: false, x: actorRef.current.x, y: actorRef.current.y });
      }
      setDialogue(null);
      return;
    }
    if (choice === 'map') {
      setDialogue(null);
      const currentChapter = runRef.current.chapter;
      if (currentChapter === 'construction') commit({ constructionComplete: true, memoryPieces: 4, roadStamps: 4 });
      else if (currentChapter === 'river') commit({ riverComplete: true, memoryPieces: 3, roadStamps: 3 });
      else commit({ demoComplete: true, memoryPieces: 2, roadStamps: 2 });
      setScreen('game');
      setMapOpen(true);
      return;
    }
    if (dialogue.follow === 'riverOffers') {
      showDialogue({ speaker: Text.duck, text: Text.duckGreeting, choices: ['accept', 'ask', 'later'] });
      return;
    }
    if (dialogue.follow === 'constructionOffers') {
      showDialogue({ speaker: Text.foreman, text: Text.foremanGreeting, choices: ['accept', 'ask', 'later'] });
      return;
    }
    if (dialogue.follow === 'parkOffers') {
      showDialogue({ speaker: Text.momo, text: Text.parkGreeting, choices: ['accept', 'ask', 'later'] });
      return;
    }
    if (dialogue.follow === 'offers') {
      showDialogue({ speaker: Text.bird, text: Text.birdIntro, choices: ['accept', 'ask', 'later'] });
      return;
    }
    if (dialogue.follow === 'unlock') {
      setDialogue(null);
      commit({ unlocked: true, memoryPieces: 1, roadStamps: 1 });
      setRewardChapter('market');
      setCardOpen(true);
      playEffect('unlock');
      playEffect('bump');
      revealMemory(1, true);
      return;
    }
    if (dialogue.follow === 'homeStart') {
      enterHome();
      return;
    }
    if (dialogue.follow === 'homeNameInput') {
      commit({ homeStage: 5 });
      setDialogue(null);
      setNameEntryOpen(true);
      return;
    }
    if (dialogue.follow === 'homeAdvance') {
      const nextStage = runRef.current.homeStage + 1;
      commit({ homeStage: nextStage });
      showDialogue(homeDialogueForStage(nextStage, runRef.current.catName)!);
      return;
    }
    if (dialogue.follow === 'homeCredits') {
      commit({ homeStage: 14, homeComplete: true, constructionComplete: true, memoryPieces: 5, roadStamps: 4 });
      setDialogue(null);
      setScreen('finish');
      return;
    }
    if (dialogue.follow === 'close' || dialogue.follow === 'accepted') {
      setDialogue(null);
      return;
    }
    setDialogue(null);
  }, [dialogue, revealed, commit, showDialogue, revealMemory, enterHome]);

  const chapterUI = run.chapter === 'home' ? null : chapterPresentation(run, actorRef.current);

  const joystick = bindJoystick(keysRef);

  const routeToTarget = () => {
    const target = actionTarget(runRef.current);
    const point = targetPoint(runRef.current, target);
    setDestination(point.x, point.y, target);
  };

  const mute = () => {
    const next = toggleMute();
    setMuted(next);
    if (!next) playEffect('button');
  };
  const closeCard = () => setCardOpen(false);
  const choiceText = (choice: Choice) => choiceLabel(choice, runRef.current);

  return (
    <main className="game-page">
      <section className={`handheld ${screen === 'title' ? 'handheld-title' : ''}`}>
        <header className="topbar">
          <div className="brand"><PixelCat small /><span>{Text.title}</span></div>
          <div className="header-actions">
            <button className="mute-button header-mute pixel-button" data-ui aria-label={muted ? Text.muted : Text.unmuted} onClick={mute}>{muted ? '🔇' : '🔊'}</button>
            <button className="map-button pixel-button" data-ui onClick={() => setMapOpen(true)} style={{ display: screen === 'title' || (screen === 'finish' && run.homeComplete) ? 'none' : undefined }}>{Text.map}</button>
          </div>
        </header>

        {screen === 'title' ? <TitleScreen hasSave={hasSave} onContinue={beginContinue} onNewGame={beginNewGame} />
          : screen === 'finish' ? <FinishScreen run={run} onOpenMap={() => setMapOpen(true)} onRestart={beginNewGame} onOpenAlbum={() => setMemoryAlbumOpen(true)} />
            : run.chapter === 'home' ? <HomeSceneScreen canvasWidth={canvasWidth} canvasRef={canvasRef} gameWindowRef={gameWindowRef} roadStamps={run.roadStamps} homeStage={run.homeStage} homeComplete={run.homeComplete} onApproach={approachHome} onOpenAlbum={() => setMemoryAlbumOpen(true)} onRestart={beginNewGame} />
              : chapterUI && <GameSceneScreen presentation={chapterUI} canvasWidth={canvasWidth} canvasRef={canvasRef} gameWindowRef={gameWindowRef} onCanvasTap={(event) => moveToCanvasTap(event, runRef.current, setDestination)} onJoystickStart={joystick.start} onJoystickMove={joystick.move} onJoystickEnd={joystick.end} onAction={() => actionRef.current()} onRoute={routeToTarget} onRestart={beginNewGame} />}

        {dialogue && <DialoguePanel dialogue={dialogue} revealed={revealed} selectedChoice={selectedChoice} onChoiceFocus={setSelectedChoice} onAdvance={closeDialogue} choiceText={choiceText} />}
        {cardOpen && <UnlockCard variant={rewardChapter} stampCount={run.roadStamps} onClose={() => {
          closeCard();
        }} onView={() => {
          closeCard();
          const memory = rewardChapter === 'market' ? 1 : rewardChapter === 'park' ? 2 : rewardChapter === 'river' ? 3 : 4;
          revealMemory(memory);
        }} />}
        {mapOpen && <MapPanel run={run} onClose={() => setMapOpen(false)} onOpenAlbum={() => { setMapOpen(false); setMemoryAlbumOpen(true); }} />}
        {memoryAlbumOpen && <MemoryAlbum memoryPieces={run.memoryPieces} catName={run.catName} onSelect={(index) => revealMemory(index)} onClose={() => setMemoryAlbumOpen(false)} />}
        {memoryIndex !== null && <MemoryFlashback key={memoryIndex} index={memoryIndex} catName={run.catName} onContinue={continueMemory} />}
        {nameEntryOpen && <NameEntryPanel onSubmit={submitCatName} />}
        {sewingActive && <SewingOverlay name={run.catName} onDone={completeSewing} />}
      </section>
      <span className="screen-reader-only" aria-live="polite">{statusMessage} {uiTick}</span>
    </main>
  );
}
