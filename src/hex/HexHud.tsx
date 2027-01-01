import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { BonusType, KingdomColor, PlayerColor, PlayerState, UnitKind } from '../types/GameTypes';
import { sound, useSoundEnabled } from '../audio/sound';
import { COST, DOMINION, GUARD_POWER, HEX_COLS, HEX_ROWS, KINDS, SIEGE_POWER, TURN_LIMIT, hexPlacements, hexShare, hexSymbol, type Victory } from '../core/HexGrid';
import { QUESTS, questOf } from '../core/Campaign';
import { MAP } from '../core/maps';
import { choose, say, useSay, useSettings } from '../settings';
import { room, useRoom } from '../net/room';
import { currentPlayer, isMine, isPerson, nameOf, shortOf, useGame, viewerOf, type CombatView, type Phase, type TurnOption } from '../state/game';
import { useProgress } from '../state/progress';
import { HEX_ROW, HEX_W, KINGDOMS, cellToWorld } from '../theme';
import { COARSE_POINTER } from '../scene/view';
import { KINGDOM_ART } from '../ui/art';
import { url } from './assets';
import { cameraCalls } from './HexCamera';
import { BOARD_X, BOARD_Z, CASTLES, riverX } from './map';
import { TEAM_LIGHT } from './materials';
import { deedText } from './deeds';
import './hex-hud.css';

const kingdom = (team: PlayerColor) => ({ '--k': TEAM_LIGHT[team] }) as CSSProperties;
/** The kingdom a 3D colour belongs to; combat reports carry the colour only. */
const teamOf = (color: string): PlayerColor => (Object.keys(KINGDOMS) as PlayerColor[]).find((t) => KINGDOMS[t].color === color) ?? 'blue';
/** Wraps a button handler so every press also gives a click. */
export const pressed = (action: () => void) => () => {
  sound.play('click');
  action();
};

// ── Small drawings ─────────────────────────────────────────────────────
export const Icon = ({ children, box = 24 }: { children: ReactNode; box?: number }) => (
  <svg viewBox={`0 0 ${box} ${box}`} aria-hidden="true">
    {children}
  </svg>
);
const squads = (n: number) => say(n === 1 ? '1 squad' : `${n} squads`, `${n} birlik`);

const points = (n: number) => say(n === 1 ? '1 point' : `${n} points`, `${n} puan`);

const Swords = () => (
  <Icon>
    {[1, -1].map((s) => (
      <g key={s} transform={`rotate(${45 * s} 12 12)`} fill="currentColor">
        <path d="M12 -1 L13.5 1.6 V14 H10.5 V1.6 Z" />
        <path d="M7.6 14 H16.4 V15.7 H7.6 Z M11.1 15.7 H12.9 V20.4 H11.1 Z" />
        <circle cx="12" cy="21.6" r="1.7" />
      </g>
    ))}
  </Icon>
);
const Forward = () => (
  <Icon>
    <path d="M4 5.5 L12 12 L4 18.5 Z M12.5 5.5 L20.5 12 L12.5 18.5 Z" fill="currentColor" />
  </Icon>
);
const DieIcon = () => (
  <Icon>
    <path d="M12 1.8 21 6.6 V17 L12 22.2 3 17 V6.6 Z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    <path d="M3 6.6 12 11.6 21 6.6 M12 11.6 V22.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    <g fill="currentColor">
      <ellipse cx="12" cy="6.7" rx="1.7" ry="1" />
      <ellipse cx="6" cy="11.6" rx="1" ry="1.4" />
      <ellipse cx="9" cy="17" rx="1" ry="1.4" />
      <ellipse cx="16.6" cy="14.6" rx="1" ry="1.4" />
    </g>
  </Icon>
);
const Crown = () => (
  <Icon>
    <path d="M3 18 1.8 7.2 7.4 11.6 12 3.6 16.6 11.6 22.2 7.2 21 18 Z M3.2 19.6 H20.8 V21.6 H3.2 Z" fill="currentColor" />
  </Icon>
);

/** Each kingdom has a gift of its own. */
export const giftOf = (team: KingdomColor): { short: string; title: string } =>
  ({
    blue: { short: say('Stout walls', 'Sağlam surlar'), title: say('+1 to your castle\'s defence die', 'Kalenin savunma zarına +1') },
    yellow: { short: say('Fortune', 'Talih'), title: say('Throw again once a turn', 'Turda bir kez zarı yeniden at') },
    green: { short: say('Woodfolk', 'Orman halkı'), title: say('+1 beside woods, attacking and defending', 'Orman yanında saldırı ve savunmaya +1') },
    red: { short: say('Fury', 'Öfke'), title: say('+1 to the first attack of a turn', 'Turun ilk saldırısına +1') },
  })[team];

