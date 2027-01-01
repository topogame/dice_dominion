import { describe, expect, it } from 'vitest';
import { cleanName } from '../state/people';
import { CHOICES, COLOURS, SHEET, anyBanner, read, sheetPlace, write } from './banners';

describe('a banner', () => {
  it('goes into six numbers and comes out of them the same', () => {
    for (let i = 0; i < 300; i++) {
      const f = anyBanner();
      expect(write(f)).toMatch(/^\d{1,2}(\.\d{1,2}){5}$/);
      expect(read(write(f))).toEqual(f);
    }
  });
  it('is not made out of anything else', () => {
    for (const text of ['', '1.2.3', '1.2.3.4.5.6.7', '-1.0.0.0.0.0', '0.0.0.0.0.a', `${CHOICES.cloth}.0.0.0.0.0`, `0.${COLOURS.length}.0.0.0.0`, `0.0.0.${CHOICES.sign}.0.0`, `0.0.0.0.0.${CHOICES.cut}`, null, undefined, 5, {}]) expect(read(text)).toBeNull();
  });
  it('made by chance has a sign one can see', () => {
    for (let i = 0; i < 300; i++) {
      const f = anyBanner();
      expect(f.ink).not.toBe(f.a);
      expect(f.ink).not.toBe(f.b);
      expect(f.a).not.toBe(f.b);
    }
  });
});

it('every kind of squad of every kingdom has a small banner of its own', () => {
  const places = ['blue', 'yellow', 'green', 'red'].flatMap((team) => (['rider', 'archer', 'guard', 'siege'] as const).map((k) => sheetPlace(team, k)));
  places.push(sheetPlace('purple', 'raider'));
  expect([...places].sort((a, b) => a - b)).toEqual(Array.from({ length: SHEET }, (_, i) => i));
});

it('a name is letters, digits and a few marks, and not too long', () => {
  expect(cleanName('  Belgütey  Han ')).toBe('Belgütey Han ');
  expect(cleanName('<b>Işık</b> & Çağrı 😀')).toBe('bIşıkb Çağrı ');
  expect(cleanName('ABCDEFGHIJKLMNOPQRS')).toBe('ABCDEFGHIJKLMN');
});
