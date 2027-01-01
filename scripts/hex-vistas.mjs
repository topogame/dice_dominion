/**
 * Makes the far landscapes behind the other lands (snow, fire, steppe): a real
 * range of hills is grown from noise, lit by a low sun, seen through mist, and
 * drawn column by column from front to back. The first land has its own
 * picture (hex-backdrop.mjs).
 *
 *   node scripts/hex-vistas.mjs frost|ash|steppe [output]
 */
import sharp from 'sharp';

const [, , land = 'frost', output = `public/hex/far-${land}.webp`] = process.argv;
const W = 2048;
const H = 640;
const UP = 2; // drawn so much larger, then made smaller
/** Where the horizon lies in the picture. */
const HORIZON = 92;
const FOCAL = 1500;

// ── Noise ──────────────────────────────────────────────────────────────
const hash = (x, y) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const noise = (x, y) => {
  const i = Math.floor(x), j = Math.floor(y);
  const f = x - i, g = y - j;
  const u = f * f * f * (f * (f * 6 - 15) + 10), v = g * g * g * (g * (g * 6 - 15) + 10);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const fbm = (x, y, o) => {
  let s = 0, a = 0.5, n = 0;
  for (let k = 0; k < o; k++) { s += noise(x, y) * a; n += a; a *= 0.5; const t = x * 1.6 + y * 1.2; y = y * 1.6 - x * 1.2 + 5.3; x = t + 1.7; }
  return s / n;
};
/** Sharp crests, like mountains. */
const ridged = (x, y, o) => {
  let s = 0, a = 0.5, n = 0, w = 1;
  for (let k = 0; k < o; k++) { const r = (1 - Math.abs(noise(x, y) * 2 - 1)) ** 2; s += r * a * w; n += a; w = Math.min(1, r * 1.6); a *= 0.5; const t = x * 1.6 + y * 1.2; y = y * 1.6 - x * 1.2 + 5.3; x = t + 1.7; }
  return s / n;
};
const step = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const unit = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); };

