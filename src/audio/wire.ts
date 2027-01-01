import { HEX } from '../config';
import { fx } from '../state/game';
import { buzz } from './buzz';
import { sound } from './sound';

/**
 * Connects the game's effect events to sounds, and arms the first
 * interaction to switch audio on. Returns a function that undoes both.
 */
export function connectSound(): () => void {
  const unlock = () => sound.unlock();
  const gestures = ['pointerdown', 'keydown', 'touchend'] as const;
  gestures.forEach((type) => window.addEventListener(type, unlock));

  /** Whether the fight under way is one of the player's own. */
  let loud = false;
  const off = fx.on((e) => {
    if (e.type === 'attack') {
      loud = !e.brief;
      sound.stir(loud ? 1 : 0.35);
    }
    switch (e.type) {
      case 'cue':
        sound.play(e.name);
        break;
      case 'diceLand':
        // The pair of small combat dice knock more lightly than the big one.
        sound.play('diceTap', { strength: e.strength * (e.main ? 1 : 0.5) });
        break;
      case 'land':
        sound.play('place', { strength: 0.8 });
        break;
      case 'attack':
        if (!HEX) sound.play('swing');
        else {
          if (e.arm === 'siege') sound.play('sling', { strength: e.brief ? 0.5 : 1 });
          else if (e.arm !== 'archer') sound.play('charge', { strength: e.brief ? 0.45 : 1 });
          if (e.castle || e.arm === 'archer') sound.play('volley', { strength: e.brief ? 0.5 : 1 });
        }
        break;
      case 'clash':
        if (!HEX) sound.play('clash');
        else if (e.arm === 'siege') sound.play('blast', { strength: e.brief ? 0.4 : 0.8 });
        else if (e.arm === 'archer') sound.play('arrows', { strength: e.brief ? 0.5 : 1 });
        else if (!e.castle) sound.play(e.brief ? 'clash' : 'lances', { strength: e.brief ? 0.6 : 1 });
        else sound.play('block');
        if (HEX && !e.brief) buzz('heavy');
        break;
      case 'hazard':
        sound.play(e.kind === 'ice' ? 'icebreak' : e.kind === 'dragon' ? 'roar' : 'sling');
        setTimeout(() => sound.play('blast', { strength: e.kind === 'ice' ? 0.5 : 0.9 }), e.impact * 1000);
        buzz('heavy');
        break;
      case 'dieBreak':
        sound.play('shatter');
        break;
      case 'verdict':
        if (loud) sound.play('cheer', { strength: 0.8 });
        break;
      case 'block':
        sound.play('block');
        break;
      case 'capture':
        sound.play('capture');
        break;
      case 'unitDeath':
        sound.play('fall', { strength: 0.75 });
        break;
      case 'castleHit':
        sound.play(HEX ? 'blast' : 'castleHit', { strength: loud ? 1 : 0.6 });
        if (loud) buzz('heavy');
        break;
      case 'castleFall':
        if (HEX) sound.play('blast');
        sound.play('castleFall');
        sound.stir(1);
        buzz('long');
        break;
    }
  });

  return () => {
    gestures.forEach((type) => window.removeEventListener(type, unlock));
    off();
  };
}
