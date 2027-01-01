/**
 * From one land to another. The scene is built for the land the page opened
 * with, so going elsewhere means opening the page again, with a note of what
 * to begin there.
 */
import { tellShell } from '../audio/buzz';
import type { Quest } from '../core/Campaign';
import { MAP, MAPS, keepMap, type MapId } from '../core/maps';
import { say } from '../settings';
import type { MatchSetup } from '../state/game';

const KEY = 'dice-dominion.next';
export interface Plan {
  map: MapId;
  /** What to begin on arrival; nothing means the kept match goes on. */
  setup?: MatchSetup;
}

export const landName = (id: MapId) => ({ vale: say('River Vale', 'Nehir Vadisi'), frost: say('The Frozen River', 'Donmuş Nehir'), ash: say('The Ash Lands', 'Kül Diyarı'), steppe: say('The Golden Steppe', 'Altın Bozkır') })[id];
export const landNote = (id: MapId) =>
  ({
    vale: say('Four bridges, no surprises', 'Dört köprü, sürpriz yok'),
    frost: say('The ice breaks every few turns', 'Buz birkaç turda bir kırılır'),
    ash: say('Fire falls from the mountain', 'Yanardağ ateş yağdırır'),
    steppe: say('No river, and a dragon', 'Nehir yok, ejderha var'),
  })[id];

export const setupOf = (q: Quest): MatchSetup => ({ level: q.level, people: [q.you], rivals: q.rivals, raid: q.raid, quest: q.id, seed: q.seed });

/** True when the page is about to open again in another land. */
export function travel(plan: Plan): boolean {
  if (plan.map === MAP.id) return false;
  keepMap(plan.map);
  try {
    localStorage.setItem(KEY, JSON.stringify(plan));
  } catch {
    // Without storage it opens at the menu.
  }
  if ('ReactNativeWebView' in window) tellShell({ reopen: true });
  else {
    const url = new URL(location.href);
    url.searchParams.delete('harita');
    history.replaceState(null, '', url);
    location.reload();
  }
  return true;
}

/** What this page was opened for, if it was sent here. Asked once. */
export const arrival: Plan | null = (() => {
  try {
    const plan = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Plan | null;
    // Not removed: the phone's shell would put an older copy back in its place.
    if (plan) localStorage.setItem(KEY, 'null');
    return plan && MAPS[plan.map] && plan.map === MAP.id ? plan : null;
  } catch {
    return null;
  }
})();
