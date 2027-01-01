/**
 * Banners: the one a player makes for themselves, and the small ones that tell
 * the kinds of squad apart. Everything is drawn here, on a canvas, so the same
 * banner hangs from a castle, stands in the menu and goes over the internet as
 * six small numbers.
 */
import type { UnitKind } from '../types/GameTypes';

export interface Banner {
  /** The pattern of the cloth, its two colours, the sign on it, the sign's colour, and how the cloth ends. */
  cloth: number;
  a: number;
  b: number;
  sign: number;
  ink: number;
  cut: number;
}

/** In a box 100 wide and 150 high. */
const CUTS = ['M3 3H97V147H3Z', 'M3 3H97V112L50 147L3 112Z', 'M3 3H97V147L50 116L3 147Z', 'M3 3H97V98C97 128 74 147 50 147C26 147 3 128 3 98Z'];
/** What the second colour covers. The sign sits at (50, 60). */
const CLOTHS = [
  '',
  'M50 0H100V150H50Z',
  'M0 60H100V150H0Z',
  'M50 0H100V60H50Z M0 60H50V150H0Z',
  'M100 -10V150H0V130Z',
  'M30 0H70V150H30Z',
  'M0 36H100V84H0Z',
  'M40 0H60V50H100V70H60V150H40V70H0V50H40Z',
  'M-4 -2H15L50 45L85 -2H104L61 60L104 122V146L50 75L-4 146V122L39 60Z',
  'M0 92L50 40L100 92V126L50 74L0 126Z',
  'M14 0H29V150H14Z M43 0H57V150H43Z M71 0H86V150H71Z',
  'M0 0H100V26H0Z',
];
export const COLOURS = ['#b3202a', '#d9641e', '#d9a52b', '#1f7a3e', '#14808a', '#1f4fa8', '#6a2fa0', '#6b3f22', '#16181d', '#efe6d2'];

