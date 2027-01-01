import { Suspense, useCallback, useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { tellShell } from '../audio/buzz';
import { connectSound } from '../audio/wire';
import { SKIRMISH } from '../config';
import { QUESTS } from '../core/Campaign';
import { MAP, type MapId } from '../core/maps';
import { room, useRoom } from '../net/room';
import { COARSE_POINTER } from '../scene/view';
import { useSay, useSettings } from '../settings';
import { clock } from '../state/clock';
import { savedMatch, useGame, type MatchSetup } from '../state/game';
// The page's base styles and the loading screen.
import '../ui/hud.css';
import { HexHud } from './HexHud';
import { HEX_FOV } from './HexCamera';
import { HexScene } from './HexScene';
import { Menu } from './Menu';
import { Quality } from './Quality';
import { arrival, landName, note, setupOf, travel } from './journey';
import { FIRST_SHARPNESS, fixedSharpness } from './sharpness';

/** The game: the hex map, its HUD, and the menu over both. */
export default function HexApp() {
  const say = useSay();
  const lang = useSettings((s) => s.lang);
  const [ready, setReady] = useState(false);
  const [sharpness, setSharpness] = useState(FIRST_SHARPNESS);
  const fixed = fixedSharpness(useSettings((s) => s.picture));
  // `?skirmish` goes straight to the fight it is there to try.
  // So does a page that was opened to begin a match in this land.
  const [menu, setMenu] = useState(!SKIRMISH && !arrival);
  const [begun, setBegun] = useState(SKIRMISH || !!arrival);
  const [leaving, setLeaving] = useState<MapId | null>(null);
  const over = useGame((s) => s.phase === 'over');
  // The number of the match over the internet that is on this screen; none while in its room, or on the way back into it.
  const match = useRoom((s) => s.match);
  const stranded = useRoom((s) => s.link === 'off' || !!s.trouble);
  const [returning, setReturning] = useState(!!arrival?.online);

  useEffect(() => connectSound(), []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const handleReady = useCallback(() => {
    setReady(true);
    tellShell({ ready: true });
    if (SKIRMISH) useGame.getState().start();
    else if (arrival?.setup) useGame.getState().restart(arrival.setup);
    else if (arrival?.online) room.resume();
    else if (arrival && !useGame.getState().load()) setMenu(true);
  }, []);

  // A match over the internet begins, and ends, for everybody at once.
  useEffect(() => {
    if (!match) return;
    setReturning(false);
    setBegun(true);
    setMenu(false);
    return () => {
      setBegun(false);
      setMenu(true);
    };
  }, [match]);
  useEffect(() => {
    if (!ready || !returning || !stranded) return;
    setReturning(false);
    setBegun(false);
    setMenu(true);
  }, [ready, returning, stranded]);
  // The screen stays on while others play.
  useEffect(() => {
    if (!match) return;
    tellShell({ awake: true });
    let lock: { release: () => Promise<void> } | undefined;
    const hold = () => void (document.hidden ? undefined : (navigator as { wakeLock?: { request: (kind: 'screen') => Promise<typeof lock> } }).wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {}));
    hold();
    document.addEventListener('visibilitychange', hold);
    return () => {
      document.removeEventListener('visibilitychange', hold);
      void lock?.release().catch(() => {});
      tellShell({ awake: false });
    };
  }, [match]);

  // The match stands still behind the menu, unless others play in it, and while the game is out of sight.
  useEffect(() => {
    const sync = () => ((menu && !match) || document.hidden ? clock.pause() : clock.resume());
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [menu, match]);

  // Android's back button: from the match to the menu; the menu knows its own way from there.
  useEffect(() => {
    if (menu && ready) return;
    const back = () => (ready ? setMenu(true) : tellShell({ leave: true }));
    window.addEventListener('dd-back', back);
    return () => window.removeEventListener('dd-back', back);
  }, [menu, ready]);

  /** Begins a match here, or opens the page again in the land it is for. */
  const play = (map: MapId, setup: MatchSetup) => {
    if (travel({ map, setup })) {
      setLeaving(map);
      return;
    }
    useGame.getState().restart(setup);
    setBegun(true);
    setMenu(false);
  };
  const goOn = () => {
    if (!match && (!begun || over)) {
      const kept = savedMatch();
      if (kept && travel({ map: kept.map })) {
        setLeaving(kept.map);
        return;
      }
      useGame.getState().load();
    }
    setBegun(true);
    setMenu(false);
  };
  const next = () => {
    const quest = QUESTS[Number(useGame.getState().gs.quest)];
    if (quest) play(quest.map, setupOf(quest));
  };

  return (
    <div className="app hex-app">
      <Canvas
        shadows="percentage"
        dpr={fixed ?? sharpness}
        gl={{ antialias: COARSE_POINTER, powerPreference: 'high-performance' }}
        // A phone may take the picture memory back while the game is away; it opens again from the saved match.
        onCreated={({ gl }) => gl.domElement.addEventListener('webglcontextlost', () => (useRoom.getState().match && note({ map: MAP.id, online: true }), setTimeout(() => (document.hidden ? document.addEventListener('visibilitychange', () => location.reload(), { once: true }) : location.reload()), 400)))}
        camera={{ fov: HEX_FOV, near: 5, far: 200, position: [0, 30, 30] }}
      >
        {/* Nothing is drawn, and the loading screen stays up, until every model has arrived. */}
        <Suspense fallback={null}>
          <HexScene onReady={handleReady} />
        </Suspense>
        {ready && !fixed && <Quality sharpness={sharpness} onChange={setSharpness} />}
      </Canvas>

      {ready && (
        <div className={`hx${menu ? ' is-menu' : ''}`}>
          {begun && <HexHud onMenu={() => setMenu(true)} onNext={next} />}
          {menu && <Menu running={begun && !over && !match} onContinue={goOn} onNew={play} />}
        </div>
      )}

      {/* Shown by the stylesheet while a phone is held upright. */}
      <div className="hx-sideways" role="status">
        <svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2">
          <rect x="14" y="5" width="20" height="38" rx="4" />
          <path d="M21 9h6M22.5 39h3" strokeLinecap="round" />
        </svg>
        <b>{say('Turn your phone sideways', 'Telefonunu yan çevir')}</b>
        <span>{say('Dice Dominion is played in landscape.', 'Dice Dominion yan ekranda oynanır.')}</span>
      </div>

      <div className={`loading${ready && !leaving && !returning ? ' is-done' : ''}`} aria-hidden={ready && !leaving && !returning}>
        <div className="loading-mark" lang="en">
          <span>Dice</span>
          <span>Dominion</span>
        </div>
        <div className="loading-rule" />
        <div className="loading-note">{leaving || arrival ? landName(leaving ?? MAP.id) : say('Preparing the realms…', 'Diyarlar hazırlanıyor…')}</div>
      </div>
    </div>
  );
}
