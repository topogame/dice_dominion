/** What the player has chosen, kept on the device between visits. */
import { create } from 'zustand';
import type { Level } from './core/HexAi';
import type { MapId } from './core/maps';

export type Lang = 'tr' | 'en';

interface Choices {
  lang: Lang;
  /** The level last played, offered first next time. */
  level: Level;
  /** The same for the land, the player's seat, how many people play on this device, and barbarians. */
  map: MapId;
  seat: string;
  players: number;
  raid: boolean;
  /** The score, apart from the sounds of the game. */
  music: boolean;
  /** How finely the map is drawn: found out by itself, always the finest, or the fastest. */
  picture: 'auto' | 'sharp' | 'smooth';
  /** What this person is called, and the banner they have made; see hex/banners.ts. Empty: those of the kingdom. */
  name: string;
  flag: string;
  /** Has been asked for both once. */
  named: boolean;
  /** Shorter waits while the rivals play. */
  fast: boolean;
  /** Short hints during the first turns. */
  tips: boolean;
  /** Hints already shown, by name. */
  seen: Record<string, number>;
}

const KEY = 'dice-dominion.settings';

function stored(): Partial<Choices> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Choices>;
  } catch {
    // No storage, or something else's data: start from the defaults.
    return {};
  }
}

const deviceLang = (): Lang => (typeof navigator !== 'undefined' && /^tr/i.test(navigator.language ?? '') ? 'tr' : 'en');

export const useSettings = create<Choices>(() => ({ lang: deviceLang(), level: 'easy', map: 'vale', seat: 'player1', players: 1, raid: false, music: true, picture: 'auto', name: '', flag: '', named: false, fast: false, tips: true, seen: {}, ...stored() }));

export function choose(patch: Partial<Choices>) {
  useSettings.setState(patch);
  try {
    localStorage.setItem(KEY, JSON.stringify(useSettings.getState()));
  } catch {
    // The choice then lasts until the page is closed.
  }
}

/** The text in the chosen language. */
export const say = (en: string, tr: string) => (useSettings.getState().lang === 'tr' ? tr : en);

/** The same for components, drawn again when the language changes. */
export function useSay() {
  useSettings((s) => s.lang);
  return say;
}
