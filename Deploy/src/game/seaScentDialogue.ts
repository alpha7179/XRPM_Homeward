import Text from '../locales/ko.json';

export type NpcId = 'gugu' | 'mongsil' | 'chizu' | 'kkwak' | 'kkiruk' | 'suah' | 'stray' | 'dog' | 'mole' | 'otter' | 'route';
export type StoryNpcId = Exclude<NpcId, 'route'>;
export type Tone = 'kind' | 'brave' | 'playful' | 'curious';
export type DialogueKey = keyof typeof Text.seaDialogueSlots;
export type Emotion = 'happy' | 'sad' | 'surprised' | 'angry' | 'shy' | 'neutral';
export type DialogueCompletion = 'activate' | 'reward' | 'ending' | 'challenge' | 'stage' | 'postStage' | 'interludeStage' | 'interludeDone' | 'none';
export type DialogueChoice = { tone: Tone; text: string; react: string | null };
export type DialogueLineData = { lines: string[]; emotion: Emotion; choices: DialogueChoice[]; memory: string | null; storyTitle: string | null; epilogue: string | null };
export type DialogueView = {
  npcId: StoryNpcId;
  areaIndex: number;
  flow: DialogueKey[];
  index: number;
  lines: string[];
  lineIndex: number;
  line: string;
  speaker: 'npc' | 'cat';
  emotion: Emotion;
  phase: 'typing' | 'waiting' | 'choices';
  typed: number;
  choices: DialogueChoice[];
  afterChoice: boolean;
  said: string | null;
  react: string | null;
  memory: string | null;
  storyTitle: string | null;
  epilogue: string | null;
  completion: DialogueCompletion;
};

const NPC_LABEL_KEYS: Record<NpcId, keyof typeof Text> = {
  gugu: 'seaNpcGugu',
  mongsil: 'seaNpcMongsil',
  chizu: 'seaNpcChizu',
  kkwak: 'seaNpcKkwak',
  kkiruk: 'seaNpcKkiruk',
  suah: 'seaNpcSuah',
  stray: 'seaNpcStray',
  dog: 'seaNpcDog',
  mole: 'seaNpcMole',
  otter: 'seaNpcOtter',
  route: 'seaNpcRoute',
};

const ITEM_LABEL_KEYS = ['seaItemCap', 'seaItemBall', 'seaItemCheese', 'seaItemDuck', 'seaItemShell'] as const;

export const MEET_FLOW: DialogueKey[] = ['greet', 'react', 'ask', 'accept'];
export const REWARD_FLOW: DialogueKey[] = ['thanks', 'clue', 'bye'];
export const ENDING_FLOW: DialogueKey[] = ['reunion', 'talk', 'ending'];

const TONE_KEYS: Record<Tone, keyof typeof Text> = {
  kind: 'seaToneKind',
  brave: 'seaToneBrave',
  playful: 'seaTonePlayful',
  curious: 'seaToneCurious',
};

const EMOTIONS: Record<DialogueKey, Emotion> = {
  greet: 'happy', react: 'surprised', ask: 'sad', accept: 'happy', thanks: 'happy',
  clue: 'neutral', bye: 'sad', reunion: 'surprised', talk: 'shy', ending: 'happy', again: 'neutral',
  raceOpen: 'neutral', raceGo: 'happy', fishOpen: 'surprised', fishGo: 'happy', mealBye: 'sad', dogMeet: 'angry', clear: 'happy', sewerIntro: 'surprised', sewerOutro: 'happy', riverIntro: 'neutral', riverOutro: 'happy',
};

const EMOTES: Record<Emotion, string> = {
  happy: '♪', sad: '…', surprised: '!', angry: '#', shy: '♥', neutral: '',
};

export function npcName(npcId: NpcId) {
  return Text[NPC_LABEL_KEYS[npcId]] as string;
}

export function itemName(areaIndex: number) {
  return Text[ITEM_LABEL_KEYS[areaIndex]] as string;
}

const FB = Text.storyFB as unknown as Record<StoryNpcId, Record<string, any>>;

export function ya(name: string) {
  const code = name.charCodeAt(name.length - 1);
  return name + (code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 ? '아' : '야');
}

export function fill(text: string, catName: string, said: string | null = null) {
  return String(text).split('{catya}').join(ya(catName)).split('{cat}').join(catName).split('{said}').join(said ?? '');
}

export function getLine(npcId: StoryNpcId, key: DialogueKey, said: string | null, needChoices: boolean, react: string | null, catName: string, remaining?: number): DialogueLineData {
  const slot = FB[npcId][key] as [string[], Emotion, string[], string?, string?, string?];
  const lines = key === 'react' && remaining !== undefined
    ? remindLines(npcId, remaining, catName)
    : slot[0].map((line) => fill(line, catName, said));
  if (react) lines.unshift(fill(react, catName, said));
  const choices = needChoices ? slot[2].map((raw) => {
    const separator = raw.indexOf(':');
    const tone = raw.slice(0, separator) as Tone;
    const [text, response] = raw.slice(separator + 1).split('|');
    return { tone, text: fill(text, catName, said), react: response ? fill(response, catName, said) : null };
  }) : [];
  return {
    lines,
    emotion: key === 'react' && remaining !== undefined ? 'neutral' : slot[1],
    choices,
    memory: slot[3] ? fill(slot[3], catName, said) : null,
    storyTitle: slot[4] ? fill(slot[4], catName, said) : null,
    epilogue: slot[5] ? fill(slot[5], catName, said) : null,
  };
}

export function remindLines(npcId: StoryNpcId, remaining: number, catName: string) {
  return (FB[npcId].remind as string[]).map((line) => fill(line, catName).replace('{left}', String(remaining)));
}

export function afterLines(npcId: StoryNpcId, catName: string) {
  return (FB[npcId].after as string[]).map((line) => fill(line, catName));
}

// Lines an NPC says when the player comes back to retry a chapter challenge.
export function againLines(npcId: StoryNpcId, catName: string) {
  return (FB[npcId].again as string[]).map((line) => fill(line, catName));
}

// Scripted lines prefixed with "@cat " are spoken by the player's cat instead of the NPC.
const CAT_LINE = '@cat ';
export function splitSpeaker(line: string): { speaker: 'npc' | 'cat'; line: string } {
  return line.startsWith(CAT_LINE) ? { speaker: 'cat', line: line.slice(CAT_LINE.length) } : { speaker: 'npc', line };
}

export function toneName(tone: Tone) {
  return Text[TONE_KEYS[tone]] as string;
}

export function emotionFor(key: DialogueKey): Emotion {
  return EMOTIONS[key];
}

export function emoteFor(emotion: Emotion) {
  return EMOTES[emotion];
}
