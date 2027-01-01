import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { tellShell } from '../audio/buzz';
import { sound, useSoundEnabled } from '../audio/sound';
import { QUESTS, dailyQuest, questOf, type Quest } from '../core/Campaign';
import type { Level } from '../core/HexAi';
import { CASTLE_HP, DOMINION, GUARD_POWER, PLAYERS, SIEGE_POWER, TURN_LIMIT } from '../core/HexGrid';
import { MAPS, MAP_IDS, type MapId } from '../core/maps';
import { keptRoom, invited, room, useRoom } from '../net/room';
import { choose, say, useSay, useSettings } from '../settings';
import { kingdomName, savedMatch, useGame, type MatchSetup } from '../state/game';
import { DEEDS, deedDone, nextQuest, streakNow, useProgress } from '../state/progress';
import { KINGDOM_ART } from '../ui/art';
import { OnlinePage, RoomPage, troubleText } from './Online';
import { BannerPage } from './BannerPage';
import { bannerUrl, read } from './banners';
import { Icon, Stars, giftOf, pressed, starText } from './HexHud';
import { url } from './assets';
import { deedText } from './deeds';
import { landName, landNote, setupOf } from './journey';
import { TEAM_LIGHT } from './materials';
import './hex-menu.css';

type Page = 'home' | 'banner' | 'setup' | 'online' | 'quests' | 'deeds' | 'how' | 'settings';

export const levelName = (level: Level) => ({ easy: say('Easy', 'Kolay'), normal: say('Normal', 'Normal'), hard: say('Hard', 'Zor') })[level];

/** The rules, a picture and two sentences at a time. */
const lessons = (): { picture: string; title: string; text: string }[] => [
  {
    picture: 'nasil-amac.webp',
    title: say('The aim', 'Amaç'),
    text: say(
      `Bring down the rival castles, or hold ${DOMINION * 100}% of the land. If nobody has won after ${TURN_LIMIT} turns, the largest realm wins.`,
      `Rakip kaleleri düşür ya da toprakların %${DOMINION * 100} kadarını ele geçir. ${TURN_LIMIT} turda kimse kazanamazsa en geniş toprağı olan kazanır.`,
    ),
  },
  {
    picture: 'nasil-yayil.webp',
    title: say('Expand', 'Yayıl'),
    text: say(
      'The die gives you points for squads. Set them on the glowing tiles, next to your castle or your own squads.',
      'Zar sana birlik puanı verir. Birliklerini parlayan altıgenlere, kalenin ya da öteki birliklerinin yanına yerleştir.',
    ),
  },
  {
    picture: 'nasil-birlik.webp',
    title: say('Four kinds of squad', 'Dört tür birlik'),
    text: say(
      `Riders cost 1 point. Archers cost 2 and strike from two tiles away without risk. Guards cost 2 and defend with +${GUARD_POWER}. An engine costs 3: +${SIEGE_POWER} against castles, from two tiles.`,
      `Atlı 1 puan. Okçu 2 puan, iki kare öteden risksiz vurur. Muhafız 2 puan, savunmada +${GUARD_POWER}. Mancınık 3 puan: kaleye +${SIEGE_POWER}, iki kareden vurur.`,
    ),
  },
  {
    picture: 'nasil-saldir.webp',
    title: say('Attack', 'Saldır'),
    text: say(
      'Both sides roll; the higher die wins and a tie goes to the defender. Win and the enemy squad is yours, lose and your attacker is gone.',
      'İki taraf da zar atar, büyük atan kazanır; beraberlikte savunan yerini korur. Kazanırsan düşman birliği senin olur, kaybedersen saldıran birliğin gider.',
    ),
  },
  {
    picture: 'nasil-destek.webp',
    title: say('Surround', 'Etrafını sar'),
    text: say(
      'Every other squad of yours beside the target adds +1 to your die, up to +2. The number on the target is your chance of winning.',
      'Hedefin yanındaki her öteki birliğin zarına +1 ekler, en çok +2. Hedefin üstündeki yüzde, kazanma şansındır.',
    ),
  },
  {
    picture: 'nasil-kale.webp',
    title: say('Take the castles', 'Kaleleri düşür'),
    text: say(
      `A castle takes ${CASTLE_HP} hits. A charge goes on for as long as you win, but a blow on a castle ends it. Every castle you bring down adds +1 to your attacks for good.`,
      `Kale ${CASTLE_HP} vuruşta düşer. Akın kazandıkça sürer, ama kaleye vurunca biter. Düşürdüğün her kale saldırı zarına kalıcı +1 ekler.`,
    ),
  },
  {
    picture: 'nasil-odul.webp',
    title: say('Prizes on the map', 'Haritadaki ödüller'),
    text: say(
      'Step on them to claim them for three turns. Crystal: 2 more points per roll. Golden shrine: +1 attack. Ruin: +1 defence.',
      'Üstüne birlik koyan üç tur kullanır. Kristal: her atışta 2 puan fazla. Altın sunak: saldırıya +1. Harabe: savunmaya +1.',
    ),
  },
  {
    picture: 'nasil-tehlike.webp',
    title: say('What comes from outside', 'Dışarıdan gelenler'),
    text: say(
      'Barbarians ride in at the purple tiles and attack everybody; switch them on for a new match. Some lands strike too: squads on the striped tiles are lost when the round ends.',
      'Barbarlar mor karelerden girer ve herkese saldırır; yeni savaşta açıp kapatırsın. Bazı haritalar da vurur: çizgili karelerdeki birlikler tur bitince gider.',
    ),
  },
];

