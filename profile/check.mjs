// Every card must be well-formed, loadable as an image, and free of anything GitHub would block.
import { readdir, readFile } from 'node:fs/promises';
import sharp from 'sharp';

const dir = new URL('cards/', import.meta.url);
const files = (await readdir(dir)).filter((f) => f.endsWith('.svg'));
let failed = 0;
for (const file of files) {
  const svg = await readFile(new URL(file, dir));
  try {
    await sharp(svg).png().toBuffer();
    if (/<script|<a[\s>]|:hover|(href|src)="http|url\(["']?http/.test(svg.toString())) throw new Error('script, link, hover or outside file');
  } catch (error) {
    failed++;
    console.error(`${file}: ${error.message}`);
  }
}
console.log(`${files.length - failed}/${files.length} cards passed`);
process.exit(failed || !files.length ? 1 : 0);