const KIND_ART: Record<UnitKind, ReactNode> = {
  rider: <path d="M4 21 L6.2 14.5 C4.6 12.4 5.2 8.6 8 6.6 L8.4 3.4 L10.6 5.6 C14.4 5.4 17.6 8 19.2 12.4 L20 15 L17.6 16.6 L15 14 L12.8 13.9 C13 16.2 14.6 17.8 14.8 21 Z M11.2 8.4 A1 1 0 1 0 11.3 8.4 Z" fill="currentColor" fillRule="evenodd" />,
  archer: <path d="M5 3 C15 4 20 9 21 19 L19.2 18.6 C18 10.6 13.4 6 5.4 4.8 Z M5 3 L21 19 M3 21 L13.5 10.5 M13.5 10.5 L9.6 10.9 M13.5 10.5 L13.1 14.4 M3 21 L3.4 17.6 M3 21 L6.4 20.6" fill="currentColor" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" />,
  guard: <path d="M12 2 L20.5 4.6 V11.6 C20.5 16.8 17 20.4 12 22.4 C7 20.4 3.5 16.8 3.5 11.6 V4.6 Z M12 5 V19.2 C15.6 17.4 17.9 14.9 17.9 11.4 V6.8 Z" fill="currentColor" fillRule="evenodd" />,
  siege: <path d="M2.5 17.4 H21.5 V19 H19.9 A2.6 2.6 0 1 1 15 19 H9 A2.6 2.6 0 1 1 4.1 19 H2.5 Z M7.4 17 L12 9.8 L16.6 17 H14.6 L12 13 L9.4 17 Z M11.1 12.6 L19 4.4 L20.3 5.7 L12.5 13.6 Z M3.2 5.2 A2.7 2.7 0 1 0 3.3 5.2 Z" transform="translate(0 -0.6)" fill="currentColor" fillRule="evenodd" />,
};
export const KindIcon = ({ kind }: { kind: UnitKind }) => <Icon>{KIND_ART[kind]}</Icon>;
export const kindText = (kind: UnitKind): { name: string; sub: string } =>
  ({
    rider: { name: say('Riders', 'Atlı'), sub: say('takes and holds land', 'toprağı alır, tutar') },
    archer: { name: say('Archers', 'Okçu'), sub: say('strike from two tiles away', 'iki kare öteden vurur') },
    guard: { name: say('Guards', 'Muhafız'), sub: say(`+${GUARD_POWER} in defence`, `savunmada +${GUARD_POWER}`) },
    siege: { name: say('Engine', 'Mancınık'), sub: say(`+${SIEGE_POWER} against castles, two tiles`, `kaleye +${SIEGE_POWER}, iki kareden`) },
  })[kind];

const bonusText = (type: BonusType): { short: string; title: string } =>
  ({
    attack: { short: say('+1 attack', '+1 saldırı'), title: say('+1 to the attack die', 'Saldırı zarına +1') },
    defense: { short: say('+1 defence', '+1 savunma'), title: say('+1 to the defence die', 'Savunma zarına +1') },
    speed: { short: say('+2 points', '+2 puan'), title: say('2 more points with every roll', 'Her atışta 2 puan fazla') },
    bridge: { short: say('bridge', 'köprü'), title: say('Bridge builder', 'Köprü ustası') },
  })[type];

/** The three ways to spend a turn beside an enemy. Two stand in the bar, the middle one on the gold button. */
const choiceText = (option: TurnOption): { title: string; sub: string } =>
  ({
    A: { title: say('Expand', 'Yayıl'), sub: say('Roll and place squads', 'Zar at, birlik yerleştir') },
    B: { title: say('Strike & Expand', 'Saldır ve Yayıl'), sub: say('Win it and roll', 'Kazanırsan zar at') },
    C: { title: say('Charge', 'Akın'), sub: say('Attack while you win', 'Kazandıkça saldır') },
  })[option];

function ChoiceButton({ option, disabled, note }: { option: TurnOption; disabled?: boolean; note?: string }) {
  const { title, sub } = choiceText(option);
  return (
    <button className={`hx-choice is-${option}`} disabled={disabled} onClick={pressed(() => useGame.getState().chooseOption(option))}>
      <i className="hx-slab" aria-hidden="true" />
      <b>{title}</b>
      <span>{note ?? sub}</span>
    </button>
  );
}

const percent = (share: number) => say(`${Math.round(share * 100)}%`, `%${Math.round(share * 100)}`);

/** A line of advice for the first times the player meets each part of a turn. */
const TIPS: Partial<Record<Phase, () => string>> = {
  ready: () => say('Tap the die in the middle. It gives you points for squads.', 'Ortadaki zara dokun. Gelen sayı, birlik puanındır.'),
  placing: () => say('Stronger squads cost more points. Pick one, then a tile.', 'Güçlü birlik daha çok puan ister. Türü seç, yere dokun.'),
  choosing: () => say('You have met an enemy. Expand, or attack.', 'Düşmanla karşılaştın. İster yayıl, ister saldır.'),
  attacking: () => say('That is your chance of winning. Squads beside the target raise it.', 'Yüzde kazanma şansın. Hedefin yanındaki birliklerin onu artırır.'),
};
const TIP_TIMES = 2;

function Tip() {
  const phase = useGame((s) => s.phase);
  const { tips, seen } = useSettings();
  const text = TIPS[phase];
  if (!tips || !text || (seen[phase] ?? 0) >= TIP_TIMES) return null;
  return <p className="hx-tip">{text()}</p>;
}