// ── The lands ──────────────────────────────────────────────────────────
// Distances in kilometres or so; the camera stands at 0, 0 and looks along +z.
const CONE = { x: 0.1, z: 15.5, r: 6.4, h: 2.05 };
const LANDS = {
  frost: {
    eye: 1.7, sun: unit([0.8, 0.3, 0.36]), light: [0.95, 0.66, 0.52], shade: [0.07, 0.12, 0.23],
    height: (x, z) => {
      const far = step(3, 15, z);
      const open = Math.exp(-((x / (2.2 + z * 0.16)) ** 2));
      return 0.1 + ridged(x * 0.2 + 3.1, z * 0.2 + 7.7, 7) ** 1.35 * (0.9 + 3.0 * far) * (1 - 0.45 * open) + fbm(x * 0.9, z * 0.9, 5) * 0.12;
    },
    ground: (x, z, h, n, g) => {
      const snow = step(0.55, 0.76, n[1] + (g - 0.5) * 0.5 + (h - 1.2) * 0.06);
      const wood = step(0.95, 0.55, h + (g - 0.5) * 0.6) * step(0.45, 0.6, n[1]) * step(0.38, 0.6, fbm(x * 2.6, z * 2.6, 3));
      return mix(mix([0.1, 0.115, 0.15], [0.72, 0.78, 0.9], snow), [0.03, 0.055, 0.07], wood * 0.85);
    },
    haze: [0.085, 0.13, 0.23], glowHaze: [0.42, 0.25, 0.22], thick: 0.06, floor: 0.9,
    sky: (u, v) => {
      let c = mix([0.2, 0.22, 0.34], [0.018, 0.035, 0.1], step(0, 0.15, v));
      return mix(c, [0.72, 0.4, 0.3], Math.exp(-(((u - 0.62) / 0.3) ** 2)) * step(0.09, 0, v) * 0.75);
    },
  },
  ash: {
    eye: 1.9, sun: unit([0.75, 0.3, 0.55]), light: [1.5, 0.5, 0.2], shade: [0.1, 0.07, 0.09],
    height: (x, z) => {
      const d = Math.hypot(x - CONE.x, (z - CONE.z) * 0.9);
      const a = Math.atan2(z - CONE.z, x - CONE.x);
      const k = Math.max(0, 1 - d / CONE.r);
      // A cone hollowed towards its foot, its top blown off, its sides cut by gullies.
      let cone = CONE.h * (k ** 2.05) * 1.35;
      cone = Math.min(cone, CONE.h * 0.985 - Math.max(0, 0.62 - d) * 0.9 + noise(a * 3 + 20, 2) * 0.16);
      cone -= (ridged(a * 3.2 + 11, d * 0.28, 4) - 0.4) * 0.34 * step(0.3, 1.7, d) * step(CONE.r, 1.5, d);
      return Math.max(0, cone) + 0.2 + ridged(x * 0.3 + 9.1, z * 0.3 + 1.7, 6) * (0.6 + 1.0 * step(2, 11, z)) * (0.3 + 0.65 * step(2.5, 6.5, d)) * (0.5 + 0.5 * step(1.5, 5, Math.abs(x) - z * 0.1)) + fbm(x, z, 4) * 0.12;
    },
    ground: (x, z, h, n, g) => mix([0.05, 0.045, 0.048], [0.14, 0.125, 0.12], step(0.5, 0.9, n[1]) * g),
    haze: [0.055, 0.026, 0.026], glowHaze: [0.26, 0.07, 0.025], thick: 0.045, floor: 0.8,
    sky: (u, v) => {
      const smoke = fbm(u * 9 + 2.2 * fbm(u * 24, v * 46, 4), v * 40 + 1.6 * fbm(u * 19 + 7, v * 34, 4), 6);
      const c = mix([0.3, 0.085, 0.035], [0.025, 0.014, 0.022], step(-0.01, 0.2, v));
      const lit = mix(c, [0.8, 0.24, 0.06], Math.exp(-(((u - 0.505) / 0.17) ** 2)) * step(0.17, 0, v) * 0.75);
      return mix(lit, [0.02, 0.014, 0.018], step(0.36, 0.7, smoke) * 0.85);
    },
    /** Molten rock in the gullies below the crater. */
    fire: (x, z, h) => {
      const d = Math.hypot(x - CONE.x, (z - CONE.z) * 0.9);
      if (d > 4.4 || z > CONE.z + 0.2) return 0;
      const a = Math.atan2(z - CONE.z, x - CONE.x);
      let f = d < 0.55 ? 1 : 0;
      for (const [at, wide, end, w] of [[-1.72, 0.055, 4.3, 0.3], [-1.18, 0.04, 2.9, 0.26], [-2.2, 0.035, 2.3, 0.3]]) {
        const bend = (noise(d * 1.6, at * 9) - 0.5) * w;
        f = Math.max(f, step(wide * (1.2 + 0.4 / (d + 0.3)), wide * 0.3, Math.abs(a - at - bend)) * step(end, end * 0.5, d));
      }
      return f;
    },
  },
  steppe: {
    eye: 1.7, sun: unit([0.62, 0.2, 0.62]), light: [1.7, 0.92, 0.4], shade: [0.12, 0.1, 0.14],
    height: (x, z) => {
      const hills = fbm(x * 0.26 + 4, z * 0.26, 6) * 0.95 + ridged(x * 0.16 + 2, z * 0.3 + 5, 5) * 0.22;
      // Table mountains standing far out.
      const m = fbm(x * 0.17 + 30, z * 0.17 + 9, 3);
      const mesa = step(0.555, 0.6, m + (fbm(x * 1.3, z * 1.3, 4) - 0.5) * 0.05) * (0.75 + fbm(x * 0.4, z * 0.4, 3) * 0.35) * step(8, 13, z);
      return hills * (0.6 + 0.35 * step(3, 12, z)) + mesa * 0.95 + ridged(x * 0.2 + 1.4, z * 0.2 + 3.3, 7) * 1.5 * step(20, 29, z);
    },
    ground: (x, z, h, n, g) => mix(mix([0.5, 0.33, 0.12], [0.3, 0.24, 0.09], g), [0.34, 0.2, 0.13], step(0.86, 0.6, n[1])),
    haze: [0.2, 0.125, 0.105], glowHaze: [0.72, 0.36, 0.13], thick: 0.045, floor: 0.7,
    sky: (u, v) => {
      let c = mix([0.72, 0.34, 0.14], [0.07, 0.085, 0.16], step(0, 0.19, v));
      const cloud = step(0.48, 0.7, fbm(u * 11, v * 52, 6));
      c = mix(c, mix([0.8, 0.28, 0.13], [0.2, 0.11, 0.13], step(0.02, 0.16, v)), cloud * 0.75);
      const sun = Math.hypot((u - 0.615) * 2048, (v - 0.045) * 640);
      return mix(mix(c, [1.5, 1.05, 0.55], Math.exp(-sun / 130) * 0.9), [2.4, 2.0, 1.4], step(21, 17, sun));
    },
  },
};
const L = LANDS[land];

