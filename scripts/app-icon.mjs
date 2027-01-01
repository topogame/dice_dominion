// The app's icon, its opening picture and the page's small icon, from the die rendered by scripts/blender/icon.py.
//   node scripts/app-icon.mjs <die.png> <out folder>
import path from 'node:path';
import sharp from 'sharp';

const [die, out] = process.argv.slice(2);
const S = 1024;
const svg = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}">${body}</svg>`);

const ground = svg(`
  <defs>
    <radialGradient id="g" cx="50%" cy="50%" r="72%"><stop offset="0" stop-color="#1d4d8f"/><stop offset="0.42" stop-color="#0e2547"/><stop offset="0.8" stop-color="#070d18"/><stop offset="1" stop-color="#04070d"/></radialGradient>
    <radialGradient id="w" cx="78%" cy="8%" r="60%"><stop offset="0" stop-color="#ff9a3c" stop-opacity="0.42"/><stop offset="1" stop-color="#ff9a3c" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="${S}" height="${S}" fill="url(#g)"/><rect width="${S}" height="${S}" fill="url(#w)"/>`);
// A tile of the map, glowing behind the die.
const hex = (r) => Array.from({ length: 6 }, (_, i) => [512 + Math.sin((i * Math.PI) / 3) * r, 512 - Math.cos((i * Math.PI) / 3) * r].map((v) => v.toFixed(1)).join()).join(' ');
const line = (w, color, blur) => sharp(svg(`<polygon points="${hex(462)}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round"/>`)).blur(blur).png().toBuffer();
const [wide, near] = await Promise.all([line(46, '#2f8dff', 34), line(20, '#6bb8ff', 9)]);
const core = svg(`<polygon points="${hex(462)}" fill="none" stroke="#d9efff" stroke-width="9" stroke-linejoin="round"/>`);

const body = await sharp(die).trim().resize(770, 770, { fit: 'inside' }).toBuffer({ resolveWithObject: true });
const at = { left: Math.round((S - body.info.width) / 2), top: Math.round((S - body.info.height) / 2) };
const shade = await sharp(body.data).ensureAlpha().linear([0, 0, 0, 0.9], [0, 0, 0, 0]).extend({ top: 60, bottom: 60, left: 60, right: 60, background: '#0000' }).blur(26).png().toBuffer();

const icon = await sharp(ground)
  .composite([{ input: wide, blend: 'screen' }, { input: near, blend: 'screen' }, { input: core }, { input: shade, left: at.left - 60, top: at.top - 36 }, { input: body.data, ...at }])
  .removeAlpha().png().toBuffer();
await sharp(icon).toFile(path.join(out, 'simge.png'));
await sharp(body.data).resize(512, 512, { fit: 'contain', background: '#0000' }).png().toFile(path.join(out, 'acilis.png'));
await sharp(icon).resize(180).png({ palette: true }).toFile(path.join(out, 'simge-180.png'));
console.log('icon', (await sharp(path.join(out, 'simge.png')).metadata()).width);

// Android cuts its own shape out of two layers: the ground, and a smaller die and tile in front, clear of the cut.
const front = await sharp({ create: { width: S, height: S, channels: 4, background: '#0000' } })
  .composite([{ input: wide }, { input: near }, { input: core }, { input: shade, left: at.left - 60, top: at.top - 36 }, { input: body.data, ...at }])
  .png().toBuffer();
const small = Math.round(S * 0.68);
const edge = (S - small) / 2;
await sharp(front).resize(small).extend({ top: Math.floor(edge), bottom: Math.ceil(edge), left: Math.floor(edge), right: Math.ceil(edge), background: '#0000' }).png().toFile(path.join(out, 'simge-android.png'));
await sharp(ground).removeAlpha().png().toFile(path.join(out, 'simge-android-arka.png'));
