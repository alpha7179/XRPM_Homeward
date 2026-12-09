import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import Text from '../locales/ko.json';
import type { InputMode, StageHud, StageSfx, StageText } from './minigames/types';
import type { ViewportLayout } from './seaScentViewport';

export type StageCard = { title: string; text: string };
export type StageAsk = { label: string; question: string; options: string[] };
export type StageView = { phase: 'card' | 'play' | 'result'; card: StageCard | null; ask: StageAsk | null; pad: 'hide' | 'puz' | 'walk' | null; hud: StageHud; sfx: StageSfx | null; text: StageText };
export type PadKey = 'l' | 'r' | 'hide' | 'reset' | 'hint' | 'go';

const SFX_FONT = { big: 44, small: 20, whisper: 19 } as const;

export function SeaStageOverlay({ view, layout, inputMode, onCard, onAnswer, onPad, padLabels }: {
  view: StageView; layout: ViewportLayout; inputMode: InputMode; onCard: () => void; onAnswer: (index: number) => void;
  onPad: (key: PadKey, down: boolean) => void; padLabels: { reset: string; hint: string | null; go: string | null };
}) {
  const { hud, sfx, card, text } = view;
  const chip = inputMode === 'keys' ? text.chipKeys : text.chipTouch;
  const cardKey = (event: ReactKeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onCard(); } };
  return <>
    <div className="sea-hud sea-stage-hud" aria-live="polite">
      <div className="sea-hud-row">
        <div className="sea-chip sea-chapter">{hud.chapter}</div>
        {hud.stat && <div className="sea-chip sea-stage-stat">{hud.stat}</div>}
      </div>
      <div className="sea-chip sea-quest">{hud.quest}</div>
      {hud.meters.length > 0 && <div className="sea-stage-meters">
        {hud.meters.map((meter) => <div className="sea-stage-meter" key={meter.label}>
          <span>{meter.label}</span>
          <div className="sea-stage-track"><i style={{ width: `${Math.round(Math.max(0, Math.min(1, meter.frac)) * 100)}%`, background: meter.color }} /></div>
        </div>)}
      </div>}
      {hud.tags.length > 0 && <div className="sea-stage-tags">
        {hud.tags.map((tag, index) => <span key={index} className={`sea-stage-tag${tag.on ? ' on' : ''}`} style={tag.color ? { '--tag': tag.color } as React.CSSProperties : undefined}>{tag.label}</span>)}
      </div>}
      {view.phase === 'play' && <div className="sea-chip sea-stage-ctrl">{chip}</div>}
    </div>
    {sfx && view.phase === 'play' && <span key={sfx.text} className={`sea-cutscene-sfx ${sfx.size}`} aria-hidden="true" style={{
      top: `calc(50% + ${(sfx.y + Math.floor(layout.offY) - layout.logicalH / 2) * layout.scale}px)`,
      fontSize: `${SFX_FONT[sfx.size] * layout.uiScale}px`,
    }}>{sfx.text}</span>}
    {view.phase === 'play' && !card && !view.ask && view.pad && <StagePad kind={view.pad} inputMode={inputMode} onPad={onPad} labels={padLabels} />}
    {view.ask && <div className="sea-route-choice sea-stage-ask">
      <div className="sea-route-question"><small>{view.ask.label}</small>{view.ask.question}</div>
      <div className="sea-route-options">
        {view.ask.options.map((option, index) => <button key={option} className="sea-choice-button" data-ui onClick={() => onAnswer(index)}><span>{option}</span></button>)}
      </div>
    </div>}
    {card && <div className="sea-chapter-card sea-stage-card" role="button" tabIndex={0} aria-label={Text.seaCardContinue} onPointerDown={onCard} onKeyDown={cardKey} data-ui>
      {card.title && <h2>{card.title}</h2>}
      <p>{card.text}</p>
      <small>{inputMode === 'keys' ? Text.seaStageContinueKeys : Text.seaCardContinue}</small>
    </div>}
  </>;
}

// On-screen buttons: ◀ ▶ (held) for side-view stages on touch screens, hide (held), and puzzle buttons.
function StagePad({ kind, inputMode, onPad, labels }: { kind: 'hide' | 'puz' | 'walk'; inputMode: InputMode; onPad: (key: PadKey, down: boolean) => void; labels: { reset: string; hint: string | null; go: string | null } }) {
  const hold = (key: PadKey) => ({
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => { event.preventDefault(); try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* capture is optional */ } onPad(key, true); },
    onPointerUp: () => onPad(key, false), onPointerCancel: () => onPad(key, false), onLostPointerCapture: () => onPad(key, false),
    onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
  });
  if (kind === 'puz') return <div className="sea-stage-pad puz">
    <button className="sea-stage-padbtn wide" data-ui onClick={() => onPad('reset', true)}>{labels.reset}</button>
    {labels.hint && <button className="sea-stage-padbtn wide" data-ui onClick={() => onPad('hint', true)}>{labels.hint}</button>}
    {labels.go && <button className="sea-stage-padbtn wide go" data-ui onClick={() => onPad('go', true)}>{labels.go}</button>}
  </div>;
  if (inputMode !== 'touch') return null;
  return <div className="sea-stage-pad">
    <div className="sea-stage-padgrp">
      <button className="sea-stage-padbtn" data-ui aria-label={Text.seaPadLeft} {...hold('l')}>◀</button>
      <button className="sea-stage-padbtn" data-ui aria-label={Text.seaPadRight} {...hold('r')}>▶</button>
    </div>
    {kind === 'hide' && <button className="sea-stage-padbtn hide" data-ui {...hold('hide')}>{Text.seaPadHide}</button>}
  </div>;
}