interface ChoiceProps<T> {
  label: string;
  value: T;
  options: [T, string][];
  onPick: (v: T) => void;
  /** Only to be read: somebody else chooses. */
  fixed?: boolean;
}

export function Choice<T extends string | boolean>({ label, value, options, onPick, fixed }: ChoiceProps<T>) {
  return (
    <div className="hx-row" role="group" aria-label={label}>
      <span>{label}</span>
      <div>
        {options.map(([v, text]) => (
          <button key={String(v)} className={v === value ? 'on' : ''} aria-pressed={v === value} disabled={fixed} onClick={pressed(() => onPick(v))}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function Lessons({ onDone }: { onDone: () => void }) {
  const [at, setAt] = useState(0);
  const all = lessons();
  const l = all[at];
  const last = at === all.length - 1;
  return (
    <div className="hx-menu is-book">
      <div className="hx-book hx-panel">
        {/* A picture of its own per page: the last one must not stay while the next loads. */}
        <img key={l.picture} src={url(l.picture)} alt="" draggable={false} />
        <div className="hx-book-text">
          <small>
            {at + 1}/{all.length}
          </small>
          <h2>{l.title}</h2>
          <p>{l.text}</p>
          <div className="hx-book-buttons">
            <button className="hx-plain" onClick={pressed(() => (at ? setAt(at - 1) : onDone()))}>
              {say('Back', 'Geri')}
            </button>
            <button className="hx-gold" onClick={pressed(() => (last ? onDone() : setAt(at + 1)))}>
              <span>{last ? say('Got it', 'Anladım') : say('Next', 'İleri')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A land in small: every tile of its board. */
export function LandPicture({ id }: { id: MapId }) {
  const paths = useMemo(() => {
    const by: Record<string, string> = {};
    MAPS[id].rows.forEach((row, y) =>
      [...row].forEach((s, x) => {
        if (s === ' ') return;
        const cx = (x + (y % 2) * 0.5 + 0.5) * 10;
        const cy = y * 8.66 + 5.8;
        const key = '1234'.includes(s) ? s : s === '=' ? '.' : s;
        by[key] = (by[key] ?? '') + `M${cx} ${cy - 5.5}l4.7 2.75v5.5l-4.7 2.75l-4.7 -2.75v-5.5z`;
      }),
    );
    return Object.entries(by);
  }, [id]);
  const tone: Record<string, string> = { ...PICTURE[id], t: '#8ad2ff', 1: TEAM_LIGHT.blue, 2: TEAM_LIGHT.yellow, 3: TEAM_LIGHT.green, 4: TEAM_LIGHT.red };
  return (
    <svg viewBox="0 0 176 98" aria-hidden="true">
      {paths.map(([s, d]) => (
        <path key={s} d={d} fill={tone[s] ?? tone['.']} />
      ))}
    </svg>
  );
}
const PICTURE: Record<MapId, Record<string, string>> = {
  vale: { '.': '#6c7a45', f: '#2f4423', m: '#6d6a64', '~': '#4a97bd' },
  frost: { '.': '#c3d0da', f: '#4f6c62', m: '#7c8792', i: '#7cc3ea' },
  ash: { '.': '#5b504a', f: '#332a27', m: '#756a63', '~': '#ff7427' },
  steppe: { '.': '#b2914a', f: '#5d6a2c', m: '#8b7c66' },
};

/** Who sits where: the player's own seat first, then the one across the board, then the others. */
const ACROSS: Record<string, string> = { player1: 'player4', player4: 'player1', player2: 'player3', player3: 'player2' };
const seatsFor = (seat: string, n: number) => [seat, ACROSS[seat], ...PLAYERS.map((p) => p.id).filter((p) => p !== seat && p !== ACROSS[seat])].slice(0, n);

interface PlayProps {
  onPlay: (map: MapId, setup: MatchSetup) => void;
  onBack: () => void;
}

/** Everything about a new match on one page. */
function Setup({ onPlay, onBack, replaces }: PlayProps & { replaces: boolean }) {
  const s = useSettings();
  const people = seatsFor(s.seat, s.players);
  const team = PLAYERS.find((p) => p.id === s.seat)!.color;
  return (
    <div className="hx-menu is-book">
      <div className="hx-setup hx-panel">
        <div className="hx-lands" role="group" aria-label={say('Land', 'Harita')}>
          {MAP_IDS.map((id) => (
            <button key={id} className={`hx-land${s.map === id ? ' on' : ''}`} aria-pressed={s.map === id} onClick={pressed(() => choose({ map: id }))}>
              <LandPicture id={id} />
              <b>{landName(id)}</b>
              <span>{landNote(id)}</span>
            </button>
          ))}
        </div>
        <div className="hx-setup-side">
          <div className="hx-seats" role="group" aria-label={say('Your kingdom', 'Krallığın')}>
            {PLAYERS.map(({ id, color }) => {
              const n = people.indexOf(id) + 1;
              return (
                <button key={id} className={s.seat === id ? 'on' : n ? 'is-taken' : ''} aria-pressed={s.seat === id} aria-label={kingdomName(color)} style={{ '--k': TEAM_LIGHT[color] } as CSSProperties} onClick={pressed(() => choose({ seat: id }))}>
                  <img src={KINGDOM_ART[color].shield} alt="" draggable={false} />
                  {s.players > 1 && n > 0 && <i>{n}</i>}
                </button>
              );
            })}
          </div>
          <p className="hx-gift">
            <b>{kingdomName(team)}</b> {giftOf(team).title}
          </p>
          <Choice label={say('Rivals', 'Rakipler')} value={s.level} options={(['easy', 'normal', 'hard'] as Level[]).map((l) => [l, levelName(l)])} onPick={(level) => choose({ level })} />
          <Choice label={say('Players', 'Oyuncu')} value={String(s.players)} options={['1', '2', '3', '4'].map((n) => [n, n])} onPick={(n) => choose({ players: Number(n) })} />
          <Choice label={say('Barbarians', 'Barbarlar')} value={s.raid} options={[[false, say('Off', 'Yok')], [true, say('On', 'Var')]]} onPick={(raid) => choose({ raid })} />
          <p className="hx-gift">
            {s.players > 1
              ? say('Everybody plays on this device, taking turns.', 'Herkes bu cihazda, sırayla oynar.')
              : s.raid
                ? say('From turn 4 on, barbarians ride in and attack everybody.', '4. turdan sonra haritanın kenarından barbarlar gelir, herkese saldırır.')
                : replaces
                  ? say('This replaces the match in progress.', 'Süren savaşın yerine geçer.')
                  : ' '}
          </p>
          <div className="hx-book-buttons">
            <button className="hx-plain" onClick={pressed(onBack)}>
              {say('Back', 'Geri')}
            </button>
            <button className="hx-gold" onClick={pressed(() => onPlay(s.map, { level: s.level, people, raid: s.raid, quest: null }))}>
              <span>{say('Begin', 'Başlat')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The campaign, and the battle of the day. */
function Quests({ onPlay, onBack }: PlayProps) {
  const { stars, daily } = useProgress();
  const open = nextQuest(stars);
  const day = dailyQuest();
  const [at, setAt] = useState<Quest>(() => QUESTS[open < 0 ? QUESTS.length - 1 : open]);
  const isDay = at.id.includes('-');
  const got = isDay ? (daily.last === day.id ? daily.stars : 0) : (stars[at.id] ?? 0);
  const streak = streakNow(daily);
  const team = PLAYERS.find((p) => p.id === at.you)!.color;
  return (
    <div className="hx-menu is-book">
      <div className="hx-quests hx-panel">
        <div>
          <button className={`hx-day${isDay ? ' on' : ''}`} onClick={pressed(() => setAt(day))}>
            <b>{say(...day.name)}</b>
            <span>{daily.last === day.id ? say(`Won today · ${streak} in a row`, `Bugün kazandın · ${streak} gün üst üste`) : streak ? say(`${streak} days in a row, keep it up`, `${streak} gün üst üste, bozma`) : say('A new one every day', 'Her gün yenisi')}</span>
          </button>
          <div className="hx-steps">
            {QUESTS.map((q, i) => {
              const locked = open >= 0 && i > open;
              return (
                <button key={q.id} className={`is-${q.map}${q === at ? ' on' : ''}`} disabled={locked} aria-label={`${q.id}. ${say(...q.name)}`} onClick={pressed(() => setAt(q))}>
                  <b>{q.id}</b>
                  <Stars got={[1, 2, 3].map((n) => (stars[q.id] ?? 0) >= n)} />
                </button>
              );
            })}
          </div>
        </div>
        <div className="hx-quest">
          <small>
            {landName(at.map)} · {levelName(at.level)}
            {at.raid && ` · ${say('barbarians', 'barbarlar')}`}
          </small>
          <h2>{say(...at.name)}</h2>
          <p>{say(...at.tale)}</p>
          <div className="hx-sides">
            <img src={KINGDOM_ART[team].shield} alt={kingdomName(team)} draggable={false} />
            <i>{say('against', 'karşı')}</i>
            {at.rivals.map((r) => {
              const c = PLAYERS.find((p) => p.id === r)!.color;
              return <img key={r} src={KINGDOM_ART[c].shield} alt={kingdomName(c)} draggable={false} />;
            })}
          </div>
          <ul>
            {starText(at).map((t, i) => (
              <li key={t} className={got > i ? 'on' : ''}>
                {t}
              </li>
            ))}
          </ul>
          <div className="hx-book-buttons">
            <button className="hx-plain" onClick={pressed(onBack)}>
              {say('Back', 'Geri')}
            </button>
            <button className="hx-gold" onClick={pressed(() => onPlay(at.map, setupOf(at)))}>
              <span>{say('March', 'Savaşa')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Deeds({ onBack }: { onBack: () => void }) {
  const counts = useProgress((s) => s.counts);
  useEffect(() => useProgress.setState({ fresh: [] }), []);
  const done = DEEDS.filter(([d]) => deedDone(d, counts)).length;
  return (
    <div className="hx-menu is-book">
      <div className="hx-deeds hx-panel">
        <header>
          <h2>
            {say('Deeds', 'Başarılar')} <small>{done}/{DEEDS.length}</small>
          </h2>
          <button className="hx-plain" onClick={pressed(onBack)}>
            {say('Back', 'Geri')}
          </button>
        </header>
        <div className="hx-deed-list">
          {DEEDS.map(([d, need]) => {
            const { name, text } = deedText(d);
            const n = Math.min(need, counts[d] ?? 0);
            return (
              <div key={d} className={n >= need ? 'on' : ''} style={{ '--n': n / need } as CSSProperties}>
                <b>{name}</b>
                <span>{text}</span>
                {need > 1 && (
                  <i>
                    {n}/{need}
                  </i>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface MenuProps {
  /** A match is under way behind the menu. */
  running: boolean;
  onContinue: () => void;
  onNew: (map: MapId, setup: MatchSetup) => void;
}

export function Menu({ running, onContinue, onNew }: MenuProps) {
  // The book opens with its pictures already there.
  useEffect(() => {
    for (const l of lessons()) new Image().src = url(l.picture);
  }, []);
  useSay();
  const { room: inside, match, link, trouble } = useRoom();
  // Somebody who followed a friend's link goes straight in.
  const settings = useSettings();
  const { named } = settings;
  const [page, setPage] = useState<Page>(() => (invited && link === 'off' ? (named ? 'online' : 'banner') : 'home'));
  /** Where somebody was going who is asked for name and banner first. */
  const [after, setAfter] = useState<Page>(() => (invited ? 'online' : 'home'));
  const go = (to: Page) => {
    setAfter(to);
    setPage(named ? to : 'banner');
  };
  useEffect(() => {
    if (named) room.follow();
  }, [named]);
  const waits = !!inside && !match;
  useEffect(() => {
    const back = () => (waits ? room.leave() : page === 'home' ? tellShell({ leave: true }) : setPage('home'));
    window.addEventListener('dd-back', back);
    return () => window.removeEventListener('dd-back', back);
  }, [page, waits]);
  const soundOn = useSoundEnabled();
  const turn = useGame((s) => s.gs.currentTurn);
  const level = useGame((s) => s.level);
  const questId = useGame((s) => s.gs.quest);
  const { stars, fresh, counts } = useProgress();
  const [kept] = useState(savedMatch);
  // Looked up again whenever this device has entered or left one.
  const seat = useMemo(keptRoom, [link, inside]);
  // A room this device was in a while ago, until it turns out to be closed.
  const returns = !match && !trouble && seat;
  const current = running ? { turn, level, quest: questId } : kept ? { turn: kept.gs.currentTurn, level: kept.level, quest: kept.gs.quest } : null;
  const home = () => {
    room.hush();
    setPage('home');
  };

  if (waits) return <RoomPage />;
  if (page === 'banner') return <BannerPage first={!named} onDone={() => setPage(after)} />;
  if (page === 'online' && !match) return <OnlinePage onBack={home} />;
  if (page === 'how') return <Lessons onDone={home} />;
  if (page === 'setup') return <Setup onPlay={onNew} onBack={home} replaces={!!current} />;
  if (page === 'quests') return <Quests onPlay={onNew} onBack={home} />;
  if (page === 'deeds') return <Deeds onBack={home} />;
  const quest = questOf(current?.quest);
  const total = Object.values(stars).reduce((a, b) => a + b, 0);

  const back = (
    <button className="hx-back" onClick={pressed(() => setPage('home'))}>
      <Icon box={20}>
        <path d="M12 4l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </Icon>
      {say('Back', 'Geri')}
    </button>
  );
  const item = (title: string, sub: string | null, run: () => void, first = false): ReactNode => (
    <button className={`hx-item hx-panel${first ? ' is-first' : ''}`} onClick={pressed(run)}>
      <b>{title}</b>
      {sub && <span>{sub}</span>}
    </button>
  );

  const flag = read(settings.flag);
  return (
    <div className="hx-menu">
      {page === 'home' && (
        <button
          className="hx-me hx-panel"
          onClick={pressed(() => {
            setAfter('home');
            setPage('banner');
          })}
        >
          {flag ? (
            <img src={bannerUrl(flag, null, 'flag', 96)} alt="" draggable={false} />
          ) : (
            <Icon>
              <path d="M5 2V22M5 3.5H19.5L16 8.5L19.5 13.5H5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </Icon>
          )}
          {settings.name || (flag ? say('Your banner', 'Sancağın') : say('Make your banner', 'Sancağını yap'))}
        </button>
      )}
      <div className={`hx-menu-side is-${page}`}>
        <div className="hx-title" lang="en">
          <span>Dice</span> <span>Dominion</span>
        </div>

        {page === 'home' && (
          <nav className="hx-items">
            {match > 0 && (
              <>
                {item(say('Continue', 'Devam Et'), say(`With friends · Turn ${turn}`, `Arkadaşlarla · Tur ${turn}`), onContinue, true)}
                {item(say('Leave the Room', 'Odadan Ayrıl'), say('The computer plays on for you', 'Yerine bilgisayar oynar'), room.leave)}
              </>
            )}
            {!match && trouble && <p className="hx-hint">{troubleText(trouble)}</p>}
            {!match && current && item(say('Continue', 'Devam Et'), `${say('Turn', 'Tur')} ${current.turn} · ${quest ? say(...quest.name) : levelName(current.level)}`, onContinue, !returns)}
            {!match && item(say('New Match', 'Yeni Savaş'), say('Land, kingdom, players, barbarians', 'Harita, krallık, oyuncu, barbarlar'), () => go('setup'), !current && !returns)}
            {returns && item(say('Back to the Room', 'Odaya Dön'), say(`With friends · code ${seat.code}`, `Arkadaşlarla · kod ${seat.code}`), room.resume, true)}
            {!match && !returns && item(say('With Friends', 'Arkadaşlarla'), say('Over the internet, everybody on their own device', 'İnternetten, herkes kendi cihazında'), () => go('online'))}
            {!match && item(say('Campaign', 'Sefer'), say(`12 battles · ${total}/36 stars`, `12 savaş · ${total}/36 yıldız`), () => go('quests'))}
            <div className="hx-small">
              <button className="hx-plain" onClick={pressed(() => setPage('deeds'))}>
                {say('Deeds', 'Başarılar')}
                {fresh.length > 0 ? <i>{fresh.length}</i> : <small>{DEEDS.filter(([d]) => deedDone(d, counts)).length}/{DEEDS.length}</small>}
              </button>
              <button className="hx-plain" onClick={pressed(() => setPage('how'))}>
                {say('How to Play', 'Nasıl Oynanır')}
              </button>
              <button className="hx-plain" onClick={pressed(() => setPage('settings'))}>
                {say('Settings', 'Ayarlar')}
              </button>
            </div>
          </nav>
        )}

        {page === 'settings' && (
          <div className="hx-items">
            <Choice label={say('Sound', 'Ses')} value={soundOn} options={[[true, say('On', 'Açık')], [false, say('Off', 'Kapalı')]]} onPick={(v) => sound.setEnabled(v)} />
            <Choice label={say('Music', 'Müzik')} value={settings.music} options={[[true, say('On', 'Açık')], [false, say('Off', 'Kapalı')]]} onPick={(music) => choose({ music })} />
            <Choice label={say('Language', 'Dil')} value={settings.lang} options={[['tr', 'Türkçe'], ['en', 'English']]} onPick={(lang) => choose({ lang })} />
            <Choice label={say('Picture', 'Görüntü')} value={settings.picture} options={[['auto', say('Auto', 'Oto')], ['sharp', say('Sharp', 'Net')], ['smooth', say('Smooth', 'Akıcı')]]} onPick={(picture) => choose({ picture })} />
            <Choice label={say('Pace', 'Oyun hızı')} value={settings.fast} options={[[false, 'Normal'], [true, say('Fast', 'Hızlı')]]} onPick={(fast) => choose({ fast })} />
            <Choice label={say('Hints', 'İpuçları')} value={settings.tips} options={[[true, say('On', 'Açık')], [false, say('Off', 'Kapalı')]]} onPick={(tips) => choose(tips ? { tips, seen: {} } : { tips })} />
            {back}
          </div>
        )}
      </div>
    </div>
  );
}
