// Convert the Blender turntable PNGs into the web film: JPEG frames, sized for the site.
//   node render/to_film.mjs <framesDir> <outDir> [count]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const [src, out, countArg] = process.argv.slice(2);
if (!src || !out) { console.error('usage: node render/to_film.mjs <framesDir> <outDir> [count]'); process.exit(1); }
fs.mkdirSync(out, { recursive: true });
const files = fs.readdirSync(src).filter((f) => /^f\d{3}\.png$/.test(f)).sort();
const count = Number(countArg || files.length);
for (let i = 0; i < count; i++) {
  const name = `f${String(i).padStart(3, '0')}`;
  const input = path.join(src, `${name}.png`);
  if (!fs.existsSync(input)) { console.error('missing', input); process.exit(2); }
  await sharp(input).jpeg({ quality: 84, mozjpeg: true }).toFile(path.join(out, `${name}.jpg`));
}
console.log(`wrote ${count} frames to ${out}`);
