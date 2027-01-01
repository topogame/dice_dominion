/** The campaign: twelve battles one after another, each worth three stars, and one battle a day that is the same for everybody. */
import type { Level } from './HexAi';
import type { MapId } from './maps';
import type { GameState } from '../types/GameTypes';

export interface Quest {
  /** 1 to 12, or the day of a daily battle as 2027-01-31. */
  id: string;
  map: MapId;
  /** The player's seat, and those of the rivals. Castles not named are ruins from the start. */
  you: string;
  rivals: string[];
  level: Level;
  raid: boolean;
  seed?: number;
  /** The second star is for winning by this turn, the third for a castle with at least this much left. */
  turns: number;
  castle: number;
  name: [en: string, tr: string];
  tale: [en: string, tr: string];
}

const BLUE = 'player1';
const YELLOW = 'player2';
const GREEN = 'player3';
const RED = 'player4';
const SEATS = [BLUE, YELLOW, GREEN, RED];
const all = (you: string) => SEATS.filter((s) => s !== you);

// The turns for the second star are about the middle of what wins took when the computer played each battle a hundred times.
type Row = [map: MapId, you: string, rivals: string[], level: Level, raid: boolean, turns: number, name: Quest['name'], tale: Quest['tale']];
const ROWS: Row[] = [
  ['vale', BLUE, [RED], 'easy', false, 18, ['First Banner', 'İlk Sancak'], ['One castle against one. Cross the river and bring the red walls down.', 'Kale kaleye karşı. Nehri geç, kızıl surları indir.']],
  ['vale', BLUE, [YELLOW, RED], 'easy', false, 32, ['Beyond the Bridges', 'Köprülerin Ötesi'], ['Two neighbours have closed the bridges. Open the road.', 'İki komşu köprüleri tuttu. Yolu sen aç.']],
  ['vale', YELLOW, all(YELLOW), 'easy', false, 30, ['Four Crowns', 'Dört Taç'], ['Everybody against everybody. Your luck lets you throw again once a turn.', 'Herkes herkese karşı. Talihin turda bir kez yeniden zar attırır.']],
  ['frost', BLUE, [YELLOW], 'normal', false, 18, ['The Frozen River', 'Donmuş Nehir'], ['The ice carries an army, but not for long.', 'Buz bir orduyu taşır, ama uzun süre değil.']],
  ['frost', GREEN, [BLUE, RED], 'easy', true, 34, ['Horns of the North', 'Kuzeyin Boruları'], ['Barbarians come out of the snow and spare nobody.', 'Kardan barbarlar çıkıyor, kimseyi ayırmıyorlar.']],
  ['frost', RED, all(RED), 'normal', false, 28, ['On Thin Ice', 'İnce Buz'], ['Three castles wait behind the snow. Your first blow of a turn is the strongest.', 'Karın ardında üç kale var. Turun ilk vuruşu en güçlüsüdür.']],
  ['ash', YELLOW, [BLUE, RED], 'normal', false, 28, ['Rain of Ash', 'Kül Yağmuru'], ['The mountain throws fire. Keep off the glowing ground.', 'Dağ ateş yağdırıyor. Parlayan topraktan uzak dur.']],
  ['ash', BLUE, all(BLUE), 'normal', true, 32, ['Shadow of the Mountain', 'Dağın Gölgesi'], ['Fire from above, barbarians from the edge, rivals in front.', 'Tepede ateş, kenarda barbar, önünde rakipler.']],
  ['steppe', GREEN, [BLUE, YELLOW], 'normal', false, 27, ['The Dragon Sleeps Lightly', 'Ejderhanın Uykusu'], ['No river holds anybody back here, and the sky is not empty.', 'Burada kimseyi durduran nehir yok, gökyüzü de boş değil.']],
  ['steppe', YELLOW, all(YELLOW), 'normal', true, 32, ['The Great Raid', 'Büyük Akın'], ['Bands ride in from every side of the steppe.', 'Bozkırın dört yanından akıncı geliyor.']],
  ['vale', GREEN, all(GREEN), 'hard', false, 28, ['The Last Oak', 'Son Meşe'], ['Three masters of war, and your woods between them.', 'Üç savaş ustası ve aralarında senin ormanın.']],
  ['steppe', RED, all(RED), 'hard', true, 32, ['The Dragon Throne', 'Ejderha Tahtı'], ['Everything at once. Whoever wins here rules the realms.', 'Hepsi bir arada. Burada kazanan diyarlara hükmeder.']],
];
export const QUESTS: Quest[] = ROWS.map(([map, you, rivals, level, raid, turns, name, tale], i) => ({ id: String(i + 1), map, you, rivals, level, raid, turns, castle: 3, name, tale }));

/** The day in the player's own calendar. */
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dayBefore = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return today(new Date(y, m - 1, d - 1));
};
/** The battle of a day. Made from the date alone, so everybody meets the same one. */
export function dailyQuest(day = today()): Quest {
  let h = 2166136261;
  for (const c of day) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const next = (n: number) => {
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    return (h >>> 8) % n;
  };
  const map = (['vale', 'frost', 'ash', 'steppe'] as const)[next(4)];
  const you = SEATS[next(4)];
  const rivals = all(you);
  if (next(3) === 0) rivals.splice(next(3), 1);
  return { id: day, map, you, rivals, level: 'normal', raid: next(2) === 0, seed: h & 0x7fffffff, turns: 30, castle: 3, name: ['Battle of the Day', 'Günün Savaşı'], tale: ['The same battle for everybody today. Tomorrow there is another.', 'Bugün herkes aynı savaşta. Yarın başkası gelir.'] };
}
export const questOf = (id?: string | null): Quest | null => (!id ? null : id.includes('-') ? dailyQuest(id) : (QUESTS[Number(id) - 1] ?? null));

/** The stars a finished match is worth, one by one. */
export function starsOf(q: Quest, gs: GameState, winner: string): boolean[] {
  const won = winner === q.you;
  return [won, won && gs.currentTurn <= q.turns, won && gs.players[q.you].castleHP >= q.castle];
}
