/** The banners of the four kingdoms and the barbarians, side by side; see hex-assets.mjs. Alone: node scripts/hex-banners.mjs */
import { statSync } from 'node:fs';
import sharp from 'sharp';

/** Crossed axes, for those who have no painted shield. */
const AXES = `<svg width="208" height="224" viewBox="-104 -112 208 224"><rect x="-104" y="-112" width="208" height="224" fill="#000"/>${[1, -1].map((s) => `<g transform="scale(${s} 1) rotate(36) scale(0.74)" fill="#fff"><path d="M-5 -98 H5 V104 H-5 Z"/><path d="M4 -84 C22 -84 40 -96 52 -104 C66 -76 66 -46 52 -18 C40 -28 22 -38 4 -38 Z"/></g>`).join('')}<path d="M0 -14 L13 4 L0 22 L-13 4 Z" fill="#fff"/></svg>`;

// Side by side, each a swallow-tailed cloth with a gold hem.
const CLOTH = { blue: [22, 58, 158], yellow: [190, 128, 20], green: [22, 96, 44], red: [150, 20, 20], purple: [74, 26, 112] };
const N = Object.keys(CLOTH).length;
const W = 256;
const H = 384;
export async function banners() {
  const sheet = Buffer.alloc(W * N * H * 4);
  let i = 0;
  for (const [team, rgb] of Object.entries(CLOTH)) {
    // The gold emblem in the middle of the painted shield, by how much brighter it is than the field.
    const source = team === 'purple' ? sharp(Buffer.from(AXES)) : sharp(`src/ui/art/shield-${team}.webp`)
      .extract({ left: 52, top: 56, width: 160, height: 172 })
      .resize(208, 224);
    const { data, info } = await source.removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W * N + x + i * W) * 4;
        const u = x / (W - 1);
        const v = y / (H - 1);
        const tail = 1 - Math.abs(u - 0.5) * 2; // 1 in the middle, 0 at the sides
        const end = 0.78 + tail * 0.22;
        const inside = v < end;
        const hem = Math.min(x, W - 1 - x, y, (end - v) * H * 0.8);
        const fold = 0.86 + 0.14 * Math.sin(u * 9 + v * 2.2) + (Math.sin(x * 2.1) * Math.sin(y * 2.3)) * 0.03;
        let c = rgb.map((k) => k * fold * (1.06 - v * 0.24));
        if (hem < 15 && hem > 4) c = [214 * fold, 164 * fold, 74 * fold];
        const ex = x - 24 - { blue: 0, yellow: 14, green: 10, red: 12, purple: 0 }[team];
        const ey = y - 58;
        // The shield's rim cuts through the lower corners of the crop; leave it out.
        const rim = team !== 'purple' && (ex < (ey - 150) * 0.9 || ex > 168 - Math.max(0, ey - 110) * 0.75);
        if (ex >= 0 && ey >= 0 && !rim && ey < info.height) {
          const p = (ey * info.width + ex) * 3;
          const [r, g, b] = [data[p], data[p + 1], data[p + 2]];
          // Gold is bright and warm; the fields are darker or a single hue.
          const lum = (r + g) / 2;
          const field = team === 'yellow' ? 118 : team === 'red' ? 100 : 118;
          const k = Math.max(0, Math.min(1, (Math.min(lum, team === 'blue' ? r : g * 1.35) - field) / 46));
          c = c.map((q, j) => q * (1 - k) + [246, 212, 132][j] * k * (0.8 + lum / 900));
        }
        for (let j = 0; j < 3; j++) sheet[o + j] = Math.max(0, Math.min(255, c[j]));
        sheet[o + 3] = inside ? 255 : 0;
      }
    }
    i++;
  }
  await sharp(sheet, { raw: { width: W * N, height: H, channels: 4 } }).webp({ quality: 86, exact: true }).toFile('public/hex/banners.webp');
  return statSync('public/hex/banners.webp').size;
}
if (process.argv[1]?.endsWith('hex-banners.mjs')) console.log(await banners());
