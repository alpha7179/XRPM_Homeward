import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import Text from '../locales/ko.json';
import { WORLD } from './adventureConfig';
import { performConstructionAction } from './constructionQuest';
import type { Dialogue, Run, Target } from './gameTypes';
import type { Point, WorldActor } from './marketWorld';
import { actionTarget, nearTarget, targetPoint } from './runState';
import { playEffect } from './sound';
import { resolvePath } from './navigation';

type ActionRefs = {
  runRef: MutableRefObject<Run>;
  actorRef: MutableRefObject<WorldActor>;
  pathRef: MutableRefObject<Point[]>;
  pendingRef: MutableRefObject<Target | null>;
  timeRef: MutableRefObject<number>;
};

type ActionOptions = ActionRefs & {
  commit: (patch: Partial<Run>) => void;
  showDialogue: (dialogue: Dialogue) => void;
  clearDialogue: () => void;
  setMapOpen: Dispatch<SetStateAction<boolean>>;
  flashStatus: (message: string) => void;
  enterRiver: () => void;
  enterConstruction: () => void;
};

export function createWorldAction(options: ActionOptions) {
  const { runRef, actorRef, pathRef, pendingRef, timeRef, commit, showDialogue, clearDialogue, setMapOpen, flashStatus, enterRiver, enterConstruction } = options;
  const parkAction = (target: Target) => {
    const current = runRef.current;
    if (target === 'momo') {
      if (!current.parkAccepted) showDialogue({ speaker: Text.momo, text: Text.parkGreeting, choices: ['accept', 'ask', 'later'] });
      else if (current.petals.length >= 3) showDialogue({ speaker: Text.momo, text: Text.parkThanks, choices: ['next'] });
      else showDialogue({ speaker: Text.momo, text: Text.parkAsk1, follow: 'close' });
      return;
    }
    if (!target.startsWith('petal-') || !current.parkAccepted) return;
    const id = Number(target.slice(6));
    if (current.petals.includes(id)) return;
    const petals = [...current.petals, id].sort((a, b) => a - b);
    commit({ petals });
    playEffect('pickup');
    flashStatus(Text.petalFound.replace('{n}', String(petals.length)));
  };

  const riverAction = (target: Target) => {
    const current = runRef.current;
    if (target === 'riverGate' && current.riverRewarded) { enterConstruction(); return; }
    if (target === 'duck') {
      if (!current.riverAccepted) showDialogue({ speaker: Text.duck, text: Text.duckGreeting, choices: ['accept', 'ask', 'later'] });
      else if (current.shellsHeld === 3) showDialogue({ speaker: Text.duck, text: Text.duckThanks, choices: ['next'] });
      else showDialogue({ speaker: Text.duck, text: Text.duckRepeat, follow: 'close' });
      return;
    }
    if (target !== 'shells' || !current.riverAccepted || current.shellsHeld >= 3) return;
    commit({ shellsHeld: 3, shellsCollected: true });
    playEffect('pickup');
    flashStatus(Text.shellsPicked);
  };

  return () => {
    const current = runRef.current;
    if (current.chapter === 'home') return;
    const actor = actorRef.current;
    const target = pendingRef.current && nearTarget(current, actor, pendingRef.current) ? pendingRef.current : actionTarget(current);
    if (!nearTarget(current, actor, target)) {
      const destination = targetPoint(current, target);
      pathRef.current = resolvePath(current, actor, destination.x, destination.y, target, false, timeRef.current).path;
      pendingRef.current = target;
      return;
    }
    pathRef.current = [];
    pendingRef.current = null;
    if (current.chapter === 'river') { riverAction(target); return; }
    if (current.chapter === 'construction') {
      performConstructionAction(target, current, commit, showDialogue, flashStatus);
      return;
    }
    if (current.chapter === 'park') {
      if (target === 'bridge' && current.parkRewarded) { enterRiver(); return; }
      parkAction(target);
      return;
    }
    if (target === 'bird') {
      if (!current.accepted) showDialogue({ speaker: Text.bird, text: Text.birdIntro, choices: ['accept', 'ask', 'later'] });
      else showDialogue({ speaker: Text.bird, text: Text.birdRepeat, follow: 'offers' });
      return;
    }
    if (target === 'fish') {
      if (current.heldFish >= 3) return;
      commit({ fish: true, heldFish: 3, fishBundleStarted: true });
      playEffect('pickup');
      flashStatus(Text.fishPicked);
      return;
    }
    if (target.startsWith('dropped-fish-')) {
      const fishId = Number(target.slice(13));
      if (current.heldFish >= 3) return;
      const droppedFish = current.droppedFish.filter((drop) => drop.id !== fishId);
      if (droppedFish.length === current.droppedFish.length) return;
      const heldFish = Math.min(3, current.heldFish + 1);
      commit({ droppedFish, heldFish, fish: heldFish > 0 });
      playEffect('pickup');
      flashStatus(Text.fishRecovered.replace('{n}', String(heldFish)));
      return;
    }
    if (target === 'otter') {
      if (current.heldFish < 3 || current.droppedFish.length || current.delivered >= 3) return;
      const delivered = 3;
      commit({ delivered, fish: false, heldFish: 0 });
      playEffect('deliver');
      showDialogue({ speaker: Text.otter, text: Text.otterThanks, follow: 'unlock' });
      return;
    }
    if (target === 'gate' && current.unlocked) {
      actor.x = WORLD.width / 2;
      actor.y = 376;
      actor.fish = false;
      actor.walking = false;
      pathRef.current = [];
      pendingRef.current = null;
      commit({ gateEntered: true, chapter: 'park', accepted: false, fish: false, x: actor.x, y: actor.y });
      setMapOpen(false);
      clearDialogue();
      flashStatus(Text.chapterToast);
      playEffect('door');
    }
  };
}
