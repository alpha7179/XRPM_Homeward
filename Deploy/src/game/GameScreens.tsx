import type { PointerEvent, RefObject } from 'react';
import Text from '../locales/ko.json';
import type { ChapterPresentation } from './chapterPresentation';
import type { Run } from './gameTypes';
import PixelCat from './PixelCat';
import { WORLD } from './adventureConfig';

export function TitleScreen({ hasSave, onContinue, onNewGame }: { hasSave: boolean; onContinue: () => void; onNewGame: () => void }) {
  return <section className="title-screen">
    <div className="night-art" aria-hidden="true"><div className="moon" /><div className="cityline cityline-back" /><div className="cityline cityline-front" /><div className="title-cat"><PixelCat /></div><span className="title-star star-one">✦</span><span className="title-star star-two">✦</span><span className="title-star star-three">✧</span></div>
    <p className="english-tag">{Text.subtitle}</p><h1>{Text.title}</h1><p className="title-copy">{Text.titlePrompt}</p>
    <div className="title-buttons">{hasSave && <button className="start-button pixel-button" data-ui onClick={onContinue}>{Text.resume}</button>}<button className="start-button pixel-button" data-ui onClick={onNewGame}>{hasSave ? Text.newGame : Text.start}</button></div>
    <p className="save-hint">{hasSave ? Text.resumeHint : Text.homeHint}</p>
  </section>;
}

export function FinishScreen({ run, onOpenMap, onRestart, onOpenAlbum }: { run: Run; onOpenMap: () => void; onRestart: () => void; onOpenAlbum: () => void }) {
  const isHome = run.homeComplete;
  if (isHome) return <section className="finish-screen home-credits-screen">
    <div className="finish-badge"><PixelCat /></div><span className="english-tag">{Text.homeCreditsTitle}</span>
    <h1>{Text.homeEndingLine}</h1>
    <p className="home-credits-names">{Text.homeCreditsNames}</p>
    <button className="start-button pixel-button" data-ui onClick={onRestart}>{Text.homeRestart}</button>
    <button className="start-button pixel-button secondary-finish-button" data-ui onClick={onOpenAlbum}>{Text.homeAlbumButton}</button>
  </section>;
  const title = run.constructionComplete ? Text.trialDone : run.riverComplete ? Text.riverFinish : Text.trialDone;
  const body = run.constructionComplete ? Text.trialBody : run.riverComplete ? Text.riverFinishBody : Text.trialBody;
  return <section className="finish-screen">
    <div className="finish-badge"><PixelCat /></div><span className="english-tag">{isHome ? Text.neighborhood : Text.finish}</span><h1>{title}</h1><p>{body}</p>
    <div className="memory-stamp">✦　{Text.memoryCount.replace('{n}', String(run.memoryPieces))}</div>
    <button className="start-button pixel-button" data-ui onClick={onOpenMap}>{Text.mapReturn}</button>
  </section>;
}

export function GameSceneScreen({
  presentation, canvasWidth, canvasRef, gameWindowRef, onCanvasTap, onJoystickStart, onJoystickMove, onJoystickEnd, onAction, onRoute, onRestart,
}: {
  presentation: ChapterPresentation;
  canvasWidth: number;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  gameWindowRef: RefObject<HTMLElement | null>;
  onCanvasTap: (event: PointerEvent<HTMLCanvasElement>) => void;
  onJoystickStart: (event: PointerEvent<HTMLButtonElement>) => void;
  onJoystickMove: (event: PointerEvent<HTMLButtonElement>) => void;
  onJoystickEnd: () => void;
  onAction: () => void;
  onRoute: () => void;
  onRestart: () => void;
}) {
  return <>
    <section className="chapter-row"><div className="chapter-name">{presentation.chapter}</div><div className="progress-dots" aria-label={presentation.progressLabel}>{[0, 1, 2, 3, 4].map((index) => <i key={index} className={index < presentation.filled ? 'filled' : ''} />)}</div></section>
    <section className="game-window" ref={gameWindowRef}><div className="weather-label">{presentation.weather}</div><canvas ref={canvasRef} draggable={false} width={canvasWidth} height={WORLD.height} onPointerDown={onCanvasTap} aria-label={presentation.alt} data-ui />{presentation.carry && <div className="fish-carry-tag">{presentation.carry}</div>}<div className="quest-tag"><span className="quest-pin">✦</span>{presentation.tag}</div></section>
    <section className="quest-strip"><div><span>{Text.questCurrent}</span><strong>{presentation.quest}</strong></div><b>{presentation.step}</b></section>
    <p className="help-line">{presentation.help}</p>
    <section className="controls-row" aria-label={Text.talk}>
      <button className="joystick pixel-button" data-ui aria-label={Text.moveControl} onPointerDown={onJoystickStart} onPointerMove={onJoystickMove} onPointerUp={onJoystickEnd} onPointerCancel={onJoystickEnd}><span className="joy-cross">✣</span><span className="joy-label">{Text.moveControl}</span></button>
      <div className="control-tip">{Text.far}</div><button className={`action-button pixel-button ${presentation.isNear ? 'action-ready' : 'action-far'}`} data-ui onClick={onAction}><span className="paw">🐾</span><strong>{presentation.actionLabel}</strong></button>
    </section>
    <footer className="bottom-actions"><button className="text-button target-button" data-ui onClick={onRoute}>{Text.toTarget}</button><button className="text-button reset-button" data-ui onClick={onRestart}>{Text.restart}</button></footer>
  </>;
}

export function HomeSceneScreen({ canvasWidth, canvasRef, gameWindowRef, roadStamps, homeStage, homeComplete, onApproach, onOpenAlbum, onRestart }: { canvasWidth: number; canvasRef: RefObject<HTMLCanvasElement | null>; gameWindowRef: RefObject<HTMLElement | null>; roadStamps: number; homeStage: number; homeComplete: boolean; onApproach: () => void; onOpenAlbum: () => void; onRestart: () => void }) {
  return <section className="home-game-screen">
    <section className="chapter-row"><div className="chapter-name">{Text.chapterHome}</div><div className="home-stamp-count">✦ {Text.stampsCount.replace('{n}', String(roadStamps))}</div></section>
    <section className="game-window home-game-window" ref={gameWindowRef}><div className="weather-label">{Text.weatherHome}</div><canvas ref={canvasRef} draggable={false} width={canvasWidth} height={WORLD.height} aria-label={Text.neighborhood} data-ui /><div className="quest-tag"><span className="quest-pin">✦</span>{Text.homeQuestTag}</div></section>
    <p className="help-line home-help">{homeComplete ? Text.homeResumeHint : homeStage === 0 ? Text.homeApproachHint : Text.homeSafeHint}</p>
    <div className="home-actions">
      {homeStage === 0 && !homeComplete && <button className="start-button pixel-button" data-ui onClick={onApproach}>{Text.homeApproachButton}</button>}
      <button className="start-button pixel-button home-album-button" data-ui onClick={onOpenAlbum}>{Text.homeAlbumButton}</button>
      {homeComplete && <button className="start-button pixel-button secondary-finish-button" data-ui onClick={onRestart}>{Text.homeRestart}</button>}
    </div>
  </section>;
}
