import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { PLAYERS } from '../core/HexGrid';
import { COARSE_POINTER } from '../scene/view';
import { choose, say, useSettings } from '../settings';
import { LONGEST_NAME, cleanName } from '../state/people';
import { Icon, pressed } from './HexHud';
import { TEAM_LIGHT } from './materials';
import { CHOICES, COLOURS, SIGN_PATHS, anyBanner, bannerUrl, read, signRule, write, type Banner } from './banners';

type Tab = 'name' | 'cloth' | 'colour' | 'sign';
const up = (text: string) => text.toLocaleUpperCase(useSettings.getState().lang);
const KEYS = {
  tr: ['qwertyuıopğü', 'asdfghjklşi', 'zxcvbnmöç'],
  en: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
};

/** Letters to touch. The phone's own keyboard would leave nothing of the page to be seen on a screen that lies on its side. */
function Keys({ name, onName }: { name: string; onName: (name: string) => void }) {
  const lang = useSettings((s) => s.lang);
  const [digits, setDigits] = useState(false);
  const [held, setHeld] = useState<boolean | null>(null);
  // A word begins with a capital, unless somebody wants it otherwise.
  const big = held ?? (!name || name.endsWith(' '));
  const type = (k: string) => {
    onName(cleanName(name + k));
    setHeld(null);
  };
  const key = (k: string) => {
    const shown = big ? up(k) : k;
    return (
      <button key={k} onClick={pressed(() => type(shown))}>
        {shown}
      </button>
    );
  };
  const [a, b, c] = KEYS[lang];
  return (
    <div className="hx-letters">
      <div>{[...(digits ? '1234567890' : a)].map(key)}</div>
      <div>{[...b].map(key)}</div>
      <div>
        <button className={`is-wide${big ? ' on' : ''}`} aria-label={say('Capital', 'Büyük harf')} aria-pressed={big} onClick={pressed(() => setHeld(!big))}>
          <Icon>
            <path d="M12 3.5L20.5 12.5H16V20H8V12.5H3.5Z" fill={big ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          </Icon>
        </button>
        {[...c].map(key)}
        <button className="is-wide" aria-label={say('Delete', 'Sil')} onClick={pressed(() => onName([...name].slice(0, -1).join('')))}>
          <Icon>
            <path d="M8.5 5H21V19H8.5L2.5 12ZM11.5 9L17 15M17 9L11.5 15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </Icon>
        </button>
      </div>
      <div>
        <button className={`is-wide${digits ? ' on' : ''}`} aria-pressed={digits} onClick={pressed(() => setDigits(!digits))}>
          {digits ? 'abc' : '123'}
        </button>
        <button className="is-space" onClick={pressed(() => type(' '))}>
          {say('space', 'boşluk')}
        </button>
        {['.', '-'].map(key)}
      </div>
    </div>
  );
}

/** Who somebody is: the name, and a banner made out of a cloth, its colours and a sign. */
export function BannerPage({ first, onDone }: { first: boolean; onDone: () => void }) {
  const s = useSettings();
  const [name, setName] = useState(s.name);
  const [f, setF] = useState<Banner>(() => read(s.flag) ?? anyBanner());
  const [tab, setTab] = useState<Tab>(s.name ? 'cloth' : 'name');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (tab === 'name' && !COARSE_POINTER) field.current?.focus();
  }, [tab]);
  const team = PLAYERS.find((p) => p.id === s.seat)!.color;
  const change = (patch: Partial<Banner>) => setF({ ...f, ...patch });
  const keep = () => {
    choose({ name: cleanName(name).trim(), flag: write(f), named: true });
    onDone();
  };
  const leave = () => {
    if (first) choose({ named: true });
    onDone();
  };
  const tabs: [Tab, string][] = [
    ['name', say('Name', 'İsim')],
    ['cloth', say('Cloth', 'Desen')],
    ['colour', say('Colours', 'Renk')],
    ['sign', say('Sign', 'Simge')],
  ];
  const small = (b: Banner, label: string, on: boolean, patch: Partial<Banner>): ReactNode => (
    <button key={label} className={on ? 'on' : ''} aria-label={label} aria-pressed={on} onClick={pressed(() => change(patch))}>
      <img src={bannerUrl(b, null, 'flag', 96)} alt="" draggable={false} />
    </button>
  );
  const row = (label: string, part: 'a' | 'b' | 'ink') => (
    <div className="hx-dyes" role="group" aria-label={label}>
      <span>{label}</span>
      <div>
        {COLOURS.map((c, i) => (
          <button key={c} className={f[part] === i ? 'on' : ''} aria-label={`${label} ${i + 1}`} aria-pressed={f[part] === i} style={{ '--c': c } as CSSProperties} onClick={pressed(() => change({ [part]: i }))} />
        ))}
      </div>
    </div>
  );
  return (
    <div className="hx-menu is-book">
      <div className="hx-sancak hx-panel">
        <div className="hx-sancak-flag">
          <div className="hx-hung">
            <img src={bannerUrl(f, TEAM_LIGHT[team], 'flag', 320)} alt={say('Your banner', 'Sancağın')} draggable={false} />
          </div>
          <b className={name ? '' : 'is-none'}>{name || say('Your name', 'İsmin')}</b>
          <button className="hx-plain" onClick={pressed(() => setF(anyBanner()))}>
            <Icon>
              <path d="M4.5 4.5H19.5V19.5H4.5Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
              <path d="M8.6 7.1a1.5 1.5 0 1 0 .01 0ZM15.4 7.1a1.5 1.5 0 1 0 .01 0ZM12 10.5a1.5 1.5 0 1 0 .01 0ZM8.6 13.9a1.5 1.5 0 1 0 .01 0ZM15.4 13.9a1.5 1.5 0 1 0 .01 0Z" fill="currentColor" />
            </Icon>
            {say('Random', 'Rastgele')}
          </button>
        </div>
        <div className="hx-sancak-side">
          <div className="hx-tabs" role="tablist">
            {tabs.map(([t, label]) => (
              <button key={t} role="tab" aria-selected={t === tab} className={t === tab ? 'on' : ''} onClick={pressed(() => setTab(t))}>
                {label}
              </button>
            ))}
          </div>
          <div className="hx-sancak-body">
            {tab === 'name' && (
              <div className="hx-naming">
                <input
                  ref={field}
                  value={name}
                  maxLength={LONGEST_NAME}
                  readOnly={COARSE_POINTER}
                  inputMode={COARSE_POINTER ? 'none' : undefined}
                  spellCheck={false}
                  autoComplete="off"
                  aria-label={say('Your name', 'İsmin')}
                  placeholder={say('Write your name', 'İsmini yaz')}
                  onChange={(e) => setName(cleanName(e.target.value))}
                  onKeyDown={(e) => e.key === 'Enter' && setTab('cloth')}
                />
                {COARSE_POINTER ? (
                  <Keys name={name} onName={setName} />
                ) : (
                  <p>{say('Your castle flies this banner, and friends see your name and banner when you play over the internet.', 'Bu sancak kalende dalgalanır. İnternetten oynarken arkadaşların seni ismin ve sancağınla görür.')}</p>
                )}
              </div>
            )}
            {tab === 'cloth' && (
              <div className="hx-cloths">
                <div role="group" aria-label={say('Pattern', 'Desen')}>
                  {Array.from({ length: CHOICES.cloth }, (_, i) => small({ ...f, cloth: i, cut: 0 }, `${say('Pattern', 'Desen')} ${i + 1}`, f.cloth === i, { cloth: i }))}
                </div>
                <div role="group" aria-label={say('Lower edge', 'Alt kenar')}>
                  {Array.from({ length: CHOICES.cut }, (_, i) => small({ ...f, cut: i }, `${say('Lower edge', 'Alt kenar')} ${i + 1}`, f.cut === i, { cut: i }))}
                </div>
              </div>
            )}
            {tab === 'colour' && (
              <div className="hx-dye">
                {row(say('Ground', 'Zemin'), 'a')}
                {row(say('Pattern', 'Desen'), 'b')}
                {row(say('Sign', 'Simge'), 'ink')}
                <p>{say('The edge takes the colour of the kingdom you play.', 'Kenarı, oynadığın krallığın rengini alır.')}</p>
              </div>
            )}
            {tab === 'sign' && (
              <div className="hx-signs">
                {SIGN_PATHS.map((d, i) => (
                  <button key={d} className={f.sign === i ? 'on' : ''} aria-label={`${say('Sign', 'Simge')} ${i + 1}`} aria-pressed={f.sign === i} onClick={pressed(() => change({ sign: i }))}>
                    <Icon>
                      <path d={d} fill="currentColor" fillRule={signRule(d)} />
                    </Icon>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="hx-book-buttons">
            <button className="hx-plain" onClick={pressed(leave)}>
              {first ? say('Later', 'Sonra') : say('Back', 'Geri')}
            </button>
            <button className="hx-gold" onClick={pressed(keep)}>
              <span>{say('Save', 'Kaydet')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
