/** The pages of a match over the internet: opening a room or typing its code, and the room itself. */
import { useEffect, useState, type CSSProperties } from 'react';
import { tellShell } from '../audio/buzz';
import type { Level } from '../core/HexAi';
import { PLAYERS } from '../core/HexGrid';
import { MAP_IDS } from '../core/maps';
import { room, useRoom, type Trouble } from '../net/room';
import { say, useSettings } from '../settings';
import { kingdomName } from '../state/game';
import { KINGDOM_ART } from '../ui/art';
import { Icon, giftOf, pressed } from './HexHud';
import { Choice, LandPicture, levelName } from './Menu';
import { landName, landNote } from './journey';
import { TEAM_LIGHT } from './materials';
import { bannerUrl, read } from './banners';

const DIGITS = 5;

export const troubleText = (t: Trouble) =>
  ({
    code: say('There is no room with this code.', 'Bu kodla açık bir oda yok.'),
    full: say('The room is full.', 'Oda dolu.'),
    playing: say('They are playing already. Ask them to let you in after the match.', 'Savaş başlamış. Maç bitince seni alabilirler.'),
    old: say('Your game is older than the room. Update it first.', 'Oyunun sürümü eski. Önce güncelle.'),
    new: say('The room was opened with an older game. Its host has to update.', 'Oda eski bir sürümle açılmış. Kuran kişi oyununu güncellemeli.'),
    gone: say('That room is closed.', 'O oda kapanmış.'),
    busy: say('Too many tries. Wait a minute.', 'Çok fazla deneme oldu. Bir dakika bekle.'),
    odd: say('The devices lost each other and the match was ended.', 'Cihazlar birbirinden ayrı düştü, maç bitirildi.'),
    elsewhere: say('This seat was opened in another window.', 'Bu oda başka bir pencerede açıldı.'),
    offline: say('No connection. Check your internet.', 'Bağlantı kurulamadı. İnternetini kontrol et.'),
  })[t];

const Erase = () => (
  <Icon>
    <path d="M9 5 H21 V19 H9 L2.5 12 Z M12.5 9 L17.5 15 M17.5 9 L12.5 15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
  </Icon>
);

/** Open a room, or type the code of a friend's. */
export function OnlinePage({ onBack }: { onBack: () => void }) {
  const { link, trouble } = useRoom();
  const [code, setCode] = useState('');
  const busy = link === 'opening';
  const add = (d: string) => {
    if (busy) return;
    room.hush();
    // After a wrong code the next digit begins another.
    const next = (code.length === DIGITS ? '' : code) + d;
    setCode(next);
    if (next.length === DIGITS) room.join(next);
  };
  const erase = () => {
    room.hush();
    setCode(code.slice(0, -1));
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) add(e.key);
      else if (e.key === 'Backspace') erase();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const settings = useSettings();
  return (
    <div className="hx-menu is-book">
      <div className="hx-online hx-panel">
        <section>
          <h2>{say('Open a room', 'Oda kur')}</h2>
          <p>{say('You get a code of five digits. Send it to your friends: up to four people, everybody on a device of their own.', 'Beş haneli bir kod alırsın. Arkadaşlarına gönder: en çok dört kişi, herkes kendi cihazında.')}</p>
          <p>{say('The computer can play the seats nobody takes.', 'Boş kalan krallıkları istersen bilgisayar oynar.')}</p>
          <div className="hx-book-buttons">
            <button className="hx-plain" onClick={pressed(onBack)}>
              {say('Back', 'Geri')}
            </button>
            <button className="hx-gold" disabled={busy} onClick={pressed(() => room.create({ map: settings.map, level: settings.level, raid: settings.raid }, settings.seat))}>
              <span>{say('Open', 'Oda Kur')}</span>
            </button>
          </div>
        </section>
        <section>
          <h2>{say('Join with a code', 'Koda katıl')}</h2>
          <div className="hx-digits" role="status" aria-label={say(`Code: ${code}`, `Kod: ${code}`)}>
            {Array.from({ length: DIGITS }, (_, i) => (
              <b key={i} className={i === code.length ? 'is-next' : ''}>
                {code[i] ?? ''}
              </b>
            ))}
          </div>
          <p className={`hx-state${trouble ? ' is-bad' : ''}`} role="status">
            {busy ? say('Connecting…', 'Bağlanılıyor…') : trouble ? troubleText(trouble) : say('Type the code your friend sent', 'Arkadaşının gönderdiği kodu yaz')}
          </p>
          <div className="hx-keys">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <button key={d} onClick={pressed(() => add(d))}>
                {d}
              </button>
            ))}
            <button className="is-quiet" onClick={pressed(() => (room.hush(), setCode('')))} aria-label={say('Clear', 'Temizle')}>
              <Icon>
                <path d="M6 6 L18 18 M18 6 L6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </Icon>
            </button>
            <button onClick={pressed(() => add('0'))}>0</button>
            <button className="is-quiet" onClick={pressed(erase)} aria-label={say('Erase the last digit', 'Son haneyi sil')}>
              <Erase />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

