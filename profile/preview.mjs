// Builds one self-contained page (light and dark, at GitHub's profile README width) and serves it.
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('..', import.meta.url);
let readme = await readFile(new URL('README.md', root), 'utf8');

async function column(mode) {
  let html = readme.replace(/<source[^>]*>/g, '').replace(/<\/?picture>/g, '');
  for (const [, path] of html.matchAll(/src="\.\/(profile\/cards\/[^"]+)-light\.svg"/g)) {
    const svg = await readFile(new URL(`${path}-${mode}.svg`, root));
    html = html.replace(`./${path}-light.svg`, `data:image/svg+xml;base64,${svg.toString('base64')}`);
  }
  return `<main class="${mode}">${html}</main>`;
}

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>README preview</title>
<style>body{margin:0;font-family:system-ui,sans-serif}main{display:none;padding:24px 12px}main p{max-width:846px;margin:0 auto 16px;text-align:center;line-height:0}
img{vertical-align:top}.light{background:#fff}.dark{background:#0d1117}body[data-mode=light] .light,body[data-mode=dark] .dark{display:block}
button{position:fixed;top:8px;right:8px;padding:8px 14px;cursor:pointer;z-index:1}</style>
<body data-mode="light"><button onclick="document.body.dataset.mode=document.body.dataset.mode==='light'?'dark':'light'">Light / dark</button>
${await column('light')}${await column('dark')}`;

await mkdir(new URL('profile/data/', root), { recursive: true });
await writeFile(new URL('profile/data/preview.html', root), page);
if (!process.argv.includes('--build-only'))
  createServer((_, res) => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page))
    .listen(4173, '127.0.0.1', () => console.log('Preview: http://localhost:4173'));
