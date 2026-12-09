import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import Text from '../locales/ko.json';
import { SPRITES } from './seaScentSprites';
import { drawCutscene, type CutsceneKind } from './seaScentCutscenes';
import { sfxForCaption } from './seaAudio';
import { emoteFor, npcName, toneName, type DialogueChoice, type DialogueView, type NpcId, type Tone } from './seaScentDialogue';
import type { TravelOption, TravelRoute } from './seaScentTravel';
import type { ViewportLayout } from './seaScentViewport';

type Traits = Record<Tone, number>;
type ChoiceEntry = { npcId: NpcId; text: string; tone: Tone; area: number };

const TONE_ORDER: Tone[] = ['kind', 'brave', 'playful', 'curious'];

function PixelPortrait({ spriteKey, className, emotion, emote }: { spriteKey: keyof typeof SPRITES; className: string; emotion?: string; emote?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvasSize = Math.max(16, SPRITES[spriteKey].width, SPRITES[spriteKey].height);
  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const sprite = SPRITES[spriteKey];
    // Sprites larger than 16px (the 20x18 dog) get a square canvas of their own size so they are not cropped or squashed.
    ctx.canvas.width = canvasSize; ctx.canvas.height = canvasSize;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvasSize, canvasSize);
    ctx.drawImage(sprite, (canvasSize - sprite.width) >> 1, canvasSize - sprite.height);
  }, [spriteKey, canvasSize]);
  return <div className={`sea-vn-portrait ${className} ${emotion || ''}`}>
    <canvas ref={canvasRef} width={canvasSize} height={canvasSize} aria-hidden="true" />
    {emote && <span className={`sea-vn-emote ${emotion || ''}`} aria-hidden="true">{emote}</span>}
  </div>;
}

export function SeaHud({ chapter, clues, quest, onJournal, nameInput }: { chapter: string; clues: number[]; quest: string; onJournal: () => void; nameInput: ReactNode }) {
  return <div className="sea-hud" aria-live="polite">
    <div className="sea-hud-row">
      <div className="sea-chip sea-chapter">{chapter}</div>
      <div className="sea-paws" aria-label={Text.seaJournalClues}>
        {[0, 1, 2, 3, 4].map((index) => <span key={index} className={`sea-paw ${clues.includes(index) ? 'on' : ''}`} />)}
      </div>
      <button className="sea-journal-button" data-ui onClick={onJournal}>{Text.seaJournalButton}</button>
    </div>
    <div className="sea-chip sea-quest">{quest}</div>
    {nameInput}
  </div>;
}

export function SeaTitleOverlay({ hasSave, catName, continueLabel, nameMaxLength, onCatNameChange, onContinue, onNewGame }: { hasSave: boolean; catName: string; continueLabel: string; nameMaxLength: number; onCatNameChange: (name: string) => void; onContinue: () => void; onNewGame: () => void }) {
  return <div className="sea-title-overlay" role="dialog" aria-modal="true" aria-label={Text.seaTitle}>
    <div className="sea-title-card">
      <span className="sea-title-tag">{Text.seaTitleLead}</span>
      <h1>{Text.seaTitle} <span aria-hidden="true">{Text.seaTitleWave}</span></h1>
      <p>{Text.seaTitleCopy}</p>
      <label className="sea-title-name-label" htmlFor="sea-title-name">{Text.seaCatNameLabel}</label>
      <input id="sea-title-name" className="sea-title-name-input" data-ui value={catName} maxLength={nameMaxLength} autoComplete="off" aria-label={Text.seaCatNameLabel} onChange={(event) => onCatNameChange(event.target.value)} />
      <div className="sea-menu-actions">
        {hasSave && <button className="sea-menu-button continue" data-ui onClick={onContinue}>{continueLabel}</button>}
        <button className="sea-menu-button" data-ui onClick={onNewGame}>{Text.seaStartNew}</button>
      </div>
    </div>
  </div>;
}

export function SeaCutsceneOverlay({ layout, kind, elapsed, from, to, tone, branchScene, fade, onSkip, catName }: { layout: ViewportLayout; kind: CutsceneKind; elapsed: number; from?: number; to?: number; tone?: Tone; branchScene?: string; fade?: number; onSkip?: () => void; catName?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sfxRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const sound = drawCutscene(ctx, kind, elapsed, layout, from, to, tone, branchScene, catName);
    const label = sfxRef.current;
    if (!label) return;
    if (sound && label.dataset.caption !== sound.text) {
      sfxForCaption(sound.text);
      // Restart the pop-in animation for each new caption.
      label.style.animation = 'none'; void label.offsetWidth; label.style.animation = '';
    }
    label.dataset.caption = sound?.text ?? '';
    label.hidden = !sound;
    if (!sound) return;
    // Crisp HTML caption placed at the authored canvas row, sized with the canvas scale.
    label.textContent = sound.text;
    label.className = `sea-cutscene-sfx ${sound.size}`;
    label.style.top = `calc(50% + ${(sound.y - layout.logicalH / 2) * layout.scale}px)`;
    label.style.fontSize = `${(sound.size === 'big' ? 15 : sound.size === 'small' ? 10 : 9) * layout.scale}px`;
  }, [layout, kind, elapsed, from, to, tone, branchScene, catName]);
  return <div className="sea-cutscene-overlay" role="dialog" aria-modal="true" aria-label={Text.seaGameAria}>
    <canvas ref={canvasRef} width={layout.logicalW} height={layout.logicalH} style={{ width: `${layout.logicalW * layout.scale}px`, height: `${layout.logicalH * layout.scale}px` }} className="sea-cutscene-canvas" aria-hidden="true" />
    <span ref={sfxRef} className="sea-cutscene-sfx" aria-hidden="true" hidden />
    {fade !== undefined && <div className="sea-cutscene-fade" style={{ opacity: fade }} />}
    {onSkip && <button className="sea-skip-button" data-ui onClick={onSkip}>{Text.seaCutsceneSkip}</button>}
  </div>;
}

