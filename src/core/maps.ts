/**
 * The lands a match can be played on. One is chosen when the page opens: the
 * whole scene is built round it, so another land means opening the page again.
 *
 * One letter per tile:
 *   .  open ground      f  forest (impassable)     m  crag (impassable)
 *   ~  river            =  bridge                  i  ice: can be crossed, but breaks now and then
 *   t  crystal tower (impassable)
 *   1-4  castle of player 1-4
 *   a space is no tile at all: beside each castle one is left out, where the
 *   walls of the near castles would hide it, and the far ones to match
 */
export type MapId = 'vale' | 'frost' | 'ash' | 'steppe';

/** What the land itself does now and then: ice that breaks, fire from the mountain, a dragon. */
export type HazardKind = 'ice' | 'fire' | 'dragon';

export interface MapSpec {
  id: MapId;
  rows: string[];
  hazard: HazardKind | null;
}

export const MAPS: Record<MapId, MapSpec> = {
  vale: {
    id: 'vale',
    hazard: null,
    rows: [
      '11.......~.....22',
      '1....ff.=......2',
      ' .......f~..f... ',
      '..f......~....f.',
      '.......t.=.......',
      '....ff..~...f...',
      '........=........',
      '.f.....~..ff....',
      ' ...f...~....f.. ',
      '3......=.......4',
      '33..ff.~...ff..44',
    ],
  },
  frost: {
    id: 'frost',
    hazard: 'ice',
    rows: [
      '11......i......22',
      '1..m...i..m....2',
      ' ...f..i...f.... ',
      '.m....i....m....',
      '......i.t...f....',
      '...m..i....m....',
      '....f..i...f.....',
      '.m.....i......m.',
      ' ...f...i...f... ',
      '3..m....i..m...4',
      '33.......i.....44',
    ],
  },
  ash: {
    id: 'ash',
    hazard: 'fire',
    rows: [
      '11....~........22',
      '1..f..~....f...2',
      ' ......=...f.... ',
      '..m....~.....f..',
      '.....t..~........',
      '.f.....=......f.',
      '........~....m...',
      '..f.....~....f..',
      ' ....f...=..f... ',
      '3...f....~..f..4',
      '33......m.~....44',
    ],
  },
  steppe: {
    id: 'steppe',
    hazard: 'dragon',
    rows: [
      '11.............22',
      '1.....f..f.....2',
      ' ...f.......m... ',
      '........f.......',
      '..f....m......m..',
      '.....f..t..f....',
      '..f...........m..',
      '.......m........',
      ' ...f.......f... ',
      '3.....f..f.....4',
      '33.............44',
    ],
  },
};
export const MAP_IDS = Object.keys(MAPS) as MapId[];

const KEY = 'dice-dominion.map';
/** The land this page was opened with. */
export const MAP: MapSpec = (() => {
  let id: string | null = null;
  try {
    id = (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('harita')) || localStorage.getItem(KEY);
  } catch {
    // No storage: the first land.
  }
  return MAPS[id as MapId] ?? MAPS.vale;
})();
export function keepMap(id: MapId) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Then the page opens on the first land.
  }
}
