import Text from '../locales/ko.json';
import { playEffect } from './sound';
import type { Dialogue, Run, Target } from './gameTypes';

export type ConstructionPresentation = { actionLabel: string; help: string; quest: string; step: string; tag: string };

export function performConstructionAction(target: Target, current: Run, commit: (patch: Partial<Run>) => void, showDialogue: (dialogue: Dialogue) => void, flashStatus: (message: string) => void) {
  if (current.constructionComplete) return;
  if (target === 'foreman') {
    if (!current.constructionAccepted) {
      showDialogue({ speaker: Text.foreman, text: Text.foremanGreeting, choices: ['accept', 'ask', 'later'] });
    } else if (current.heldLunches >= 3 && !current.droppedLunches.length) {
      commit({ constructionDelivered: true, heldLunches: 0, lunchBundleStarted: false, droppedLunches: [] });
      showDialogue({ speaker: Text.foreman, text: Text.foremanThanks, choices: ['next'] });
    } else {
      showDialogue({ speaker: Text.foreman, text: Text.foremanRepeat, follow: 'close' });
    }
    return;
  }
  if (target === 'lunches' && current.constructionAccepted && !current.constructionDelivered && current.heldLunches < 3) {
    commit({ heldLunches: 3, lunchBundleStarted: true });
    playEffect('pickup');
    flashStatus(Text.lunchesPicked);
    return;
  }
  if (target.startsWith('dropped-lunch-') && !current.constructionDelivered && current.heldLunches < 3) {
    const id = Number(target.slice(14));
    const droppedLunches = current.droppedLunches.filter((lunch) => lunch.id !== id);
    if (droppedLunches.length === current.droppedLunches.length) return;
    const heldLunches = Math.min(3, current.heldLunches + 1);
    commit({ droppedLunches, heldLunches });
    playEffect('pickup');
    flashStatus(Text.lunchRecovered.replace('{n}', String(heldLunches)));
    return;
  }
  if (target === 'constructionGate' && current.constructionRewarded) {
    showDialogue({ speaker: Text.foreman, text: Text.constructionEndDialogue, follow: 'homeStart' });
  }
}

export function constructionPresentation(run: Run, active: Target): ConstructionPresentation {
  const actionLabel = run.constructionComplete ? Text.talk : active === 'foreman'
    ? run.heldLunches === 3 && !run.constructionRewarded ? Text.give : Text.talk
    : active === 'constructionGate' ? Text.enter : Text.pick;
  const help = run.constructionComplete ? Text.helpConstructionDone : !run.constructionAccepted ? Text.helpConstructionMeet
    : run.constructionRewarded ? Text.helpConstructionMove
      : run.heldLunches === 3 ? Text.helpConstructionReturn : Text.helpConstruction;
  const quest = run.constructionComplete ? Text.questConstructionDone : !run.constructionAccepted ? Text.questConstructionMeet
    : run.constructionRewarded ? Text.questConstructionMove
      : run.heldLunches === 3 ? Text.questConstructionReturn : Text.questConstructionCollect;
  const step = !run.constructionAccepted ? Text.progressOfThree.replace('{n}', '0')
    : run.constructionRewarded ? Text.progressOfThree.replace('{n}', '3')
      : Text.progressOfThree.replace('{n}', String(run.heldLunches));
  return { actionLabel, help, quest, step, tag: run.constructionRewarded ? Text.constructionExitTag : Text.constructionQuestTag };
}

export function constructionFailureText() {
  const lines = [Text.foremanRetry1, Text.foremanRetry2, Text.foremanRetry3];
  return lines[Math.floor(Math.random() * lines.length)];
}
