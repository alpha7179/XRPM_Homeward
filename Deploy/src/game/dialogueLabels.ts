import Text from '../locales/ko.json';
import type { Choice, Run } from './gameTypes';

export function choiceLabel(choice: Choice, run: Run) {
  if (choice === 'accept') return run.chapter === 'river' ? Text.choiceRiverAccept : run.chapter === 'park' ? Text.choiceParkAccept : Text.choiceAccept;
  if (choice === 'ask') return Text.choiceAsk;
  if (choice === 'later') return Text.choiceLater;
  if (choice === 'next') return Text.choiceNextRoad;
  if (choice === 'retry') return Text.choiceRetry;
  return Text.choiceMap;
}
