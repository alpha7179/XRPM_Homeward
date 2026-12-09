import Text from '../locales/ko.json';
import type { Choice, Dialogue, Run } from './gameTypes';
import PixelCat from './PixelCat';

export function DialoguePanel({ dialogue, revealed, selectedChoice, onChoiceFocus, onAdvance, choiceText }: { dialogue: Dialogue; revealed: number; selectedChoice: number; onChoiceFocus: (index: number) => void; onAdvance: (choice?: Choice) => void; choiceText: (choice: Choice) => string }) {
  const full = Array.from(dialogue.text);
  const complete = revealed >= full.length;
  return <div className="overlay-shade dialogue-shade" data-ui onPointerDown={() => { if (complete && !dialogue.choices) onAdvance(); }}>
    <section className="dialogue-box pixel-panel" data-ui onPointerDown={(event) => event.stopPropagation()}>
      <div className="speaker-row">{dialogue.portrait === 'bird' ? <span className="pixel-bird-portrait" aria-hidden="true">🐦</span> : <PixelCat small />}<strong>{dialogue.speaker}</strong><span>✦</span></div>
      <p className="dialogue-text" onClick={() => { if (!complete) onAdvance(); }}>{full.slice(0, revealed).join('')}{!complete && <i className="type-cursor" />}</p>
      {complete && dialogue.choices ? <div className="dialogue-choices">{dialogue.choices.map((choice, index) => <button className={`choice-button pixel-button ${index === selectedChoice ? 'choice-selected' : ''}`} data-ui key={choice} onFocus={() => onChoiceFocus(index)} onClick={() => onAdvance(choice)}>{choiceText(choice)}<span>›</span></button>)}</div> : <button className="dialogue-continue" data-ui onClick={() => onAdvance()}>{Text.tapContinue}<span>▼</span></button>}
    </section>
  </div>;
}

export function UnlockCard({ variant, stampCount, onClose, onView }: { variant: 'market' | 'park' | 'river' | 'construction'; stampCount: number; onClose: () => void; onView: () => void }) {
  const title = variant === 'park' ? Text.parkRewardTitle : variant === 'river' ? Text.riverRewardTitle : variant === 'construction' ? Text.constructionRewardTitle : Text.unlockTitle;
  const body = variant === 'park' ? Text.memoryTwoClue : variant === 'river' ? Text.memoryThreeClue : variant === 'construction' ? Text.constructionClue : Text.unlockBody;
  const memory = variant === 'park' ? Text.memoryTwo : variant === 'river' ? Text.memoryThree : variant === 'construction' ? Text.memoryFour : Text.memory;
  return <div className="overlay-shade card-shade"><section className="unlock-card pixel-panel" data-ui>
    <div className="unlock-spark">✦</div><span className="english-tag">{Text.unlockRoad}</span><h2>{title}</h2>
    <strong className="stamp-count">{Text.stampsCount.replace('{n}', String(stampCount))}</strong>
    <div className="memory-art"><span>✦</span><PixelCat small /><span>✦</span></div>
    <p>{body}</p><strong className="memory-label">{memory}</strong>
    {variant === 'park' && <p className="memory-quote">{Text.memoryTwoLine}</p>}
    {variant === 'river' && <p className="memory-quote">{Text.memoryThreeLine}</p>}
    {variant === 'construction' && <p className="memory-quote">{Text.memoryFourLine}</p>}
    <button className="start-button pixel-button" data-ui onClick={onView}>{Text.view}</button>
    <button className="text-button overlay-continue-button" data-ui onClick={onClose}>{Text.continue}</button>
  </section></div>;
}

export function MapPanel({ run, onClose, onOpenAlbum }: { run: Run; onClose: () => void; onOpenAlbum: () => void }) {
  const chapters = [Text.market, Text.park, Text.river, Text.road, Text.neighborhood];
  const statuses: Array<'done' | 'exploring' | 'locked'> = chapters.map((_, index) => {
    if (index === 0) return run.gateEntered ? 'done' : 'exploring';
    if (index === 1) return run.demoComplete ? 'done' : run.chapter === 'park' ? 'exploring' : 'locked';
    if (index === 2) return run.riverComplete ? 'done' : run.chapter === 'river' ? 'exploring' : 'locked';
    if (index === 3) return run.constructionComplete ? 'done' : run.chapter === 'construction' ? 'exploring' : 'locked';
    return run.homeComplete ? 'done' : run.chapter === 'home' ? 'exploring' : 'locked';
  });
  const opened = run.roadStamps;
  const statusLabel = (index: number) => Text[statuses[index]];
  return <div className="overlay-shade map-shade"><section className="map-panel pixel-panel" data-ui>
    <header><div><span className="english-tag">{Text.mapEnglishTag}</span><h2>{Text.mapTitle}</h2></div><button className="map-close pixel-button" data-ui aria-label={Text.mapClose} onClick={onClose}>{Text.mapClose}</button></header>
    <div className="map-open-count">{Text.stampsCount.replace('{n}', String(opened))}</div>
    <div className="chapter-map-list">{chapters.map((chapter, index) => <div className="map-stop-wrap" key={chapter}>
      <div className="map-stop" data-ui>
        <span className="stop-icon">{statuses[index] === 'done' ? '✓' : statuses[index] === 'exploring' ? '●' : '🔒'}</span><strong>{chapter}</strong><small>{statusLabel(index)}</small>
      </div>
      {index < chapters.length - 1 && <div className={`map-path ${index < opened ? 'path-open' : ''}`} />}
    </div>)}</div>
    <p className="map-memory">✦　{Text.memoryCount.replace('{n}', String(run.memoryPieces))}</p>
     <button className="start-button pixel-button album-open-button" data-ui onClick={onOpenAlbum}>{Text.homeAlbumButton}</button>
     <button className="start-button pixel-button" data-ui onClick={onClose}>{Text.continue}</button>
  </section></div>;
}
