import Text from '../locales/ko.json';
import { constructionPresentation } from './constructionQuest';
import { Run } from './gameTypes';
import { WorldActor } from './marketWorld';
import { actionTarget, nearTarget } from './runState';

export function chapterPresentation(run: Run, actor: WorldActor) {
  const active = actionTarget(run);
  const isNear = run.chapter === 'construction' && run.constructionComplete ? false : nearTarget(run, actor, active);
  if (run.chapter === 'construction') {
    return { active, isNear, ...constructionPresentation(run, active), chapter: Text.chapterConstruction, weather: Text.weatherConstruction, alt: Text.road, filled: 4, progressLabel: Text.progressFourOfFive, carry: run.heldLunches ? Text.lunchCarry.replace('{n}', String(run.heldLunches)) : '' };
  }
  if (run.chapter === 'river') {
    return { active, isNear, actionLabel: active === 'duck' ? Text.talk : active === 'riverGate' ? Text.enter : Text.pick, help: !run.riverAccepted ? Text.helpRiverMeet : run.riverRewarded ? Text.helpRiverBridge : run.shellsHeld === 3 ? Text.helpRiverReturn : Text.helpRiverCross, quest: !run.riverAccepted ? Text.questRiverMeet : run.riverRewarded ? Text.questRiverMove : run.shellsHeld === 3 ? Text.questRiverReturn : Text.questRiverCollect, step: !run.riverAccepted ? Text.progressOfThree.replace('{n}', '0') : run.riverRewarded ? Text.progressOfThree.replace('{n}', '3') : Text.progressOfThree.replace('{n}', String(run.shellsHeld)), chapter: Text.chapterRiver, weather: Text.weatherRiver, alt: Text.river, filled: 3, progressLabel: Text.progressThreeOfFive, tag: run.riverRewarded ? Text.riverGateTag : Text.riverQuestTag, carry: run.shellsHeld ? Text.shellCarry.replace('{n}', String(run.shellsHeld)) : '' };
  }
  if (run.chapter === 'park') {
    return { active, isNear, actionLabel: active === 'momo' ? Text.talk : active === 'bridge' ? Text.cross : Text.pick, help: !run.parkAccepted ? Text.helpParkMeet : run.parkRewarded ? Text.helpParkBridge : run.petals.length >= 3 ? Text.helpParkGive : Text.helpParkFind, quest: !run.parkAccepted ? Text.questParkMeet : run.parkRewarded ? Text.questParkMove : run.petals.length >= 3 ? Text.parkReturnQuest : Text.questParkFind, step: !run.parkAccepted ? Text.progressOfThree.replace('{n}', '0') : run.parkRewarded ? Text.progressOfThree.replace('{n}', '3') : Text.progressOfThree.replace('{n}', String(run.petals.length)), chapter: Text.chapterPark, weather: Text.weatherPark, alt: Text.park, filled: 2, progressLabel: Text.progressTwoOfFive, tag: run.parkRewarded ? Text.parkBridgeTag : Text.parkQuestTag, carry: '' };
  }
  return { active, isNear, actionLabel: active === 'bird' ? Text.talk : active === 'fish' ? Text.bite : active.startsWith('dropped-fish-') ? Text.pick : active === 'otter' ? Text.give : Text.enter, help: !run.accepted ? Text.helpMeet : run.delivered >= 3 ? Text.helpDone : Text.helpFishRisk, quest: !run.accepted ? Text.questMeet : run.delivered >= 3 ? Text.questComplete : Text.fishDeliveryCount.replace('{n}', String(run.heldFish)), step: !run.accepted ? Text.stepTalk : run.delivered >= 3 ? Text.stepDeliver : Text.progressOfThree.replace('{n}', String(run.heldFish)), chapter: Text.chapter, weather: Text.weatherMarket, alt: Text.market, filled: run.delivered + (run.accepted ? 1 : 0), progressLabel: Text.progressOfThree.replace('{n}', String(run.delivered)), tag: Text.marketTag, carry: run.heldFish ? Text.fishCarry.replace('{n}', String(run.heldFish)) : '' };
}

export type ChapterPresentation = ReturnType<typeof chapterPresentation>;