/** Counts a hint as shown once its part of the turn is over. */
function countTips() {
  return useGame.subscribe((now, before) => {
    if (now.phase === before.phase || !TIPS[before.phase]) return;
    const { seen, tips } = useSettings.getState();
    const times = seen[before.phase] ?? 0;
    if (tips && times < TIP_TIMES) choose({ seen: { ...seen, [before.phase]: times + 1 } });
  });
}

// ── Parts ──────────────────────────────────────────────────────────────
function Hearts({ player }: { player: PlayerState }) {
  return (
    <span className="hx-hearts" aria-label={say(`Castle strength ${player.castleHP}/${player.castleMaxHP}`, `Kale canı ${player.castleHP}/${player.castleMaxHP}`)}>
      {Array.from({ length: player.castleMaxHP }, (_, i) => (
        <i key={i} className={player.isAlive && i < player.castleHP ? 'on' : ''} />
      ))}
    </span>
  );
}

/** The player's own plate, in the top left corner. */
function Lord({ player, active }: { player: PlayerState; active: boolean }) {
  return (
    <div className={`hx-lord${active ? ' is-active' : ''}`} style={kingdom(player.color)}>
      <span className="hx-face">
        <img src={KINGDOM_ART[player.color].avatar} alt="" draggable={false} />
      </span>
      <div className="hx-lord-body">
        <b>{nameOf(player.color)}</b>
        <span className="hx-lord-line">
          <Hearts player={player} />
          <span>{squads(player.unitCount)}</span>
        </span>
        {
          <span className="hx-bonuses">
            <em className="is-gift" title={giftOf(player.color as KingdomColor).title}>
              {giftOf(player.color as KingdomColor).short}
            </em>
            {!!player.conquests && (
              <em title={say('+1 to the attack die for every castle taken', 'Düşürdüğün her kale için saldırı zarına +1')}>{say(`+${player.conquests} conquest`, `+${player.conquests} fetih`)}</em>
            )}
            {player.activeBonuses.map((b, i) => (
              <em key={i} title={bonusText(b.type).title}>
                {bonusText(b.type).short}
              </em>
            ))}
          </span>
        }
      </div>
      <span className="hx-crown">
        <Crown />
      </span>
    </div>
  );
}

function Rival({ player, active }: { player: PlayerState; active: boolean }) {
  const gift = giftOf(player.color as KingdomColor);
  // Over the internet: whether a friend plays here, and whether their device can be reached.
  const seat = useRoom((s) => (s.match ? s.room?.seats[player.id] : undefined));
  const who = seat === 'here' ? say('a friend', 'arkadaşın') : seat === 'away' ? say('connection lost', 'bağlantısı koptu') : seat === 'left' ? say('left, the computer plays', 'ayrıldı, bilgisayar oynuyor') : '';
  return (
    <div title={`${nameOf(player.color)}${who && ` (${who})`}: ${gift.title}`} className={`hx-rival${active ? ' is-active' : ''}${player.isAlive ? '' : ' is-out'}${seat ? ` is-${seat}` : ''}`} style={kingdom(player.color)}>
      <span className="hx-face">
        <img src={KINGDOM_ART[player.color].avatar} alt="" draggable={false} />
        <b>{player.isAlive ? player.unitCount : '×'}</b>
        {(seat === 'here' || seat === 'away') && (
          <i className="hx-person">
            <Icon>{seat === 'here' ? <path d="M12 3.5 A4.3 4.3 0 1 1 11.9 3.5 Z M3.8 21 C3.8 11.6 20.2 11.6 20.2 21 Z" fill="currentColor" /> : <path d="M12 4 V14 M12 18.5 V19" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />}</Icon>
          </i>
        )}
      </span>
      <span className="hx-rival-name">{shortOf(player.color)}</span>
      <Hearts player={player} />
    </div>
  );
}

/** The turn, or, when somebody takes long over a decision others wait for, the seconds they have left. */
function TurnPlate() {
  const turn = useGame((s) => (s.version, s.gs.currentTurn));
  const limit = useRoom((s) => s.limit);
  const [, look] = useState(0);
  useEffect(() => {
    if (!limit) return;
    const t = setInterval(() => look((n) => n + 1), 250);
    return () => clearInterval(t);
  }, [limit]);
  const left = limit ? Math.max(0, Math.ceil((limit.until - Date.now()) / 1000)) : 99;
  if (left <= 20)
    return (
      <span className="hx-turn is-late" role="timer">
        <b>{left}</b> {say('sec', 'sn')}
      </span>
    );
  return (
    <span className="hx-turn">
      <span>{say('Turn', 'Tur')} </span>
      <b>{Math.min(turn, TURN_LIMIT)}</b>/{TURN_LIMIT}
    </span>
  );
}