export function SeaChapterCard({ area, chapter, onContinue }: { area: number; chapter: string; onContinue: () => void }) {
  const description = Text[`seaChapterDescription${area + 1}` as keyof typeof Text] as string;
  return <div className="sea-chapter-card" role="button" tabIndex={0} aria-label={Text.seaCardContinue} onPointerDown={onContinue} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') onContinue(); }} data-ui>
    <h2>{chapter}</h2>
    <p>{description}</p>
    <small>{Text.seaCardContinue}</small>
  </div>;
}

export function SeaTravelChoiceOverlay({ route, onChoose }: { route: TravelRoute; onChoose: (option: TravelOption) => void }) {
  return <div className="sea-route-choice">
    <div className="sea-route-question">{route.question}</div>
    <div className="sea-route-options">
      {route.options.map((option) => <button key={option.scene} className="sea-choice-button" data-ui onClick={() => onChoose(option)}>
        <span className={`sea-choice-tone ${option.tone}`}>{toneName(option.tone)}</span>
        <span>{option.label}</span>
      </button>)}
    </div>
  </div>;
}

export function SeaDialogueOverlay({ dialogue, catName, onAdvance, onChoose }: { dialogue: DialogueView; catName: string; onAdvance: () => void; onChoose: (choice: DialogueChoice) => void }) {
  const textAreaRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLParagraphElement>(null);
  const measureRef = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const area = textAreaRef.current; const line = lineRef.current; const measure = measureRef.current;
    if (!area || !line || !measure) return;
    const fit = () => {
      const styles = getComputedStyle(area);
      measure.style.fontSize = '';
      let low = parseFloat(styles.getPropertyValue('--sea-vn-font-min')) * (parseFloat(styles.getPropertyValue('--ui-scale')) || 1);
      let high = parseFloat(getComputedStyle(measure).fontSize);
      high = Math.max(low, high);
      for (let i = 0; i < 10; i += 1) {
        const mid = (low + high) / 2;
        measure.style.fontSize = `${mid}px`;
        if (measure.scrollHeight <= area.clientHeight - parseFloat(styles.paddingBottom)) low = mid; else high = mid;
      }
      line.style.fontSize = `${low}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(area);
    window.addEventListener('resize', fit);
    let active = true;
    document.fonts?.ready.then(() => { if (active) fit(); });
    return () => { active = false; observer.disconnect(); window.removeEventListener('resize', fit); };
  }, [dialogue.line]);
  const speakerName = dialogue.speaker === 'cat' ? catName : npcName(dialogue.npcId);
  const characters = Array.from(dialogue.line);
  const text = characters.slice(0, dialogue.typed).join('');
  const npcEmotion = dialogue.speaker === 'npc' ? dialogue.emotion : 'neutral';
  const npcEmote = dialogue.speaker === 'npc' ? emoteFor(dialogue.emotion) : '';
  const choose = (choice: DialogueChoice) => {
    onChoose(choice);
  };
  return <div className="sea-vn-overlay" role="dialog" aria-modal="true" aria-label={Text.seaDialogueTap} onPointerDown={onAdvance} data-ui>
    <div className="sea-vn-shade" />
    <PixelPortrait spriteKey="cat" className={`cat ${dialogue.speaker === 'cat' ? 'talk' : 'dim'}`} />
    <PixelPortrait spriteKey={dialogue.npcId} className={`npc ${dialogue.speaker === 'npc' ? `talk ${npcEmotion}` : 'dim'}`} emotion={npcEmotion} emote={npcEmote} />
    {dialogue.phase === 'choices' && <div className="sea-choice-stack" data-ui onPointerDown={(event) => event.stopPropagation()}>
      {dialogue.choices.map((choice, index) => <button key={`${choice.tone}-${index}`} className="sea-choice-button" data-ui onClick={() => choose(choice)}>
        <span className={`sea-choice-tone ${choice.tone}`}>{toneName(choice.tone)}</span>
        <span>{choice.text}</span>
      </button>)}
    </div>}
    <div className={`sea-vn-box ${dialogue.speaker === 'cat' ? 'cat' : ''}`}>
      <div className={`sea-vn-nameplate ${dialogue.speaker === 'cat' ? 'cat' : ''}`}>{speakerName}</div>
      <div className="sea-vn-text-area" ref={textAreaRef}>
        <p className="sea-vn-line sea-vn-line-measure" ref={measureRef} aria-hidden="true">{dialogue.line}</p>
        <p className="sea-vn-line" ref={lineRef} aria-live="polite">{text}</p>
      </div>
      {dialogue.phase === 'waiting' && <span className="sea-vn-next">{Text.seaDialogueTap}　▼</span>}
    </div>
  </div>;
}

export function SeaJournalOverlay({ catName, traits, clues, memories, storyMemories, routeMemories, choices, onClose }: { catName: string; traits: Traits; clues: number[]; memories: number[]; storyMemories: string[]; routeMemories: Array<{ from: number; to: number; tone: Tone; memory: string }>; choices: ChoiceEntry[]; onClose: () => void }) {
  const maxTrait = Math.max(3, ...Object.values(traits));
  return <div className="sea-journal-overlay" role="dialog" aria-modal="true" aria-label={Text.seaJournalTitle.replace('{cat}', catName)}>
    <section className="sea-journal-sheet">
      <h2>{Text.seaJournalTitle.replace('{cat}', catName)}</h2>
      <h3>{Text.seaJournalTraits}</h3>
      <div className="sea-traits">
        {TONE_ORDER.map((tone) => <div className="sea-trait-row" key={tone}>
          <span>{toneName(tone)}</span>
          <div className="sea-trait-bar"><i className={tone} style={{ '--sea-trait-fill': `${traits[tone] / maxTrait * 100}%` } as CSSProperties} /></div>
          <span className="sea-trait-number">{traits[tone]}</span>
        </div>)}
      </div>
      <h3>{Text.seaJournalClues}</h3>
      <ul>{clues.length ? clues.map((index) => <li key={index}>{Text[`seaClue${index + 1}` as keyof typeof Text] as string}</li>) : <li className="empty">{Text.seaNoClues}</li>}</ul>
      <h3>{Text.seaJournalMemories}</h3>
      <ul>{memories.length || storyMemories.length || routeMemories.length ? <>
        {memories.map((index) => <li key={`scene-${index}`}>{Text.seaMemoryEntry.replace('{npc}', npcName((['gugu', 'mongsil', 'chizu', 'kkwak', 'kkiruk'] as NpcId[])[index]))}</li>)}
        {storyMemories.map((memory, index) => <li key={`story-${index}`}>{memory}</li>)}
        {routeMemories.map((memory, index) => <li key={`route-${index}`}>{memory.memory}</li>)}
      </> : <li className="empty">{Text.seaNoMemories}</li>}</ul>
      <h3>{Text.seaJournalChoices}</h3>
      <ul>{choices.length ? choices.slice(-10).reverse().map((choice, index) => <li key={`${choice.area}-${index}`}>{Text.seaNotebookChoice.replace('{npc}', npcName(choice.npcId)).replace('{text}', choice.text)}</li>) : <li className="empty">{Text.seaNoChoices}</li>}</ul>
      <button className="sea-journal-close" data-ui onClick={onClose}>{Text.seaJournalClose}</button>
    </section>
  </div>;
}

export function SeaEndingOverlay({ title, epilogue, traits, memories, storyMemories, routeMemories, onRestart }: { title: string; epilogue: string; traits: Traits; memories: number[]; storyMemories: string[]; routeMemories: Array<{ from: number; to: number; tone: Tone; memory: string }>; onRestart: () => void }) {
  const maxTrait = Math.max(3, ...Object.values(traits));
  return <div className="sea-ending" role="dialog" aria-modal="true">
    <div className="sea-ending-card sea-diary">
      <h4>{Text.seaEndingDiaryHeading}</h4>
      <h1>{title}</h1>
      <p>{epilogue}</p>
      <h3>{Text.seaJournalTraits}</h3>
      <div className="sea-traits">
        {TONE_ORDER.map((tone) => <div className="sea-trait-row" key={tone}>
          <span>{toneName(tone)}</span>
          <div className="sea-trait-bar"><i className={tone} style={{ '--sea-trait-fill': `${traits[tone] / maxTrait * 100}%` } as CSSProperties} /></div>
          <span className="sea-trait-number">{traits[tone]}</span>
        </div>)}
      </div>
      <h3>{Text.seaJournalMemories}</h3>
      <ul>{memories.length || storyMemories.length || routeMemories.length ? <>
        {memories.map((index) => <li key={`scene-${index}`}>{Text.seaMemoryEntry.replace('{npc}', npcName((['gugu', 'mongsil', 'chizu', 'kkwak', 'kkiruk'] as NpcId[])[index]))}</li>)}
        {storyMemories.map((memory, index) => <li key={`story-${index}`}>{memory}</li>)}
        {routeMemories.map((memory, index) => <li key={`route-${index}`}>{memory.memory}</li>)}
      </> : <li className="empty">{Text.seaNoMemories}</li>}</ul>
      <button className="sea-menu-button" data-ui onClick={onRestart}>{Text.seaRestartButton}</button>
    </div>
  </div>;
}
