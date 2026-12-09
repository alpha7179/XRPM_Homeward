import { useEffect, useState } from 'react';
import Text from '../locales/ko.json';
import { T } from './adventureConfig';
import { playEffect } from './sound';

export const MEMORY_DATA = [
  { title: Text.memoryOneTitle, line: Text.memoryOneMonologue, scene: 'market' },
  { title: Text.memoryTwoTitle, line: Text.memoryTwoMonologue, scene: 'park' },
  { title: Text.memoryThreeTitle, line: Text.memoryThreeMonologue, scene: 'river' },
  { title: Text.memoryFourTitle, line: Text.memoryFourMonologue, scene: 'road' },
  { title: Text.memoryFiveTitle, line: Text.memoryFiveMonologue, scene: 'home' },
];

export function MemoryFlashback({ index, catName, onContinue }: { index: number; catName: string; onContinue: () => void }) {
  const memory = MEMORY_DATA[index - 1] ?? MEMORY_DATA[0];
  const [revealed, setRevealed] = useState(0);
  const line = index === 5 ? memory.line.replace('{name}', catName || Text.catNameUnknown) : memory.line;
  const title = index === 5 ? memory.title.replace('{name}', catName || Text.catNameUnknown) : memory.title;
  const characters = Array.from(line);
  useEffect(() => {
    setRevealed(0);
  }, [index]);
  useEffect(() => {
    if (revealed >= characters.length) return;
    const timer = window.setTimeout(() => setRevealed((value) => Math.min(characters.length, value + 1)), T.advanced.memoryTypeMs);
    return () => window.clearTimeout(timer);
  }, [characters.length, revealed]);
  return <div className="overlay-shade memory-shade" data-ui onPointerDown={(event) => { if (event.target === event.currentTarget) onContinue(); }}>
    <section className="memory-flashback pixel-panel" data-ui>
      <span className="english-tag">{Text.memoryFlashbackTag}</span>
      <h2>{title}</h2>
      <div className={`memory-pixel-scene scene-${memory.scene}`} aria-hidden="true">
        <i className="memory-sun" /><i className="memory-hill" /><i className="memory-ground" />
        <i className="memory-object memory-object-one" /><i className="memory-object memory-object-two" />
        <i className="memory-object memory-object-three" /><i className="memory-object memory-object-four" />
      </div>
      <p className="memory-monologue">{characters.slice(0, revealed).join('')}{revealed < characters.length && <i className="type-cursor" />}</p>
      <button className="start-button pixel-button memory-continue" data-ui onClick={onContinue}>{Text.continue}</button>
    </section>
  </div>;
}

export function SewingOverlay({ name, onDone }: { name: string; onDone: () => void }) {
  const [stitched, setStitched] = useState(0);
  const letters = Array.from(name);
  useEffect(() => {
    let count = 0;
    let timer: number | undefined;
    const stitchNext = () => {
      if (count >= letters.length) { onDone(); return; }
      count += 1;
      setStitched(count);
      playEffect('typing');
      timer = window.setTimeout(stitchNext, T.advanced.memoryTypeMs);
    };
    timer = window.setTimeout(stitchNext, T.advanced.memoryTypeMs);
    return () => { if (timer !== undefined) window.clearTimeout(timer); };
  }, [letters.length, onDone]);
  return <div className="overlay-shade sewing-shade" data-ui>
    <section className="sewing-panel pixel-panel" data-ui>
      <span className="english-tag">{Text.nameCardTag}</span>
      <h2>{Text.homeSewingTag}</h2>
      <div className="sewing-scarf"><span>{letters.slice(0, stitched).join('')}</span><i aria-hidden="true" /></div>
    </section>
  </div>;
}

export function MemoryAlbum({ memoryPieces, catName, onSelect, onClose }: { memoryPieces: number; catName: string; onSelect: (index: number) => void; onClose: () => void }) {
  return <div className="overlay-shade album-shade" data-ui>
    <section className="memory-album pixel-panel" data-ui>
      <header><div><span className="english-tag">{Text.memoryAlbumTag}</span><h2>{Text.memoryAlbumTitle}</h2></div><button className="map-close pixel-button" data-ui onClick={onClose}>{Text.mapClose}</button></header>
      <div className="album-grid">{MEMORY_DATA.map((memory, index) => {
        const unlocked = index < memoryPieces;
        return <button key={memory.scene} className={`album-entry pixel-button ${unlocked ? 'album-open' : 'album-locked'}`} data-ui disabled={!unlocked} onClick={() => onSelect(index + 1)}>
          <span className="album-number">{unlocked ? Text.memoryPageNumber.replace('{n}', String(index + 1)) : '· · ·'}</span><strong>{unlocked ? index === 4 ? memory.title.replace('{name}', catName || Text.catNameUnknown) : memory.title : Text.memoryLocked}</strong><small>{unlocked ? Text.memoryReplay : Text.memoryLockedTip}</small>
        </button>;
      })}</div>
      <p className="map-memory">{Text.memoryCount.replace('{n}', String(memoryPieces))}</p>
      <button className="text-button" data-ui onClick={onClose}>{Text.continue}</button>
    </section>
  </div>;
}

export function NameEntryPanel({ onSubmit }: { onSubmit: (name: string) => void }) {
  const [name, setName] = useState('');
  const trimmed = name.trim();
  return <div className="overlay-shade name-shade" data-ui>
    <form className="name-panel pixel-panel" data-ui onSubmit={(event) => { event.preventDefault(); if (trimmed) onSubmit(trimmed); }}>
      <span className="english-tag">{Text.nameCardTag}</span>
      <h2>{Text.nameCardTitle}</h2>
      <p>{Text.nameCardBody}</p>
      <input className="cat-name-input" data-ui autoComplete="off" maxLength={T.advanced.homeNameMaxLength} value={name} placeholder={Text.catNamePlaceholder} aria-label={Text.nameCardTitle} onChange={(event) => setName(event.target.value)} />
      <button className="start-button pixel-button" data-ui type="submit" disabled={!trimmed}>{Text.nameCardSubmit}</button>
    </form>
  </div>;
}
