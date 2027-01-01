/**
 * Makes the far landscape behind the hex map: the castle, waterfall and dragon
 * rock are cut from the concept picture (reference/hedef-gorsel-3.webp, kept
 * off GitHub), set among painted ridges and mist.
 *
 *   node scripts/hex-backdrop.mjs [picture] [output]
 */
import sharp from 'sharp';

const [, , source = 'reference/hedef-gorsel-3.webp', output = 'public/hex/far.webp'] = process.argv;
const W = 2048;
const H = 640;
/** Where the picture's left edge falls in the output. */
const LEFT = 188;

const { data: pic, info } = await sharp(source).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const at = (x, y, c) => pic[(Math.max(0, Math.min(info.height - 1, y | 0)) * info.width + Math.max(0, Math.min(info.width - 1, x | 0))) * 3 + c];

const hash = (n, s) => {
  const v = Math.sin(n * 127.1 + s * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const noise = (x, s) => {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash(i, s) * (1 - u) + hash(i + 1, s) * u;
};
const fbm = (x, s, o = 5) => {
  let t = 0, a = 0.5, n = 0;
  for (let k = 0; k < o; k++) { t += a * noise(x * 2 ** k, s + k); n += a; a *= 0.5; }
  return t / n;
};
const fbm2 = (x, y, s, o = 4) => {
  let t = 0, a = 0.5, n = 0;
  for (let k = 0; k < o; k++) {
    const X = x * 2 ** k, Y = y * 2 ** k, i = Math.floor(Y), f = Y - i, u = f * f * (3 - 2 * f);
    t += a * (noise(X, s + k * 7 + i * 13.7) * (1 - u) + noise(X, s + k * 7 + (i + 1) * 13.7) * u);
    n += a; a *= 0.5;
  }
  return t / n;
};
const step = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Far to near: where a ridge stands, how tall it is, its colour, and the mist at its foot.
const RIDGES = [
  { y: 92, h: 62, f: 0.006, c: [112, 104, 112], m: [158, 138, 130], jag: 2 },
  { y: 128, h: 74, f: 0.007, c: [76, 80, 92], m: [118, 116, 122], jag: 3 },
  { y: 178, h: 78, f: 0.0085, c: [48, 58, 66], m: [92, 98, 108], jag: 6 },
  { y: 246, h: 84, f: 0.0095, c: [29, 41, 46], m: [66, 78, 90], jag: 10 },
  { y: 344, h: 96, f: 0.011, c: [19, 30, 34], m: [44, 57, 70], jag: 14 },
  { y: 468, h: 104, f: 0.012, c: [12, 21, 26], m: [27, 38, 50], jag: 17 },
];
const tops = RIDGES.map((r, k) => Array.from({ length: W }, (_, x) => {
  const wood = (Math.abs(((x * 0.13 + k * 3.1) % 1) - 0.5) + noise(x * 0.31, k + 40)) * r.jag;
  // Higher at the sides, open in the middle, like a valley.
  const side = Math.abs(x - W * 0.52) / (W / 2);
  return [r.y - (fbm(x * r.f, k * 9 + 3, 3) - 0.3) * r.h * 1.7 - side * side * 58, wood + (fbm(x * r.f * 9, k + 20) - 0.5) * 16];
}));

// The sky just inside the cut's two edges, so the painted sky can meet it without a seam.
const edgeSky = (x0, x1) => Array.from({ length: 150 }, (_, y) => {
  const sum = [0, 0, 0];
  let n = 0;
  for (let j = Math.max(y < 52 && x0 > 900 ? 52 : 0, y - 9); j <= Math.max(y + 9, y < 52 && x0 > 900 ? 60 : 0); j++) for (let x = x0; x < x1; x += 2) { for (let k = 0; k < 3; k++) sum[k] += at(x, j, k); n++; }
  return sum.map((v) => v / n);
});
const skyLeft = edgeSky(492, 520);
const skyRight = edgeSky(1330, 1400);

const out = Buffer.alloc(W * H * 4);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    // Evening sky: dusk above, a low warm glow to the right.
    const glow = Math.exp(-(((x - 1290) / 420) ** 2)) * step(-60, 90, y);
    let c = mix([44, 47, 66], [118, 104, 112], step(-20, 120, y));
    c = mix(c, [238, 186, 140], glow * 0.8);
    const cloud = step(0.48, 0.72, fbm2(x * 0.0052, y * 0.021, 5));
    c = mix(c, mix([58, 54, 70], [214, 160, 130], glow), cloud * 0.6 * step(120, 20, y));
    const row = Math.min(149, y);
    c = mix(c, skyLeft[row], step(470 - 460, 480, x - LEFT) * step(1000, 560, x - LEFT) * step(130, 90, y));
    c = mix(c, skyRight[row], step(1000, 1330, x - LEFT) * step(1860, 1420, x - LEFT) * step(130, 90, y));
    for (let k = 0; k < RIDGES.length; k++) {
      const [hill, wood] = tops[k][x];
      const top = hill - wood;
      if (y < top - 1.5) continue;
      const r = RIDGES[k];
      const depth = (y - hill) / (r.h * 1.25);
      const patch = fbm2(x * 0.02, y * 0.045, k * 5 + 60);
      let col = r.c.map((v) => v * (0.72 + 0.6 * patch));
      const lift = step(0.15, 1.0, depth + (fbm2(x * 0.006, y * 0.02, k + 80) - 0.5) * 0.9);
      col = mix(col, mix(r.m, [226, 172, 134], glow * 0.45 * (1 - k / 6)), lift * 0.85);
      c = mix(c, col, step(-1.5, 1.5, y - top));
    }

    // The cut from the picture, melting into the ridges at its edges.
    const px = x - LEFT;
    const py = y;
    let keep = step(484, 520 + (y < 60 ? 30 : 0), px) * step(1470, 1370, px);
    // Its foot: above the near ground of the map, and above the yellow castle on the right.
    const foot = [[470, 196], [740, 196], [775, 132], [850, 126], [905, 168], [1090, 176], [1190, 172], [1225, 116], [1470, 108]].reduce((a, p, i, all) => (px >= p[0] && i < all.length - 1 ? p[1] + (all[i + 1][1] - p[1]) * Math.min(1, (px - p[0]) / (all[i + 1][0] - p[0])) : a), 196);
    keep *= step(foot + 8, foot - 44, py + (fbm2(x * 0.012, 3, 9) - 0.5) * 22);
    // The panels along the top of the picture.
    keep *= 1 - (1 - step(52, 78, py)) * step(770, 895, px);
    if (keep > 0) c = mix(c, [at(px, py, 0), at(px, py, 1), at(px, py, 2)], keep);

    // A bank of mist across the valley floor.
    const bank = Math.exp(-(((y - 208) / 46) ** 2)) * (0.25 + 0.75 * fbm2(x * 0.005, y * 0.016, 31));
    c = mix(c, mix([128, 130, 140], [206, 168, 142], glow * 0.7), bank * 0.62);
    const i = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) out[i + k] = Math.max(0, Math.min(255, c[k]));
    // The foot of the picture fades out, into the haze the game draws.
    out[i + 3] = 255 * step(H, H - 190, y);
  }
}
await sharp(out, { raw: { width: W, height: H, channels: 4 } }).blur(0.6).webp({ quality: 86 }).toFile(output);
console.log('wrote', output);