/** What comes upon everybody, and in how many turns. */
function Omens() {
  const gs = useGame((s) => s.gs);
  useGame((s) => s.version);
  const list: { key: string; left: number; icon: ReactNode; title: string }[] = [];
  if (gs.raid) list.push({ key: 'raid', left: gs.raid.turn - gs.currentTurn, title: say('Barbarians ride in', 'Barbar akını'), icon: <path d="M5 2 L14.6 12.8 L13 14.2 L2.6 4.6 C4 4.4 5 3.4 5 2 Z M19 2 C19 3.4 20 4.4 21.4 4.6 L6.2 21.6 L4.4 20 Z M14.4 15 L16 13.5 L19.8 20 L18 21.6 Z" fill="currentColor" /> });
  if (gs.hazard && MAP.hazard)
    list.push({
      key: MAP.hazard,
      left: gs.hazard.turn - gs.currentTurn,
      title: { ice: say('The ice breaks', 'Buz kırılır'), fire: say('The mountain throws fire', 'Yanardağ püskürür'), dragon: say('The dragon flies over', 'Ejderha geçer') }[MAP.hazard],
      icon: {
        ice: <path d="M12 2 V22 M3.4 7 L20.6 17 M20.6 7 L3.4 17 M9.5 3.6 L12 6 L14.5 3.6 M9.5 20.4 L12 18 L14.5 20.4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />,
        fire: <path d="M12.4 1.8 C13.4 6 18.8 8.4 18.8 14.4 A6.8 6.8 0 0 1 5.2 14.4 C5.2 11.4 6.8 9.6 7.6 7.6 C8.6 8.6 9 9.6 9.2 10.8 C11.4 8.6 12.4 5.4 12.4 1.8 Z" fill="currentColor" />,
        dragon: <path d="M1.5 9 C5 4 9 4.6 11 8.4 L12 6.4 L13 8.4 C15 4.6 19 4 22.5 9 C19.6 8.4 18 9.6 17.4 12 C15.6 11 14.2 12 13.6 14 L12 21.5 L10.4 14 C9.8 12 8.4 11 6.6 12 C6 9.6 4.4 8.4 1.5 9 Z" fill="currentColor" />,
      }[MAP.hazard],
    });
  return (
    <>
      {list.map((o) => (
        <span key={o.key} className={`hx-omen is-${o.key}${o.left <= 0 ? ' is-now' : ''}`} title={o.left <= 0 ? say(`${o.title} when this round ends`, `${o.title}: bu turun sonunda`) : say(`${o.title} in ${o.left} turns`, `${o.title}: ${o.left} tur sonra`)}>
          <Icon>{o.icon}</Icon>
          <b>{o.left <= 0 ? '!' : o.left}</b>
        </span>
      ))}
    </>
  );
}

/** What kind of squad the next tap sets down. */
function Kinds({ left, of }: { left: number; of: UnitKind[] }) {
  const kind = useGame((s) => s.kind);
  const pick = useGame((s) => s.pickKind);
  return (
    <div className="hx-kinds" role="group" aria-label={say('Kind of squad', 'Birlik türü')}>
      {of.map((k) => {
        const { name, sub } = kindText(k);
        return (
          <button key={k} className={k === kind ? 'on' : ''} aria-pressed={k === kind} disabled={COST[k] > left} onClick={pressed(() => pick(k))} title={`${name}: ${sub}`}>
            <span className="hx-slab" aria-hidden="true" />
            <KindIcon kind={k} />
            <b>{name}</b>
            <i aria-label={say(`${COST[k]} points`, `${COST[k]} puan`)}>{COST[k]}</i>
          </button>
        );
      })}
    </div>
  );
}

export function Stars({ got }: { got: boolean[] }) {
  return (
    <span className="hx-stars" aria-label={say(`${got.filter(Boolean).length} of 3 stars`, `3 yıldızdan ${got.filter(Boolean).length}`)}>
      {got.map((on, i) => (
        <svg key={i} viewBox="0 0 24 24" className={on ? 'on' : ''} aria-hidden="true">
          <path d="M12 1.8 L15.1 8.5 L22.4 9.4 L17 14.4 L18.4 21.6 L12 18 L5.6 21.6 L7 14.4 L1.6 9.4 L8.9 8.5 Z" />
        </svg>
      ))}
    </span>
  );
}
export const starText = (q: { turns: number; castle: number }) => [say('Win', 'Kazan'), say(`Win by turn ${q.turns}`, `En geç ${q.turns}. turda kazan`), say(`Keep ${q.castle} of your castle's strength`, `Kalende en az ${q.castle} can kalsın`)];

/** Under the verdict: the stars of a campaign battle, and deeds done along the way. */
function Spoils() {
  const quest = questOf(useGame((s) => s.gs.quest));
  const earned = useProgress((s) => s.earned);
  const fresh = useProgress((s) => s.fresh);
  return (
    <>
      {quest && earned && (
        <div className="hx-goals">
          <Stars got={earned} />
          {starText(quest).map((t, i) => (
            <span key={t} className={earned[i] ? 'on' : ''}>
              {t}
            </span>
          ))}
        </div>
      )}
      {fresh.length > 0 && <div className="hx-fresh">{say('New deed', 'Yeni başarı')}: {fresh.map((d) => deedText(d).name).join(', ')}</div>}
    </>
  );
}

