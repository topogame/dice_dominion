/** What the player has done over all matches: the stars of the campaign, the daily battles, and the deeds. */
import { create } from 'zustand';
import { QUESTS, dayBefore, starsOf, questOf, today } from '../core/Campaign';
import { REBEL } from '../core/HexGrid';
import { MAP, MAP_IDS } from '../core/maps';
import type { Level } from '../core/HexAi';
import type { GameState, UnitKind } from '../types/GameTypes';

export type DeedId = 'first' | 'crowns' | 'lands' | 'master' | 'walls' | 'captor' | 'stones' | 'eyes' | 'warden' | 'untouched' | 'lightning' | 'charge' | 'streak' | 'stars';
/** How much of each it takes. `crowns` and `lands` count different ones. */
export const DEEDS: [DeedId, number][] = [
  ['first', 1],
  ['captor', 100],
  ['walls', 10],
  ['charge', 5],
  ['eyes', 25],
  ['stones', 3],
  ['warden', 30],
  ['crowns', 4],
  ['lands', 4],
  ['lightning', 1],
  ['untouched', 1],
  ['master', 1],
  ['streak', 7],
  ['stars', 36],
];

interface Progress {
  stars: Record<string, number>;
  counts: Partial<Record<DeedId, number>>;
  /** Kingdoms and lands already won with. */
  won: string[];
  daily: { last: string; streak: number; stars: number };
}
const KEY = 'dice-dominion.progress';
const blank = (): Progress => ({ stars: {}, counts: {}, won: [], daily: { last: '', streak: 0, stars: 0 } });
function stored(): Progress {
  try {
    return { ...blank(), ...(JSON.parse(localStorage.getItem(KEY) ?? 'null') as Progress | null) };
  } catch {
    return blank();
  }
}

/** `fresh`: deeds done since they were last looked at, the newest last; `earned`: the stars of the match just finished. */
export const useProgress = create<Progress & { fresh: DeedId[]; earned: boolean[] | null }>(() => ({ ...stored(), fresh: [], earned: null }));
function keep(patch: Partial<Progress>) {
  useProgress.setState(patch);
  const { stars, counts, won, daily } = useProgress.getState();
  try {
    localStorage.setItem(KEY, JSON.stringify({ stars, counts, won, daily }));
  } catch {
    // Then it lasts until the page is closed.
  }
}
export const deedDone = (id: DeedId, counts: Progress['counts']) => (counts[id] ?? 0) >= DEEDS.find(([d]) => d === id)![1];
function count(id: DeedId, n: number, exactly = false) {
  const { counts, fresh } = useProgress.getState();
  const before = counts[id] ?? 0;
  const now = exactly ? Math.max(before, n) : before + n;
  if (now === before) return;
  const need = DEEDS.find(([d]) => d === id)![1];
  if (before < need && now >= need) useProgress.setState({ fresh: [...fresh, id] });
  if (before < need) keep({ counts: { ...counts, [id]: Math.min(need, now) } });
}

/** Wins without a pause, in the player's turn under way. */
let run = 0;
export const newTurn = () => void (run = 0);

/** A blow of the player's: what came of it. */
export function countBlow(arm: UnitKind, victim: string, outcome: { unitCaptured?: boolean; unitShot?: boolean; castleDamaged?: boolean; eliminatedPlayer?: string; attackerDestroyed?: boolean; missed?: boolean }) {
  if (outcome.attackerDestroyed || outcome.missed) {
    run = 0;
    return;
  }
  count('charge', ++run, true);
  if (outcome.unitCaptured) count('captor', 1);
  if (outcome.unitShot) count('eyes', 1);
  if (victim === REBEL) count('warden', 1);
  if (outcome.eliminatedPlayer) {
    count('walls', 1);
    if (arm === 'siege') count('stones', 1);
  }
}

/** A match is over. Hot-seat matches count for nobody. */
export function countEnd(gs: GameState, winner: string, level: Level) {
  useProgress.setState({ earned: null });
  if ((gs.people ?? []).length !== 1) return;
  const me = gs.people![0];
  const quest = questOf(gs.quest);
  const stars = quest ? starsOf(quest, gs, winner) : null;
  useProgress.setState({ earned: stars });
  const n = stars?.filter(Boolean).length ?? 0;
  const was = useProgress.getState();
  if (quest?.id.includes('-')) {
    if (n && quest.id >= was.daily.last) {
      const again = was.daily.last === quest.id;
      const streak = again ? was.daily.streak : was.daily.last === dayBefore(quest.id) ? was.daily.streak + 1 : 1;
      keep({ daily: { last: quest.id, streak, stars: again ? Math.max(was.daily.stars, n) : n } });
      count('streak', streak, true);
    }
  } else if (quest && n > (was.stars[quest.id] ?? 0)) {
    keep({ stars: { ...was.stars, [quest.id]: n } });
    count('stars', Object.values(useProgress.getState().stars).reduce((a, b) => a + b, 0), true);
  }
  if (winner !== me) return;
  const color = gs.players[me].color;
  const won = [...new Set([...was.won, color, MAP.id])];
  keep({ won });
  count('first', 1);
  count('lands', won.filter((w) => (MAP_IDS as string[]).includes(w)).length, true);
  count('crowns', won.filter((w) => !(MAP_IDS as string[]).includes(w)).length, true);
  // A duel is over quickly, and its castle easily kept: these are for wars with at least two rivals.
  const rivals = Object.values(gs.players).filter((p) => p.castleMaxHP > 0).length - 1;
  if (rivals < 2) return;
  if (gs.currentTurn <= 12) count('lightning', 1);
  if (gs.players[me].castleHP === gs.players[me].castleMaxHP) count('untouched', 1);
  if (level === 'hard') count('master', 1);
}

/** The first battle not yet won; later ones are locked. */
export const nextQuest = (stars: Progress['stars']) => QUESTS.findIndex((q) => !stars[q.id]);
/** The days in a row still stand if the last was today or yesterday. */
export const streakNow = (d: Progress['daily']) => (d.last === today() || d.last === dayBefore(today()) ? d.streak : 0);