// ── The hills, as a picture of heights ─────────────────────────────────
const Z_NEAR = 1.1;
const Z_FAR = 34;
/** Rows lie closer together near the camera; columns follow the widening view. */
const ROWS = 3000;
const COLS = W * UP;
const zOf = (r) => Z_NEAR * (Z_FAR / Z_NEAR) ** (r / (ROWS - 1));
const half = COLS / 2;
const slope = (c) => (c - half) / (FOCAL * UP);
const hgt = new Float32Array(ROWS * COLS);
for (let r = 0; r < ROWS; r++) {
  const z = zOf(r);
  // Far rows need fewer points than the picture has columns only where they are blurred by mist anyway; near ones none at all.
  const every = 4;
  let last = L.height(slope(0) * z, z);
  for (let c = 0; c < COLS; c += every) {
    const next = L.height(slope(Math.min(COLS - 1, c + every)) * z, z);
    for (let k = 0; k < every && c + k < COLS; k++) hgt[r * COLS + c + k] = last + ((next - last) * k) / every;
    last = next;
  }
}
const at = (r, c) => hgt[Math.max(0, Math.min(ROWS - 1, r)) * COLS + Math.max(0, Math.min(COLS - 1, c))];
const rowOf = (z) => (Math.log(z / Z_NEAR) / Math.log(Z_FAR / Z_NEAR)) * (ROWS - 1);

const w = W * UP;
const h = H * UP;
const out = new Float32Array(w * h * 3);
const glowAt = land === 'ash' ? 0.505 : 0.62;
const hazeOf = (u) => mix(L.haze, L.glowHaze, Math.exp(-(((u - glowAt) / 0.2) ** 2)) * 0.7);
for (let c = 0; c < w; c++) {
  const u = c / w;
  for (let y = 0; y < h; y++) {
    const s = L.sky(u, Math.max(0, (HORIZON - y / UP) / H));
    out.set(s, (y * w + c) * 3);
  }
}
if (land === 'frost') {
  // Northern lights: curtains hanging from folded bands.
  for (let c = 0; c < w; c++) {
    const u = c / w;
    for (const [y0, amp, f, s, tone] of [[74, 20, 5, 3, [0.16, 0.95, 0.62]], [44, 16, 7, 11, [0.2, 0.7, 0.9]]]) {
      const foot = y0 - (fbm(u * f, s, 3) - 0.5) * amp * 4 - 14 * Math.exp(-(((u - 0.5) / 0.1) ** 2));
      const ray = 0.25 + 0.75 * noise(u * 210 + fbm(u * 14, s, 2) * 9, s + 4) ** 1.6;
      const here = step(0.34, 0.62, fbm(u * 4 + s, s * 3, 3));
      for (let y = 0; y < (foot + 4) * UP; y++) {
        const d = foot - y / UP;
        const p = (y * w + c) * 3;
        const a = (d < 0 ? step(-4, 0, d) : Math.exp(-d / 34)) * ray * here * 0.5;
        for (let q = 0; q < 3; q++) out[p + q] += tone[q] * a * 0.5;
      }
    }
  }
}
for (let c = 0; c < w; c++) {
  const u = c / w;
  const k = slope(c);
  let top = h;
  for (let r = 0; r < ROWS && top > 0; r++) {
    const z = zOf(r);
    const height = hgt[r * COLS + c];
    const y = HORIZON * UP + ((L.eye - height) / z) * FOCAL * UP * 0.62;
    if (y >= top) continue;
    const x = k * z;
    const dz = zOf(r + 1) - zOf(r - 1);
    const e = 3;
    const dx = (2 * e * z) / (FOCAL * UP);
    // Square to the slope: across the row, and along z at the same x.
    const gx = (at(r, c + e) - at(r, c - e)) / dx;
    const shift = (q) => {
      const p = half + (x / zOf(q)) * FOCAL * UP;
      const i = Math.floor(p);
      return at(q, i) + (at(q, i + 1) - at(q, i)) * (p - i);
    };
    const gz = (shift(r + 1) - shift(r - 1)) / dz;
    const n = unit([-gx, 1, -gz]);
    // Does another hill stand before the sun?
    let sun = Math.max(0, n[0] * L.sun[0] + n[1] * L.sun[1] + n[2] * L.sun[2]);
    if (sun > 0) {
      let free = 1;
      for (let q = 1; q <= 26; q++) {
        const t = 0.02 * q * q * 0.5;
        const pz = z + L.sun[2] * t;
        if (pz > Z_FAR) break;
        const over = at(Math.round(rowOf(pz)), Math.round(half + ((x + L.sun[0] * t) / pz) * FOCAL * UP)) - (height + L.sun[1] * t);
        free = Math.min(free, 1 - step(-0.01, 0.05, over));
        if (free < 0.02) break;
      }
      sun *= free;
    }
    const grain = fbm(x * 9, z * 9, 4);
    const base = L.ground(x, z, height, n, grain);
    const sky = 0.55 + 0.45 * n[1];
    let col = [0, 1, 2].map((i) => base[i] * (L.light[i] * sun * 1.5 + L.shade[i] * sky * 1.5));
    const hot = L.fire?.(x, z, height) ?? 0;
    if (hot > 0) col = mix(col, [2.6, 0.72, 0.12], hot);
    // Mist: with distance, and lying in the hollows.
    const low = Math.exp(-Math.max(0, height - 0.25) * 2.4);
    const bank = 0.55 + 0.9 * fbm(x * 0.5 + 8, z * 0.5, 4);
    const fog = 1 - Math.exp(-(z - 0.6) * L.thick * (1 - hot * 0.7) - low * bank * L.floor * step(1.1, 7, z));
    col = mix(col, hazeOf(u), fog);
    for (let p = Math.floor(top) - 1; p >= Math.max(0, Math.floor(y)); p--) out.set(col, (p * w + c) * 3);
    top = Math.min(top, Math.floor(y));
  }
}

