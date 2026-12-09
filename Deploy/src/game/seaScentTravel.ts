import Text from '../locales/ko.json';
import type { Tone } from './seaScentDialogue';

export type TravelOption = { label: string; tone: Tone; memory: string; scene: string };
export type TravelRoute = { question: string; options: TravelOption[] };

export const TRAVEL: TravelRoute[] = [
  { question: Text.seaRouteQuestion1, options: [
    { label: Text.seaRouteOption1a, tone: 'curious', memory: Text.seaRouteMemory1a, scene: 'alley' },
    { label: Text.seaRouteOption1b, tone: 'brave', memory: Text.seaRouteMemory1b, scene: 'crossing' },
    { label: Text.seaRouteOption1c, tone: 'playful', memory: Text.seaRouteMemory1c, scene: 'fence' },
  ] },
  { question: Text.seaRouteQuestion2, options: [
    { label: Text.seaRouteOption2a, tone: 'brave', memory: Text.seaRouteMemory2a, scene: 'bus' },
    { label: Text.seaRouteOption2b, tone: 'curious', memory: Text.seaRouteMemory2b, scene: 'tunnel' },
    { label: Text.seaRouteOption2c, tone: 'playful', memory: Text.seaRouteMemory2c, scene: 'river' },
  ] },
  { question: Text.seaRouteQuestion3, options: [
    { label: Text.seaRouteOption3a, tone: 'curious', memory: Text.seaRouteMemory3a, scene: 'window' },
    { label: Text.seaRouteOption3b, tone: 'kind', memory: Text.seaRouteMemory3b, scene: 'nap' },
    { label: Text.seaRouteOption3c, tone: 'brave', memory: Text.seaRouteMemory3c, scene: 'roof' },
  ] },
  { question: Text.seaRouteQuestion4, options: [
    { label: Text.seaRouteOption4a, tone: 'brave', memory: Text.seaRouteMemory4a, scene: 'hill' },
    { label: Text.seaRouteOption4b, tone: 'kind', memory: Text.seaRouteMemory4b, scene: 'flowers' },
    { label: Text.seaRouteOption4c, tone: 'playful', memory: Text.seaRouteMemory4c, scene: 'scarecrow' },
  ] },
];