/** The whole board at a glance, where the screen is large enough to spare a corner. */
const LAND = { vale: '#55603a', frost: '#9fb0bd', ash: '#4a423d', steppe: '#8d7438' };
const GROUND: Record<string, string> = { f: MAP.id === 'frost' ? '#4c6058' : MAP.id === 'ash' ? '#2a2422' : '#2c3a20', m: '#5d5b57', t: '#6f8fb4', i: '#5f9fc4' };
function MiniMap() {
  const ref = useRef<HTMLCanvasElement>(null);
  const version = useGame((s) => s.version);
  const grid = useGame((s) => s.grid);
  const gs = useGame((s) => s.gs);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    const { width: W, height: H } = canvas;
    const k = W / (BOARD_X * 2 + 5.6);
    const at = (x: number, z: number) => [W / 2 + x * k, H / 2 + z * k] as const;
    ctx.clearRect(0, 0, W, H);
    const r = (HEX_W / Math.sqrt(3)) * k;
    for (let y = 0; y < HEX_ROWS; y++) {
      for (let x = 0; x < HEX_COLS; x++) {
        const symbol = hexSymbol(x, y);
        if (symbol === ' ') continue;
        const owner = grid[y][x].ownerId;
        const [cx, cy] = at(...cellToWorld(x, y));
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = ((i + 0.5) * Math.PI) / 3;
          ctx.lineTo(cx + Math.cos(a) * r * 0.97, cy + Math.sin(a) * r * 0.97);
        }
        ctx.closePath();
        ctx.globalAlpha = owner ? 0.95 : 1;
        ctx.fillStyle = owner ? TEAM_LIGHT[gs.players[owner].color] : GROUND[symbol] ?? LAND[MAP.id];
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    if (MAP.id === 'vale' || MAP.id === 'ash') {
      ctx.strokeStyle = MAP.id === 'ash' ? '#ff7a2c' : '#4f93b0';
      ctx.lineWidth = k * 0.85;
      ctx.beginPath();
      for (let z = -BOARD_Z - 0.76; z <= BOARD_Z + 0.76; z += 0.3) ctx.lineTo(...at(riverX(z), z));
      ctx.stroke();
    }
    // Tiles on bridges lie over the river.
    for (let y = 0; y < HEX_ROWS; y++) {
      for (let x = 0; x < HEX_COLS; x++) {
        if (hexSymbol(x, y) !== '=') continue;
        const owner = grid[y][x].ownerId;
        const [cx, cy] = at(...cellToWorld(x, y));
        ctx.fillStyle = owner ? TEAM_LIGHT[gs.players[owner].color] : '#b9a986';
        ctx.fillRect(cx - k * 0.75, cy - k * 0.32, k * 1.5, k * 0.64);
      }
    }
    CASTLES.forEach((c, i) => {
      const p = gs.players[`player${i + 1}`];
      if (!p?.isAlive) return;
      const [cx, cy] = at(c.x * 0.92, c.z * 0.88);
      ctx.fillStyle = '#10131b';
      ctx.strokeStyle = '#f0d28a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      const s = HEX_ROW * k * 0.72;
      ctx.moveTo(cx - s, cy + s * 0.8);
      for (const [dx, dy] of [[-1, -0.7], [-0.5, -0.7], [-0.5, -0.2], [-0.2, -0.2], [-0.2, -0.9], [0.2, -0.9], [0.2, -0.2], [0.5, -0.2], [0.5, -0.7], [1, -0.7], [1, 0.8]]) ctx.lineTo(cx + dx * s, cy + dy * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });
  }, [grid, gs, version]);
  return (
    <div className="hx-map">
      <canvas ref={ref} width={336} height={196} />
    </div>
  );
}

/**
 * The message of the moment, between the faces and the tools. Those two are not equally wide, so the free
 * room is not in the middle of the screen; the message still stands right above the die wherever it fits.
 */