if (land === 'ash') {
  // Smoke rolling out of the crater, lit from below.
  const cx = (half + (CONE.x / CONE.z) * FOCAL * UP);
  const cy = HORIZON * UP + ((L.eye - CONE.h * 0.97) / CONE.z) * FOCAL * UP * 0.62;
  for (let y = 0; y < cy + 8 * UP; y++) {
    const rise = (cy - y) / UP;
    const wide = (19 + Math.max(0, rise) * 1.5) * UP;
    const mid = cx + Math.max(0, rise) * 0.55 * UP + Math.sin(rise * 0.06) * 5 * UP;
    for (let c = Math.max(0, Math.floor(mid - wide * 2.2)); c < Math.min(w, mid + wide * 2.2); c++) {
      const q = (c - mid) / wide;
      const roll = fbm(c / (26 * UP), y / (22 * UP) + 2, 6);
      const roll2 = fbm(c / (26 * UP) + 0.22, y / (22 * UP) + 2.25, 6);
      const a = step(0.28, 0.62, roll + 0.42 - q * q * 0.5) * step(-8, 6, rise);
      if (a <= 0) continue;
      const lit = Math.exp(-Math.max(0, rise) / 16);
      const shape = 0.5 + (roll - roll2) * 3.4;
      const smoke = mix([0.012, 0.009, 0.012], [0.1, 0.055, 0.05], Math.max(0, Math.min(1, shape)));
      const col = mix(smoke, [1.9, 0.5, 0.1], lit * (0.35 + 0.65 * Math.max(0, Math.min(1, roll * 1.5 - 0.3))));
      const p = (y * w + c) * 3;
      out.set(mix([out[p], out[p + 1], out[p + 2]], col, a * 0.93), p);
    }
  }
}

// Brought down to size, in light rather than in paint, and then toned.
const pic = Buffer.alloc(W * H * 4);
const tone = (v) => 255 * Math.min(1, (v * (1 + v * 0.12)) / (1 + v * 0.3)) ** (1 / 2.2);
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) {
      let s = 0;
      for (let b = 0; b < UP; b++) for (let a = 0; a < UP; a++) s += out[((y * UP + b) * w + x * UP + a) * 3 + k];
      pic[i + k] = tone(Math.max(0, s / (UP * UP)));
    }
    pic[i + 3] = 255 * step(H, H - 190, y);
  }
await sharp(pic, { raw: { width: W, height: H, channels: 4 } }).webp({ quality: 84 }).toFile(output);
console.log('wrote', output);