/** Sends the code on its way: through the phone's own sharing, or into the clipboard. */
async function share(code: string): Promise<boolean> {
  const link = `https://topogame.github.io/dice_dominion/?oda=${code}`;
  const text = say(`Let's play Dice Dominion! Room code: ${code}`, `Dice Dominion oynayalım! Oda kodu: ${code}`);
  if ('ReactNativeWebView' in window) {
    tellShell({ share: `${text}\n${link}` });
    return false;
  }
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ text, url: link });
      return false;
    }
    await navigator.clipboard.writeText(`${text}\n${link}`);
    return true;
  } catch {
    // Called off, or not allowed: the code is there to be read aloud.
    return false;
  }
}

/** The room before the match, the same for everybody; only the host can change it. */
export function RoomPage() {
  const { room: r, link, trouble } = useRoom();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);
  if (!r) return null;
  const host = r.you === r.host;
  const n = Object.keys(r.seats).length;
  const team = PLAYERS.find((p) => p.id === r.you)!.color;
  return (
    <div className="hx-menu is-book">
      <div className="hx-setup is-room hx-panel">
        <div className="hx-lands" role="group" aria-label={say('Land', 'Harita')}>
          {MAP_IDS.map((id) => (
            <button key={id} className={`hx-land${r.map === id ? ' on' : ''}`} disabled={!host} aria-pressed={r.map === id} onClick={pressed(() => room.set({ map: id }))}>
              <LandPicture id={id} />
              <b>{landName(id)}</b>
              <span>{landNote(id)}</span>
            </button>
          ))}
        </div>
        <div className="hx-setup-side">
          <div className="hx-code">
            <span>{say('Room code', 'Oda kodu')}</span>
            <b>{r.code}</b>
            <button className="hx-plain" onClick={pressed(() => void share(r.code).then(setCopied))}>
              {copied ? say('Copied', 'Kopyalandı') : say('Share', 'Paylaş')}
            </button>
          </div>
          <div className="hx-seats" role="group" aria-label={say('Kingdoms', 'Krallıklar')}>
            {PLAYERS.map(({ id, color }) => {
              const seat = r.seats[id];
              const own = id === r.you;
              const who = r.who?.[id];
              const flag = read(who?.flag);
              return (
                <button key={id} className={own ? 'on' : seat ? 'is-taken' : ''} disabled={!!seat} aria-pressed={own} aria-label={kingdomName(color)} style={{ '--k': TEAM_LIGHT[color] } as CSSProperties} onClick={pressed(() => room.sit(id))}>
                  {flag ? <img className="is-flag" src={bannerUrl(flag, TEAM_LIGHT[color], 'flag', 128)} alt="" draggable={false} /> : <img src={KINGDOM_ART[color].shield} alt="" draggable={false} />}
                  <small className={seat === 'away' ? 'is-away' : ''}>
                    {seat === 'away' ? say('Away', 'Koptu') : who?.name ? who.name : own ? say('You', 'Sen') : seat ? say('Friend', 'Arkadaş') : r.level ? say('Computer', 'Bilgisayar') : say('Empty', 'Boş')}
                  </small>
                </button>
              );
            })}
          </div>
          <p className="hx-gift">
            <b>{kingdomName(team)}</b> {giftOf(team).title}
          </p>
          <Choice fixed={!host} label={say('Computer', 'Bilgisayar')} value={r.level ?? 'none'} options={[['none', say('Off', 'Yok')], ...(['easy', 'normal', 'hard'] as Level[]).map((l): [string, string] => [l, levelName(l)])]} onPick={(l) => room.set({ level: l === 'none' ? null : (l as Level) })} />
          <Choice fixed={!host} label={say('Barbarians', 'Barbarlar')} value={r.raid} options={[[false, say('Off', 'Yok')], [true, say('On', 'Var')]]} onPick={(raid) => room.set({ raid })} />
          <p className={`hx-state${link === 'lost' || trouble ? ' is-bad' : ''}`} role="status">
            {link === 'lost'
              ? say('Connection lost, trying again…', 'Bağlantı koptu, yeniden bağlanılıyor…')
              : trouble
                ? troubleText(trouble)
                : n < 2
                  ? say('Waiting for a friend. Send the code.', 'Arkadaşın bekleniyor. Kodu gönder.')
                  : host
                    ? say('Everybody here? Then begin.', 'Herkes geldiyse başlat.')
                    : say('The host begins the match.', 'Savaşı odayı kuran başlatır.')}
          </p>
          <div className="hx-book-buttons">
            <button className="hx-plain" onClick={pressed(room.leave)}>
              {say('Leave', 'Ayrıl')}
            </button>
            <button className={`hx-gold${host && n > 1 ? '' : ' is-idle'}`} disabled={!host || n < 2 || link !== 'open'} onClick={pressed(room.begin)}>
              <span>{say('Begin', 'Başlat')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