const turned = (points: [number, number][], degrees: number) => {
  const c = Math.cos((degrees * Math.PI) / 180);
  const s = Math.sin((degrees * Math.PI) / 180);
  return `M${points.map(([x, y]) => `${(12 + (x - 12) * c - (y - 12) * s).toFixed(2)} ${(12 + (x - 12) * s + (y - 12) * c).toFixed(2)}`).join('L')}Z`;
};
const round = (x: number, y: number, r: number) => `M${(x - r).toFixed(2)} ${y.toFixed(2)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const SWORD: [number, number][] = [[12, -2], [13.7, 0.6], [13.7, 14], [16.8, 14], [16.8, 16], [13.1, 16], [13.1, 21], [13.9, 22.4], [12, 24], [10.1, 22.4], [10.9, 21], [10.9, 16], [7.2, 16], [7.2, 14], [10.3, 14], [10.3, 0.6]];
/** A straight bar from one point to another. */
const line = (x0: number, y0: number, x1: number, y1: number, w: number) => {
  const k = w / 2 / Math.hypot(x1 - x0, y1 - y0);
  const [dx, dy] = [(y1 - y0) * k, (x0 - x1) * k];
  return `M${[[x0 + dx, y0 + dy], [x1 + dx, y1 + dy], [x1 - dx, y1 - dy], [x0 - dx, y0 - dy]].map((q) => q.map((v) => v.toFixed(2)).join(' ')).join('L')}Z`;
};
const ring = (n: number) => Array.from({ length: n }, (_, i) => (i * 360) / n);
/** In a box of 24. */
const SIGNS = [
  // Crown, star, crescent, sun.
  'M3 18 1.8 7.2 7.4 11.6 12 3.6 16.6 11.6 22.2 7.2 21 18ZM3.2 19.6H20.8V21.8H3.2Z',
  'M12 1.2L15 8.6L22.9 9.2L16.9 14.3L18.8 22L12 17.8L5.2 22L7.1 14.3L1.1 9.2L9 8.6Z',
  'M15.8 2.2A10.2 10.2 0 1 0 21.8 15.8A8.2 8.2 0 1 1 15.8 2.2Z',
  `${round(12, 12, 5)}${ring(8).map((d) => turned([[12, -0.4], [14.3, 5.6], [9.7, 5.6]], d)).join('')}`,
  // Tree, tower, swords, anchor.
  'M12 1L17.6 8.4H15L19.6 14H16.2L21.4 19.2H13.7V23H10.3V19.2H2.6L7.8 14H4.4L9 8.4H6.4Z',
  'M4.6 1.8H8V4.6H10.4V1.8H13.6V4.6H16V1.8H19.4V8.6L17.2 10.8V19H19.4V22.4H4.6V19H6.8V10.8L4.6 8.6ZM10.3 22.4V16.6A1.7 1.7 0 0 1 13.7 16.6V22.4Z',
  turned(SWORD, 45) + turned(SWORD, -45),
  'M12 1.2A2.9 2.9 0 0 1 13.6 6.5V8H17V10.6H13.6V19.2C16.2 18.6 18 17 18.6 14.6L16.5 15.2L20.3 10.2L23 16.2L21.3 15.4C20.2 20 16.8 23 12 23C7.2 23 3.8 20 2.7 15.4L1 16.2L3.7 10.2L7.5 15.2L5.4 14.6C6 17 7.8 18.6 10.4 19.2V10.6H7V8H10.4V6.5A2.9 2.9 0 0 1 12 1.2ZM12 2.9A1.1 1.1 0 1 0 12.01 2.9Z',
  // Flame, horse, wolf, eagle.
  'M12.6 1C13.6 5.8 19.6 8.3 19.6 14.9A7.6 7.6 0 0 1 4.4 14.9C4.4 11.4 6.6 9.6 7.4 6.8C9 7.9 9.6 9.2 9.7 10.8C12 8.5 13.2 4.8 12.6 1ZM12.2 13C11.8 15 9.4 15.9 9.4 18.2A2.7 2.7 0 0 0 14.8 18.2C14.8 16 12.9 15 12.2 13Z',
  'M4 22L6.2 14.8C4.4 12.5 5 8.6 8 6.4L8.4 2.6L10.9 5.2C15 5 18.2 7.8 19.8 12.4L20.8 15.4L18 17.4L15.2 14.5L12.9 14.3C13 16.8 14.8 18.6 15 22ZM11.2 8.2A1.1 1.1 0 1 0 11.3 8.2Z',
  'M2.4 0.8L8 5.6H16L21.6 0.8L21.2 11L17 16.8L14.4 22.8H9.6L7 16.8L2.8 11ZM6.4 9.8L10.4 12.8L7.4 13.6ZM17.6 9.8L13.6 12.8L16.6 13.6ZM10.3 18.4H13.7L12 20.6Z',
  'M12 1L14.4 3L13.6 5L14.4 7.2C16.8 7 18.4 5.6 19 3L23.2 2.4L21.8 6.6L23 9.6L20.6 11.4L20.4 14.4L16.8 14.8L14.8 15.6L15.4 18.8L17.8 22L13.6 21L12 23.4L10.4 21L6.2 22L8.6 18.8L9.2 15.6L7.2 14.8L3.6 14.4L3.4 11.4L1 9.6L2.2 6.6L0.8 2.4L5 3C5.6 5.6 7.2 7 9.6 7.2L10.4 5L9.6 3Z',
  // Axe, flower, mountains, key.
  'M10.8 0.8H13.2V4.2C15.9 4.2 18.4 3.3 20.6 1.4C22.9 5.4 22.9 10.8 20.6 14.8C18.4 12.9 15.9 12 13.2 12V23.2H10.8V12C8.1 12 5.6 12.9 3.4 14.8C1.1 10.8 1.1 5.4 3.4 1.4C5.6 3.3 8.1 4.2 10.8 4.2Z',
  `${ring(6).map((d) => round(12 + 7.1 * Math.sin((d * Math.PI) / 180), 12 - 7.1 * Math.cos((d * Math.PI) / 180), 3.5)).join('')}${round(12, 12, 2.7)}`,
  'M0.8 21L8.6 4.4L12.4 11.8L15.2 7.6L23.2 21ZM8.6 8.2L6.4 12.8L8.4 12L10 13.8L11.2 13Z',
  'M8 1.4A6 6 0 0 1 13.4 9.9L22.6 19.1V23H18.4V20.4H15.9V17.9H13.4L10.1 13A6 6 0 1 1 8 1.4ZM7.4 5A2 2 0 1 0 7.41 5Z',
];

/** Signs laid together out of parts that overlap; in all others a shape within a shape is a hole. */
const SOLID = new Set([SIGNS[6]]);
export const signRule = (path: string): CanvasFillRule => (SOLID.has(path) ? 'nonzero' : 'evenodd');

const COUNTS = [CLOTHS.length, COLOURS.length, COLOURS.length, SIGNS.length, COLOURS.length, CUTS.length];
export const SIGN_PATHS: readonly string[] = SIGNS;
export const CHOICES = { cloth: CLOTHS.length, colour: COLOURS.length, sign: SIGNS.length, cut: CUTS.length };

export const write = (f: Banner) => [f.cloth, f.a, f.b, f.sign, f.ink, f.cut].join('.');
/** A banner out of its six numbers; null for anything else, wherever it came from. */
export function read(text: unknown): Banner | null {
  if (typeof text !== 'string' || !/^\d{1,2}(\.\d{1,2}){5}$/.test(text)) return null;
  const n = text.split('.').map(Number);
  if (n.some((v, i) => v >= COUNTS[i])) return null;
  const [cloth, a, b, sign, ink, cut] = n;
  return { cloth, a, b, sign, ink, cut };
}

/** How bright a colour looks, 0…1. */
const bright = (i: number) => {
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(COLOURS[i].slice(k, k + 2), 16) / 255);
  return 0.3 * r + 0.59 * g + 0.11 * b;
};
/** A banner by chance, whose sign can be seen on its cloth. */
export function anyBanner(random = Math.random): Banner {
  const n = (k: number) => Math.floor(random() * k);
  for (;;) {
    const f = { cloth: n(CLOTHS.length), a: n(COLOURS.length), b: n(COLOURS.length), sign: n(SIGNS.length), ink: n(COLOURS.length), cut: n(CUTS.length) };
    if (f.a !== f.b && Math.abs(bright(f.a) - bright(f.b)) > 0.1 && [f.a, f.b].every((c) => Math.abs(bright(f.ink) - bright(c)) > 0.3)) return f;
  }
}

// ── Drawing ────────────────────────────────────────────────────────────
const GOLD = '#d8ad5c';

/** Paints the cloth into the box 100 x 150 of a canvas already scaled to it. `trim` is the kingdom's colour round its edge. */
function paintCloth(ctx: CanvasRenderingContext2D, f: Banner, trim: string | null, whole: boolean) {
  const edge = new Path2D(whole ? 'M-2 -2H102V152H-2Z' : CUTS[f.cut]);
  ctx.save();
  ctx.clip(edge);
  ctx.fillStyle = COLOURS[f.a];
  ctx.fillRect(0, 0, 100, 150);
  ctx.fillStyle = COLOURS[f.b];
  if (CLOTHS[f.cloth]) ctx.fill(new Path2D(CLOTHS[f.cloth]));
  // Folds of the cloth, faint.
  const fold = ctx.createLinearGradient(0, 0, 100, 0);
  for (const [at, light] of [[0, -0.16], [0.18, 0.1], [0.42, -0.08], [0.66, 0.09], [1, -0.18]]) fold.addColorStop(at, light > 0 ? `rgba(255,255,255,${light})` : `rgba(0,0,0,${-light})`);
  ctx.fillStyle = fold;
  ctx.fillRect(0, 0, 100, 150);
  ctx.restore();
  // The sign, with an edge of its own so that it stands out from any cloth.
  ctx.save();
  ctx.translate(50, 60);
  ctx.scale(2.75, 2.75);
  ctx.translate(-12, -12);
  const sign = new Path2D(SIGNS[f.sign]);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = bright(f.ink) > 0.3 ? 'rgba(8,10,15,0.72)' : 'rgba(255,246,224,0.72)';
  ctx.lineWidth = 1.7;
  ctx.stroke(sign);
  ctx.fillStyle = COLOURS[f.ink];
  ctx.fill(sign, signRule(SIGNS[f.sign]));
  ctx.restore();
  if (whole) return;
  ctx.lineJoin = 'miter';
  if (trim) {
    ctx.save();
    ctx.clip(edge);
    ctx.strokeStyle = trim;
    ctx.lineWidth = 15;
    ctx.stroke(edge);
    ctx.restore();
  }
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 4;
  ctx.stroke(edge);
}

/** The whole banner, or only the round middle of it that stands where a face would. */
export function bannerCanvas(f: Banner, trim: string | null, form: 'flag' | 'round', size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = form === 'flag' ? size * 1.5 : size;
  const ctx = c.getContext('2d')!;
  if (form === 'flag') ctx.scale(size / 100, size / 100);
  else {
    ctx.scale(size / 84, size / 84);
    ctx.translate(-8, -18);
  }
  paintCloth(ctx, f, trim, form === 'round');
  return c;
}

const pictures = new Map<string, string>();
/** The same as a picture for the page. */
export function bannerUrl(f: Banner, trim: string | null, form: 'flag' | 'round' = 'flag', size = 160): string {
  const key = `${write(f)} ${trim} ${form} ${size}`;
  let url = pictures.get(key);
  if (!url) {
    if (pictures.size > 400) pictures.clear();
    url = bannerCanvas(f, trim, form, size).toDataURL();
    pictures.set(key, url);
  }
  return url;
}

// ── The kinds of squad ─────────────────────────────────────────────────
/** One sign per kind, the same in the bar, on the map and in the book. In a box of 24. */
export const KIND_SIGN: Record<UnitKind | 'raider', string> = {
  rider: SIGNS[9],
  // A bow, its string, and an arrow through both.
  archer: `M3 1.6C15 1.8 22.2 9 22.4 21L19 21C18.6 11.2 12.8 5.4 3 5Z${line(3.6, 3.6, 20.4, 20.4, 1.3)}${line(4, 20, 18.4, 5.6, 2.2)}M23.2 0.8L21.6 8.4L15.6 2.4ZM0.8 23.2L1.6 17.4L4.6 16.6L7.4 19.4L6.6 22.4Z`,
  guard: 'M12 1L21.4 3.8V11.4C21.4 17.2 17.6 21.2 12 23.4C6.4 21.2 2.6 17.2 2.6 11.4V3.8ZM12 4.2V20C15.9 18.2 18.5 15.2 18.5 11.2V6.1Z',
  // A catapult: two wheels, the frame, and the arm with its stone.
  siege: `${round(6.2, 19.6, 3.9)}${round(17.8, 19.6, 3.9)}M2 13.6H22V17.2H2ZM11.4 14.5L16.2 6.4L19 8L15.4 14.5Z${line(19.4, 12.6, 6, 5, 2.9)}${round(4.6, 4.3, 4)}`,
  raider: SIGNS[12],
};
SOLID.add(KIND_SIGN.archer).add(KIND_SIGN.siege);
const ORDER: (UnitKind | 'raider')[] = ['rider', 'archer', 'guard', 'siege'];
const TEAMS = ['blue', 'yellow', 'green', 'red'];
export const SHEET = TEAMS.length * ORDER.length + 1;
/** Where on the sheet the small banner of a kind and kingdom is. */
export const sheetPlace = (team: string, look: UnitKind | 'raider') => (look === 'raider' ? SHEET - 1 : TEAMS.indexOf(team) * ORDER.length + ORDER.indexOf(look));
/** Strong, dark cloth for a white sign. */
const FIELD: Record<string, string> = { blue: '#1d55cf', yellow: '#b87400', green: '#14702f', red: '#b5160f', purple: '#5c1f9c' };

/** One small banner of a squad, in a box of 100 by 112. */
function paintKind(ctx: CanvasRenderingContext2D, team: string, look: UnitKind | 'raider') {
  const edge = new Path2D('M7 6H93V82L50 106L7 82Z');
  ctx.fillStyle = FIELD[team];
  ctx.fill(edge);
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = '#0a0c11';
  ctx.lineWidth = 11;
  ctx.stroke(edge);
  ctx.strokeStyle = '#f0cf86';
  ctx.lineWidth = 5.5;
  ctx.stroke(edge);
  ctx.save();
  ctx.translate(50, 47);
  ctx.scale(2.75, 2.75);
  ctx.translate(-12, -12);
  const sign = new Path2D(KIND_SIGN[look]);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(6,8,13,0.8)';
  ctx.lineWidth = 2.2;
  ctx.stroke(sign);
  ctx.fillStyle = '#fffaf0';
  ctx.fill(sign, signRule(KIND_SIGN[look]));
  ctx.restore();
}
export const KIND_BOX: [number, number] = [100, 112];
/** One of them alone. */
export function kindCanvas(team: string, look: UnitKind | 'raider', cell = 160): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = cell;
  c.height = Math.round((cell * KIND_BOX[1]) / KIND_BOX[0]);
  const ctx = c.getContext('2d')!;
  ctx.scale(cell / 100, cell / 100);
  paintKind(ctx, team, look);
  return c;
}
/** All of them side by side. */
export function kindSheet(cell = 128): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = cell * SHEET;
  c.height = Math.round((cell * KIND_BOX[1]) / KIND_BOX[0]);
  const ctx = c.getContext('2d')!;
  const put = (i: number, team: string, look: UnitKind | 'raider') => {
    ctx.save();
    ctx.translate(i * cell, 0);
    ctx.scale(cell / 100, cell / 100);
    paintKind(ctx, team, look);
    ctx.restore();
  };
  TEAMS.forEach((team) => ORDER.forEach((look) => put(sheetPlace(team, look), team, look)));
  put(SHEET - 1, 'purple', 'raider');
  return c;
}