function Say({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const centre = () => {
    const cell = ref.current;
    const note = cell?.firstElementChild as HTMLElement | null;
    if (!cell || !note) return;
    const room = cell.getBoundingClientRect();
    const slack = Math.max(0, (room.width - note.offsetWidth) / 2);
    const off = window.innerWidth / 2 - (room.left + room.width / 2);
    note.style.left = `${Math.max(-slack, Math.min(slack, off))}px`;
  };
  useLayoutEffect(centre);
  useEffect(() => {
    const watch = new ResizeObserver(centre);
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, []);
  return (
    <div className="hx-say" ref={ref}>
      {children}
    </div>
  );
}

/** A phone moves in on the tiles in play. This steps back to the whole board, and in again. */
function WholeMap() {
  const close = useGame((s) => s.phase === 'placing' || s.phase === 'attacking');
  if (!COARSE_POINTER || !close) return null;
  const label = say('Show the whole map, or the tiles in play', 'Bütün haritayı ya da oynanan kareleri göster');
  return (
    <button className="hx-icon" onClick={pressed(() => cameraCalls.overview())} title={label} aria-label={label}>
      <Icon box={20}>
        <path d="M2.5 5 L7.5 3 L12.5 5 L17.5 3 V15 L12.5 17 L7.5 15 L2.5 17 Z M7.5 3 V15 M12.5 5 V17" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      </Icon>
    </button>
  );
}

function SoundToggle() {
  const on = useSoundEnabled();
  const label = on ? say('Sound off', 'Sesi kapat') : say('Sound on', 'Sesi aç');
  return (
    <button
      className={`hx-icon${on ? '' : ' is-off'}`}
      onClick={() => {
        sound.setEnabled(!on);
        if (!on) sound.play('click');
      }}
      aria-pressed={on}
      aria-label={label}
      title={label}
    >
      <Icon box={20}>
        <path d="M3 7.5h3l4-3.5v12l-4-3.5H3z" fill="currentColor" />
        <path d={on ? 'M13 7a4.2 4.2 0 0 1 0 6M15.2 4.8a7.4 7.4 0 0 1 0 10.4' : 'M13 7.5l5 5M18 7.5l-5 5'} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </Icon>
    </button>
  );
}

/** Shown only where the browser can go full screen (not on iPhones). */
function FullscreenToggle() {
  const [full, setFull] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  // The phone app always fills the screen.
  if (!document.fullscreenEnabled || 'ReactNativeWebView' in window) return null;
  const label = full ? say('Leave full screen', 'Tam ekrandan çık') : say('Full screen', 'Tam ekran');
  return (
    <button
      className="hx-icon"
      onClick={pressed(() => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else
          void document.documentElement
            .requestFullscreen()
            // Android then also keeps the screen on its side; elsewhere the call is simply refused.
            .then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
            .catch(() => {});
      })}
      aria-label={label}
      title={label}
    >
      <Icon box={20}>
        <path
          d={full ? 'M7.5 3v4.5H3M12.5 3v4.5H17M7.5 17v-4.5H3M12.5 17v-4.5H17' : 'M3 7.5V3h4.5M17 7.5V3h-4.5M3 12.5V17h4.5M17 12.5V17h-4.5'}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Icon>
    </button>
  );
}

/** The two dice of a fight, side by side, with the outcome underneath. */
function Fight({ combat }: { combat: CombatView }) {
  const rolling = combat.stage === 'rolling';
  const side = (s: CombatView['attacker'], role: string, won: boolean) => (
    <div className={`hx-fighter${rolling ? '' : won ? ' is-winner' : ' is-loser'}`} style={kingdom(teamOf(s.color))}>
      <img src={KINGDOM_ART[teamOf(s.color)].avatar} alt="" draggable={false} />
      <span className="hx-roll">
        {rolling ? '?' : s.roll}
        {s.bonus > 0 && <small>+{s.bonus}</small>}
      </span>
      <small className="hx-role">{role}</small>
    </div>
  );
  return (
    <div className="hx-fight hx-panel">
      <div className="hx-fight-row">
        {side(combat.attacker, say('Attacker', 'Saldıran'), combat.attackerWins)}
        <span className="hx-versus">
          <Swords />
        </span>
        {side(combat.defender, combat.defender.isCastle ? say('Castle', 'Kale') : say('Defender', 'Savunan'), !combat.attackerWins)}
      </div>
      <div className="hx-fight-line">{rolling ? say('The dice are cast…', 'Zarlar atıldı…') : combat.stage === 'rolled' ? (combat.attackerWins ? say('Charge!', 'Hücum!') : say('The defence stands firm', 'Savunma sağlam duruyor')) : combat.outcome}</div>
    </div>
  );
}

// ── The whole HUD ──────────────────────────────────────────────────────
/** How the match ended, in one line. */
function verdict(turns: number, how: Victory | 'fallen' | null, winner: PlayerState): string {
  const turn = Math.min(turns, TURN_LIMIT);
  if (winner.color === 'purple') return say(`burnt your castle on turn ${turn}`, `${turn}. turda kaleni yaktı`);
  if (how === 'fallen') return say(`took your castle on turn ${turn}`, `${turn}. turda kaleni düşürdü`);
  if (how === 'land') return say(`took ${percent(hexShare(winner))} of the land in ${turn} turns`, `${turn} turda toprakların ${percent(hexShare(winner))} kadarını aldı`);
  if (how === 'time') return say(`held the largest realm after ${TURN_LIMIT} turns`, `${TURN_LIMIT} turun sonunda en geniş topraklar onun`);
  return say(`brought down every castle in ${turn} turns`, `${turn} turda bütün kaleleri düşürdü`);
}

export function HexHud({ onMenu, onNext }: { onMenu: () => void; onNext: () => void }) {
  useSay();
  useEffect(() => countTips(), []);
  const gs = useGame((s) => s.gs);
  useGame((s) => s.version);
  const phase = useGame((s) => s.phase);
  const placementsLeft = useGame((s) => s.placementsLeft);
  const placementsTotal = useGame((s) => s.placementsTotal);
  const rolled = useGame((s) => s.dice.main.value);
  const banner = useGame((s) => s.banner);
  const combat = useGame((s) => s.combat);
  const winner = useGame((s) => s.winner);
  const selected = useGame((s) => s.selected);
  const committed = useGame((s) => s.committed);
  const how = useGame((s) => s.how);
  const turnOption = useGame((s) => s.turnOption);
  const { roll, chooseOption, cancelAttack, stopAttack, restart, reroll, grid } = useGame.getState();

  const current = currentPlayer(gs);
  const players = Object.values(gs.players);
  const me = viewerOf(gs);
  const yours = isMine(gs, current.id);
  // A match over the internet: another person decides, on another device.
  const match = useRoom((s) => s.match);
  const cutOff = useRoom((s) => s.match > 0 && s.link !== 'open');
  const reach = useRoom((s) => s.room?.seats[current.id]);
  const friend = match > 0 && !yours && !gs.raid?.acting && isPerson(gs, current.id) && !gs.auto;
  const quest = questOf(gs.quest);
  const shared = (gs.people?.length ?? 1) > 1 && !gs.mine;
  const champion = winner ? gs.players[winner] : null;
  // On a full board there is nowhere to put new squads.
  const roomLeft = phase !== 'choosing' || hexPlacements(grid, me.id).size > 0;
  const hurried = useGame((s) => s.hurried);
  const hurry = useGame((s) => s.hurry);
  const canRoll = yours && (phase === 'ready' || phase === 'choosing') && roomLeft;
  const throwDie = () => (phase === 'choosing' ? chooseOption('A') : roll());

  /** What the big gold button does right now; when there is nothing to press it says what is going on. */
  const action: { label: string; sub?: string; icon?: ReactNode; run?: () => void } =
    phase === 'ready' && yours
      ? { label: say('Roll', 'Zar At'), icon: <DieIcon />, run: roll }
      : phase === 'choosing'
        ? { label: choiceText('B').title, sub: choiceText('B').sub, run: () => chooseOption('B') }
        : phase === 'attacking'
          ? committed
            ? { label: say('Stop', 'Akını Bitir'), run: stopAttack }
            : { label: say('Back', 'Vazgeç'), run: cancelAttack }
          : phase === 'over'
            ? match
              ? { label: say('To the Room', 'Odaya Dön'), run: room.lobby }
              : { label: say('New Match', 'Yeni Maç'), run: () => restart() }
            : {
                label: phase === 'placing' ? points(placementsLeft) : phase === 'combat' && yours ? say('Attack', 'Savaş') : yours ? (gs.auto ? say('Wait', 'Bekle') : say('Roll', 'Zar At')) : hurried || friend ? say('Wait', 'Bekle') : say('Hurry', 'Hızlandır'),
                run: !yours && !combat && !hurried && !friend ? hurry : undefined,
                icon: phase === 'combat' && yours ? <Swords /> : !yours && !combat && !hurried && !friend ? <Forward /> : undefined,
              };

  /** The bar's figures make way for what there is to choose: the kinds of squad, or what to do beside an enemy. Nothing to press lies over the board. */
  const choosingKind = phase === 'placing' && yours;
  const choosingMove = phase === 'choosing' && yours;

  return (
    <div className={`hx-hud${combat ? ' is-duel' : ''}`} style={kingdom(current.color)}>
      <header className="hx-top">
        <div className="hx-lords">
          <Lord player={me} active={yours} />
          {players
            .filter((p) => p.id !== me.id && p.castleMaxHP > 0)
            .map((p) => (
              <Rival key={p.id} player={p} active={p.id === current.id} />
            ))}
        </div>
        <Say>
          {cutOff && phase !== 'over' && (
            <div className="hx-note hx-panel is-war">
              <b>{say('Connection lost', 'Bağlantı koptu')}</b>
              <span>{say('Trying again…', 'Yeniden bağlanılıyor…')}</span>
            </div>
          )}
          {!cutOff && yours && gs.auto && phase !== 'over' && !combat && (
            <div className="hx-note hx-panel is-quiet">
              <b>{say('Your time is up, the computer plays this turn', 'Süren doldu, bu turu bilgisayar oynuyor')}</b>
            </div>
          )}
          {!cutOff && phase === 'choosing' && yours && (
            <div className="hx-note hx-panel">
              <b>{say('Your move', 'Hamleni seç')}</b>
            </div>
          )}
          {!cutOff && phase === 'attacking' && (
            <div className="hx-note hx-panel is-war">
              <b>{selected ? say('Pick a target', 'Hedefini seç') : say('Pick a squad', 'Birliğini seç')}</b>
              <span>{turnOption === 'C' ? say('The charge lasts while you win', 'Akın kazandıkça sürer') : say('One attack', 'Bir saldırı hakkın var')}</span>
            </div>
          )}
          {!cutOff && phase === 'placing' && (
            <div className="hx-note hx-panel">
              <b>
                <i className="hx-rolled">{rolled}</i>
                {say('Place', 'Yerleştir')}
                {current.color === 'yellow' && yours && !gs.rerolled && placementsLeft === placementsTotal && (
                  <button className="hx-again" onClick={pressed(reroll)}>
                    {say('Throw again', 'Yeniden at')}
                  </button>
                )}
              </b>
              <span className="hx-pips" aria-label={say(`${placementsLeft} points left`, `${placementsLeft} puan kaldı`)}>
                {Array.from({ length: placementsTotal }, (_, i) => (
                  <i key={i} className={i < placementsLeft ? 'on' : ''} />
                ))}
              </span>
            </div>
          )}
          {!cutOff && !yours && !combat && phase !== 'over' && (
            <div className="hx-note hx-panel is-quiet">
              <b>
                {friend && reach === 'away'
                  ? say(`${shortOf(current.color)} lost the connection`, `${shortOf(current.color)}: bağlantısı koptu`)
                  : friend
                    ? say(`${shortOf(current.color)} is thinking`, `${shortOf(current.color)} düşünüyor`)
                    : say(`${shortOf(current.color)} is playing`, `${shortOf(current.color)} oynuyor`)}
              </b>
            </div>
          )}
        </Say>
        <div className="hx-tools">
          <WholeMap />
          <Omens />
          <TurnPlate />
          <SoundToggle />
          <FullscreenToggle />
          <button className="hx-icon" onClick={pressed(onMenu)} aria-label={say('Menu', 'Menü')} title={say('Menu', 'Menü')}>
            <Icon box={20}>
              <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
            </Icon>
          </button>
        </div>
      </header>

      {!COARSE_POINTER && <MiniMap />}

      {banner && phase !== 'over' && (
        <div className="hx-banner" key={banner.id} style={kingdom(teamOf(banner.color))}>
          <b>{banner.text}</b>
          {banner.sub && <span>{banner.sub}</span>}
        </div>
      )}

      <div className="hx-bottom">
        <div className="hx-status">
          {phase !== 'combat' && <Tip />}
          {phase === 'combat' && combat && <Fight combat={combat} />}
        </div>

        <footer className="hx-foot">
          <div className="hx-bar">
            {choosingKind ? (
              <Kinds left={placementsLeft} of={KINDS.slice(0, 2)} />
            ) : choosingMove ? (
              <ChoiceButton option="A" disabled={!roomLeft} note={roomLeft ? undefined : say('No empty tile beside you', 'Yanında boş yer yok')} />
            ) : (
              <div className="hx-wing">
                <span className="hx-stat">
                  <b>{me.unitCount}</b>
                  <small>{say('Squads', 'Birliğin')}</small>
                </span>
                <span className="hx-stat">
                  <b>
                    {me.castleHP}/{me.castleMaxHP}
                  </b>
                  <small>{say('Castle', 'Kale')}</small>
                </span>
              </div>
            )}
            <button className={`hx-medal${canRoll ? ' is-ready' : ''}`} onClick={pressed(throwDie)} disabled={!canRoll} aria-label={say('Roll the die', 'Zar at')} title={canRoll ? say('Roll the die', 'Zar at') : undefined}>
              <img src={url('medal.webp')} alt="" draggable={false} />
            </button>
            {choosingKind ? (
              <Kinds left={placementsLeft} of={KINDS.slice(2)} />
            ) : choosingMove ? (
              <ChoiceButton option="C" />
            ) : (
              <div className="hx-wing" title={say(`${percent(DOMINION)} of the land wins the match`, `Toprakların ${percent(DOMINION)} kadarını tutan kazanır`)}>
                <span className="hx-stat">
                  <b>{percent(hexShare(me))}</b>
                  <small>{say('Land', 'Toprak')}</small>
                </span>
                <span className="hx-stat">
                  <b>{percent(DOMINION)}</b>
                  <small>{say('Goal', 'Hedef')}</small>
                </span>
              </div>
            )}
          </div>
          <button className={`hx-gold hx-act${action.run ? '' : ' is-idle'}`} onClick={action.run && pressed(action.run)} disabled={!action.run}>
            {action.icon}
            <span>
              {action.label}
              {action.sub && <small>{action.sub}</small>}
            </span>
          </button>
        </footer>
      </div>

      {phase === 'over' && champion && (
        <div className={`hx-end${isMine(gs, champion.id) ? ' is-won' : ''}`} style={kingdom(champion.color)}>
          <div className="hx-end-card hx-panel">
            <img src={KINGDOM_ART[champion.color].shield} alt="" draggable={false} />
            <small>{shared && isPerson(gs, champion.id) ? say('Victory', 'Zafer') : isMine(gs, champion.id) ? say('Victory is yours', 'Zafer senin') : say('You have lost', 'Yenildin')}</small>
            <b>{nameOf(champion.color)}</b>
            <span>{verdict(gs.currentTurn, how, champion)}</span>
            <div className="hx-ranks">
              {players
                .filter((p) => p.castleMaxHP > 0)
                .sort((a, b) => hexShare(b) - hexShare(a))
                .map((p) => (
                  <span key={p.id} className={isMine(gs, p.id) ? 'is-me' : ''}>
                    <img src={KINGDOM_ART[p.color].avatar} alt="" draggable={false} />
                    {shortOf(p.color)} <em>{p.isAlive ? percent(hexShare(p)) : '×'}</em>
                  </span>
                ))}
            </div>
            <Spoils />
            <div className="hx-end-buttons">
              <button className="hx-plain" onClick={pressed(onMenu)}>
                {say('Menu', 'Menü')}
              </button>
              {match ? (
                <button className="hx-gold" onClick={pressed(room.lobby)}>
                  <span>{say('To the Room', 'Odaya Dön')}</span>
                </button>
              ) : quest && isPerson(gs, champion.id) && !quest.id.includes('-') && Number(quest.id) < QUESTS.length ? (
                <button className="hx-gold" onClick={pressed(onNext)}>
                  <span>{say('Next Battle', 'Sıradaki Savaş')}</span>
                </button>
              ) : (
                <button className="hx-gold" onClick={pressed(() => restart())}>
                  <span>{quest ? say('Try Again', 'Yeniden Dene') : say('New Match', 'Yeni Maç')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
