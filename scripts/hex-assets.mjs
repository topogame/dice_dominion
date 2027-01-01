/**
 * Packs what the Blender scripts baked (scripts/blender) into public/hex for
 * the hex map: pictures as webp, meshes as they are, and the
 * banners, whose emblems come from the painted shields of the HUD.
 *
 *   node scripts/hex-assets.mjs <folder with the baked files> [names of models, to pack only those]
 */
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import sharp from 'sharp';
import { banners } from './hex-banners.mjs';

const [from, ...only] = process.argv.slice(2);
if (!from) throw new Error('usage: node scripts/hex-assets.mjs <folder>');
const to = 'public/hex';
mkdirSync(to, { recursive: true });

const save = async (img, name, options) => {
  await img.webp(options).toFile(`${to}/${name}.webp`);
  return statSync(`${to}/${name}.webp`).size;
};
let total = 0;
const jobs = [];
const add = (p) => jobs.push(p.then((n) => (total += n)));

// Props: colour, relief and the mask that says what is cloth, lit or shiny.
const PROPS = ['castle_blue', 'castle_yellow', 'castle_green', 'castle_red', 'tower', 'bridge', 'shrine', 'ruin', 'crystals', 'rider', 'standard', 'archer', 'guard', 'raider', 'siege', 'dragon'];
for (const n of only.length ? only : PROPS) {
  add(save(sharp(`${from}/${n}_color.png`).removeAlpha(), `${n}_c`, { quality: 84 }));
  add(save(sharp(`${from}/${n}_normal.png`).removeAlpha(), `${n}_n`, { quality: 86, smartSubsample: true }));
  add(save(sharp(`${from}/${n}_mask.png`).removeAlpha(), `${n}_m`, { quality: 92, smartSubsample: true }));
  copyFileSync(`${from}/${n}.glb`, `${to}/${n}.glb`);
}
if (only.length) {
  await Promise.all(jobs);
  console.log('pictures', Math.round(total / 1024), 'KB');
  process.exit();
}
for (const n of ['boulder', 'crag', 'cliff', 'grass', 'dirt', 'rock']) {
  const size = ['dirt', 'rock'].includes(n) ? 512 : 1024;
  add(save(sharp(`${from}/${n}_color.png`).removeAlpha().resize(size), `${n}_c`, { quality: 80 }));
  add(save(sharp(`${from}/${n}_normal.png`).removeAlpha().resize(size), `${n}_n`, { quality: 82, smartSubsample: true }));
  if (['boulder', 'crag', 'cliff'].includes(n)) copyFileSync(`${from}/${n}.glb`, `${to}/${n}.glb`);
}
{
  const alpha = await sharp(`${from}/leaves_alpha.png`).removeAlpha().greyscale().toColourspace('b-w').raw().toBuffer();
  const { width, height } = await sharp(`${from}/leaves_alpha.png`).metadata();
  add(save(sharp(`${from}/leaves_color.png`).removeAlpha().joinChannel(alpha, { raw: { width, height, channels: 1 } }), 'leaves', { quality: 82, alphaQuality: 90, exact: true }));
}

add(banners().then((size) => size));

// The die in its blue ring, from the concept picture, for the HUD.
const R = 97;
const ring = Buffer.from(`<svg width="${R * 2}" height="${R * 2}"><circle cx="${R}" cy="${R}" r="${R - 0.5}" fill="#fff"/></svg>`);
const medal = await sharp('reference/hedef-gorsel-3.webp').extract({ left: 836 - R, top: 830 - R, width: R * 2, height: R * 2 })
  .ensureAlpha().composite([{ input: ring, blend: 'dest-in' }]).png().toBuffer();
add(save(sharp(medal).resize(388, 388, { kernel: 'lanczos3' }), 'medal', { quality: 88 }));

await Promise.all(jobs);
console.log('pictures', Math.round(total / 1024), 'KB');
