import Text from '../locales/ko.json';
import type { Dialogue } from './gameTypes';

export function homeDialogueForStage(stage: number, catName: string): Dialogue | null {
  if (stage === 4) return { speaker: Text.postOfficeGrandma, text: Text.homeGrandmaForgetName, follow: 'homeNameInput' };
  if (stage === 7) return { speaker: Text.littleNeighbor, text: Text.homeChildCallsName.replace('{name}', catName), follow: 'homeAdvance' };
  if (stage === 8) return { speaker: Text.bird, text: Text.homeBirdFarewell, portrait: 'bird', follow: 'homeAdvance' };
  if (stage === 9) return { speaker: Text.momo, text: Text.homeMomoFarewell, follow: 'homeAdvance' };
  if (stage === 10) return { speaker: Text.duck, text: Text.homeDuckFarewell, follow: 'homeAdvance' };
  if (stage === 11) return { speaker: Text.raccoonFarewellSpeaker, text: Text.homeRaccoonFarewell, follow: 'homeAdvance' };
  if (stage === 12) return { speaker: Text.littleNeighbor, text: Text.homeChildFeedsBowl, follow: 'homeAdvance' };
  if (stage === 13) return { speaker: Text.postOfficeGrandma, text: Text.homeGrandmaThanks, follow: 'homeCredits' };
  return null;
}
