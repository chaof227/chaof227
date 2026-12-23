import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as icons from 'simple-icons';
import subsetFont from 'subset-font';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFile(root + p);
const config = JSON.parse(await read('profile/config.json'));
const fonts = {
  400: await read('profile/fonts/JetBrainsMono-Regular.ttf'),
  700: await read('profile/fonts/JetBrainsMono-Bold.ttf'),
};

const THEMES = {
  light: {
    card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', muted: '#7A5E5A', accent: '#E1141A',
    levels: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    face: ['#F9D0CA', '#F7ACA3', '#F08A80', '#EA4D49', '#E1141A', '#B60D13', '#6E070B'],
    langs: ['#9A0B10', '#E1141A', '#F08A80', '#F7C6BF', '#7A5E5A', '#CDB3AD'],
    glow: '#F7C6BF',
  },
  dark: {
    card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', muted: '#A98F8B', accent: '#FF5A5E',
    levels: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    face: ['#410B0F', '#5F0D12', '#7E0F15', '#A81219', '#E1141A', '#FF5A5E', '#FFA9AB'],
    langs: ['#FF5A5E', '#E1141A', '#9A1218', '#5A0D12', '#A98F8B', '#5B4341'],
    glow: '#FFD0D1',
  },
};

/* ---------- helpers ---------- */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n2 = (n) => Math.round(n * 100) / 100;
const fmt = (n) => n.toLocaleString('en-US');
const rect = (x, y, w, h, fill, rx = 0, extra = '') =>
  `<rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="${rx}" fill="${fill}"${extra}/>`;

function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrap(text, max) {
  const lines = [''];
  for (const word of String(text).split(/\s+/)) {
    const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (next.length > max && lines.at(-1)) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  return lines;
}

/** One SVG card: collects its text (for font subsetting) and its keyframes. */
class Card {
  constructor(theme, w, h, seconds, label) {
    Object.assign(this, { theme, w, h, seconds, label, body: [], css: new Map(), chars: { 400: new Set(), 700: new Set() } });
  }

  add(...parts) { this.body.push(...parts); }

  text(x, y, value, { size = 16, fill = this.theme.text, weight = 400, anchor = 'start' } = {}) {
    for (const ch of String(value)) this.chars[weight].add(ch);
    return `<text x="${n2(x)}" y="${n2(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" xml:space="preserve">${esc(value)}</text>`;
  }

  pct(t) { return n2(Math.min(100, Math.max(0, (t / this.seconds) * 100))); }

  rule(name, frames, style = '') {
    if (!this.css.has(name)) this.css.set(name, `@keyframes ${name}{${frames}}.${name}{${style}animation:${name} ${this.seconds}s ease-out infinite}`);
    return name;
  }

  /** Wrap markup so it appears at `at` seconds, holds, clears near the end of the loop. Resting state = visible. */
  show(markup, at, kind = 'pop', length = 0.35) {
    at = Math.round(at * 20) / 20;
    const hidden = {
      pop: 'opacity:0;transform:scale(.2)', fade: 'opacity:0', flip: 'opacity:0;transform:scaleX(0)',
      drop: 'opacity:0;transform:translateY(-60px)', down: 'transform:scaleY(0)', right: 'opacity:0;transform:translateX(-10px)',
    }[kind];
    const out = this.seconds - 0.9 + Math.min(0.5, at * 0.08);
    const name = `${kind}${Math.round(at * 20)}_${Math.round(length * 100)}`;
    this.rule(name,
      `0%,${this.pct(at)}%{${hidden}}${this.pct(at + length)}%,${this.pct(out)}%{opacity:1;transform:none}${this.pct(out + 0.3)}%,100%{${hidden}}`,
      `transform-box:fill-box;transform-origin:${kind === 'down' ? 'top' : 'center'};`);
    return `<g class="${name}">${markup}</g>`;
  }

  /** Decoration that exists only while animating (invisible at rest). */
  flash(markup, from, to, opacity = 1) {
    from = Math.round(from * 20) / 20;
    to = Math.round(to * 20) / 20;
    const name = `flash${Math.round(from * 20)}_${Math.round(to * 20)}_${Math.round(opacity * 10)}`;
    const edge = Math.min(0.2, (to - from) / 2);
    this.rule(name, `0%,${this.pct(from)}%{opacity:0}${this.pct(from + edge)}%,${this.pct(to - edge)}%{opacity:${opacity}}${this.pct(to)}%,100%{opacity:0}`);
    return `<g class="${name}" opacity="0">${markup}</g>`;
  }

  sample() {
    this.add(rect(this.w - 140, 14, 124, 26, this.theme.card, 6, ` stroke="${this.theme.accent}"`),
      this.text(this.w - 78, 32, 'Sample data', { size: 13, fill: this.theme.accent, anchor: 'middle' }));
  }

  async svg() {
    const faces = [];
    for (const [weight, set] of Object.entries(this.chars)) {
      if (!set.size) continue;
      const font = await subsetFont(fonts[weight], [...set].join(''), { targetFormat: 'woff2' });
      faces.push(`@font-face{font-family:'JBM';font-weight:${weight};src:url(data:font/woff2;base64,${font.toString('base64')}) format('woff2')}`);
    }
    const t = this.theme;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img" aria-label="${esc(this.label)}">
<title>${esc(this.label)}</title>
<style>${faces.join('')}text{font-family:'JBM',ui-monospace,monospace;font-variant-ligatures:none}${[...this.css.values()].join('')}@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>
${rect(1, 1, this.w - 2, this.h - 2, t.card, 16, ` stroke="${t.border}" stroke-width="2"`)}
${this.body.join('\n')}
</svg>
`;
  }
}

/* ---------- data ---------- */
function sampleData() {
  const random = seeded(2207);
  const day = new Date('2025-12-28T00:00:00Z');
  const weeks = [];
  let total = 0;
  for (let w = 0; w < 52; w++) {
    weeks.push(Array.from({ length: 7 }, (_, d) => {
      const level = w > 30 && w < 34 ? 2 + Math.floor(random() * 3) : random() < 0.55 ? 0 : 1 + Math.floor(random() * 4);
      total += level * 2;
      const date = new Date(+day + (w * 7 + d) * 864e5).toISOString().slice(0, 10);
      return { date, count: level * 2, level };
    }));
  }
  weeks[51] = weeks[51].filter((d) => d.date <= '2026-12-23');
  total = weeks.flat().reduce((sum, d) => sum + d.count, 0);
  return { sample: true, commits: 240, pullRequests: 18, issues: 7, stars: 3, repos: 6, followers: 2,
    totalContributions: total, weeks, languages: { TypeScript: 52, Python: 24, 'C++': 12, JavaScript: 8, CSS: 3, Shell: 1 }, repoLanguages: {} };
}

const dataFile = root + 'profile/data/github.json';
const data = existsSync(dataFile) ? JSON.parse(await readFile(dataFile)) : sampleData();

/* ---------- icons ---------- */
const SLUGS = { Python: 'python', 'C++': 'cplusplus', JavaScript: 'javascript', TypeScript: 'typescript', PostgreSQL: 'postgresql',
  'Burp Suite': 'burpsuite', Wireshark: 'wireshark', Metasploit: 'metasploit', Splunk: 'splunk', Prisma: 'prisma', 'Node.js': 'nodedotjs' };
const LINES = {
  Nmap: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 12l7-7"/>',
  Wazuh: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/><path d="M8 10l2 5 2-4 2 4 2-5"/>',
  Nessus: '<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6M7 10h6M10 7v6"/>',
  OpenVAS: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/><path d="M8 12l3 3 5-6"/>',
  'Visual Studio Code': '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
  default: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12h8"/>',
};
function icon(name, slug, x, y, size, color) {
  const si = slug && icons['si' + slug[0].toUpperCase() + slug.slice(1)];
  const inner = si
    ? `<path d="${si.path}" fill="${color}"/>`
    : `<g fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${LINES[name] ?? LINES.default}</g>`;
  return `<g transform="translate(${n2(x)} ${n2(y)}) scale(${n2(size / 24)})">${inner}</g>`;
}

/* ---------- photo → 40×40 levels ---------- */
const PLACEHOLDER = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400">
<rect width="400" height="400" fill="#fff"/><path d="M50 400c0-90 70-130 150-130s150 40 150 130z" fill="#555"/>
<rect x="170" y="230" width="60" height="60" fill="#a88"/><ellipse cx="200" cy="165" rx="85" ry="100" fill="#c9a99a"/>
<path d="M108 170c-20-90 30-140 100-135 70 0 105 55 85 135-10-50-25-65-40-75-45 30-95 25-130 20-5 15-12 35-15 55z" fill="#222"/>
<circle cx="168" cy="170" r="11" fill="#222"/><circle cx="232" cy="170" r="11" fill="#222"/><path d="M170 220q30 18 60 0" stroke="#633" stroke-width="9" fill="none"/></svg>`);

async function face() {
  const photo = config.photo ?? {};
  const real = Boolean(photo.file) && existsSync(root + photo.file);
  let image = sharp(real ? await read(photo.file) : PLACEHOLDER).rotate().flatten({ background: '#fff' });
  if (real && photo.crop) {
    const { left, top, size } = photo.crop;
    image = sharp(await image.toBuffer()).extract({ left, top, width: size, height: size });
  }
  const px = await image.resize(40, 40, { fit: 'cover', position: sharp.strategy.attention }).toColourspace('srgb').raw().toBuffer();
  const rgb = (i) => [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]];
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  // Flood fill the plain background inwards from the top and sides.
  const edge = [];
  for (let i = 0; i < 40; i++) edge.push(i);
  for (let r = 1; r < 24; r++) edge.push(r * 40, r * 40 + 39);
  const median = [0, 1, 2].map((c) => edge.map((i) => px[i * 3 + c]).sort((a, b) => a - b)[edge.length >> 1]);
  const tolerance = photo.backgroundTolerance ?? 40;
  const background = new Set();
  const queue = edge.filter((i) => distance(rgb(i), median) < tolerance);
  queue.forEach((i) => background.add(i));
  while (queue.length) {
    const i = queue.pop();
    const [r, c] = [Math.floor(i / 40), i % 40];
    for (const [y, x] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]) {
      const j = y * 40 + x;
      if (y < 0 || y > 39 || x < 0 || x > 39 || background.has(j) || distance(rgb(j), median) >= tolerance) continue;
      background.add(j);
      queue.push(j);
    }
  }
  const lum = Array.from({ length: 1600 }, (_, i) => 0.2126 * px[i * 3] + 0.7152 * px[i * 3 + 1] + 0.0722 * px[i * 3 + 2]);
  const sorted = lum.filter((_, i) => !background.has(i)).sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.02)] ?? 0;
  const hi = sorted[Math.floor(sorted.length * 0.98)] ?? 255;
  return { real, cells: lum.map((l, i) => background.has(i) ? null : Math.round(Math.min(1, Math.max(0, (l - lo) / (hi - lo || 1))) * 6)) };
}

/* ---------- cards ---------- */
const GLYPHS = Object.fromEntries(Object.entries({
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110', C: '01111 10000 10000 10000 10000 10000 01111',
  D: '11110 10001 10001 10001 10001 10001 11110', E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01111 10000 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001', I: '11111 00100 00100 00100 00100 00100 11111',
  J: '00111 00010 00010 00010 00010 10010 01100', K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10011 10001 10001 10001', O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000', Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100', U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100', W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110', 2: '01110 10001 00001 00010 00100 01000 11111',
  3: '11110 00001 00001 01110 00001 00001 11110', 4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000', 8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00010 01100', '-': '00000 00000 00000 11111 00000 00000 00000', '.': '00000 00000 00000 00000 00000 01100 01100',
  _: '00000 00000 00000 00000 00000 00000 11111',
}).map(([k, v]) => [k, v.split(' ')]));

function header(theme, picture) {
  const card = new Card(theme, 1280, 420, 14, `${config.displayName}: ${config.role}, ${config.location}`);
  const bands = new Map();
  picture.cells.forEach((level, i) => {
    const [r, c] = [Math.floor(i / 40), i % 40];
    const x = 30 + c * 9, y = 30 + r * 9;
    card.add(rect(x, y, 7.6, 7.6, theme.levels[0], 1.8));
    if (level === null) return;
    const shade = theme === THEMES.light ? 6 - level : level;
    const band = Math.floor((r + c) / 3);
    if (!bands.has(band)) bands.set(band, []);
    bands.get(band).push(rect(x, y, 7.6, 7.6, theme.face[shade], 1.8));
  });
  for (const [band, squares] of bands) card.add(card.show(squares.join(''), 0.2 + band * 0.11, 'fade'));
  if (!picture.real) card.add(rect(130, 376, 160, 28, theme.card, 6), card.text(210, 395, 'Sample photo', { size: 14, fill: theme.accent, anchor: 'middle' }));

  const letters = [...config.displayName.toUpperCase()];
  const on = [];
  let col = 0;
  for (const letter of letters) {
    if (letter === ' ') { col += 3; continue; }
    (GLYPHS[letter] ?? GLYPHS['-']).forEach((row, r) => [...row].forEach((bit, c) => bit === '1' && on.push([col + c, r])));
    col += 6;
  }
  const cols = col - 1 + 4;
  const cell = Math.min(17, 810 / cols);
  const x0 = 430 + (810 - cols * cell) / 2, y0 = 82, size = cell * 0.82;
  const random = seeded(22);
  const noise = [];
  for (let c = 0; c < cols; c++)
    for (let r = 0; r < 11; r++) {
      card.add(rect(x0 + c * cell, y0 + r * cell, size, size, theme.levels[0], 3));
      const level = Math.floor(random() * 4);
      if (level) noise.push(rect(x0 + c * cell, y0 + r * cell, size, size, theme.levels[level], 3));
    }
  card.add(card.flash(noise.join(''), 0, 2.2));
  const fill = theme === THEMES.light ? theme.levels[3] : theme.levels[4];
  for (const [c, r] of on) card.add(card.show(rect(x0 + (c + 2) * cell, y0 + (r + 2) * cell, size, size, fill, 3), 1.6 + c * 0.05 + r * 0.02));
  for (let c = 0; c < cols - 4; c++) {
    const column = on.filter(([x]) => x === c).map(([x, r]) => rect(x0 + (x + 2) * cell, y0 + (r + 2) * cell, size, size, theme.glow, 3)).join('');
    if (column) card.add(card.flash(column, 5 + c * 0.05, 5.45 + c * 0.05, 0.9));
  }
  const centre = 835;
  card.add(card.show(card.text(centre, 328, config.role, { size: 26, weight: 700, anchor: 'middle' }), 3.8, 'fade'));
  card.add(card.show(card.text(centre, 366, config.location, { size: 19, fill: theme.muted, anchor: 'middle' }), 4.1, 'fade'));
  return card;
}

function about(theme) {
  const rows = config.about.map((entry, i) => {
    const hash = createHash('sha1').update(entry.message).digest('hex').slice(0, 7);
    const head = i === 0 ? '(HEAD -> main) ' : '';
    // 10.8px per character at 18px; the date column starts near x=1150.
    const first = wrap(entry.message, 88 - head.length);
    return { ...entry, hash, head, lines: first };
  });
  const heights = rows.map((r) => 42 + r.lines.length * 26);
  const card = new Card(theme, 1280, 86 + heights.reduce((a, b) => a + b, 0), 12, `About: ${rows.map((r) => r.message).join('. ')}`);
  card.add(card.text(32, 48, '$ git log --graph', { size: 20, weight: 700 }));
  let y = 98;
  rows.forEach((row, i) => {
    const at = 0.4 + i * 0.9;
    if (i < rows.length - 1) card.add(card.show(rect(47, y - 2, 4, heights[i], theme.levels[2]), at + 0.2, 'down', 0.7));
    card.add(card.show(rect(40, y - 15, 18, 18, i === 0 ? theme.accent : theme.levels[3], 4), at));
    const headX = 82 + 8 * 10.8;
    const messageX = headX + row.head.length * 10.8;
    let line = card.text(82, y, row.hash, { size: 18, fill: theme.accent });
    if (row.head) line += card.text(headX, y, row.head, { size: 18, weight: 700 });
    row.lines.forEach((t, j) => { line += card.text(messageX, y + j * 26, t, { size: 18 }); });
    line += card.text(1248, y, row.date ?? '', { size: 16, fill: theme.muted, anchor: 'end' });
    card.add(card.show(line, at + 0.15, 'right'));
    y += heights[i];
  });
  return card;
}

function stack(theme) {
  const rows = Math.ceil(config.stack.length / 8);
  const card = new Card(theme, 1280, rows * 144 + 46, 11, `Stack: ${config.stack.join(', ')}`);
  config.stack.forEach((name, i) => {
    const x = 31 + (i % 8) * 154, y = 30 + Math.floor(i / 8) * 144;
    let tile = rect(x, y, 140, 130, theme.levels[0], 12) + icon(name, SLUGS[name], x + 46, y + 22, 48, theme.accent);
    const lines = wrap(name, 14);
    lines.forEach((l, j) => { tile += card.text(x + 70, y + (lines.length > 1 ? 97 : 105) + j * 18, l, { size: 14, anchor: 'middle' }); });
    card.add(card.show(tile, 0.2 + i * 0.13, 'flip'));
  });
  return card;
}

function stats(theme) {
  const items = [['commits', data.commits], ['PRs', data.pullRequests], ['issues', data.issues], ['stars', data.stars], ['repos', data.repos]];
  const card = new Card(theme, 630, 360, 10, `GitHub activity: ${items.map(([k, v]) => `${v} ${k}`).join(', ')}`);
  card.add(card.text(28, 40, 'Activity', { size: 22, weight: 700 }), card.text(28, 62, 'commits: past year', { size: 13, fill: theme.muted }));
  const max = Math.max(1, ...items.map(([, v]) => v));
  items.forEach(([name, value], i) => {
    const x = 46 + i * 116;
    const blocks = value > 0 ? Math.max(1, Math.round((Math.log10(value + 1) / Math.log10(max + 1)) * 10)) : 0;
    card.add(rect(x, 314, 74, 4, theme.levels[0], 2));
    for (let b = 0; b < blocks; b++)
      card.add(card.show(rect(x, 292 - b * 21, 74, 18, theme.levels[Math.min(4, 1 + Math.floor(b / 2.5))], 4), 0.3 + i * 0.2 + b * 0.14, 'drop'));
    card.add(card.show(card.text(x + 37, 300 - blocks * 21, fmt(value), { size: 20, weight: 700, anchor: 'middle' }), 0.5 + i * 0.2 + blocks * 0.14, 'fade'));
    card.add(card.text(x + 37, 340, name, { size: 14, fill: theme.muted, anchor: 'middle' }));
  });
  if (data.sample) card.sample();
  return card;
}

/** Whole-number percentages that always add up to 100. */
function shares(languages) {
  const sorted = Object.entries(languages).sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, 5);
  const rest = sorted.slice(5).reduce((s, [, v]) => s + v, 0);
  if (rest) top.push(['Other', rest]);
  const total = top.reduce((s, [, v]) => s + v, 0);
  if (!total) return [];
  const parts = top.map(([name, v]) => ({ name, exact: (v / total) * 100, n: Math.floor((v / total) * 100) }));
  let left = 100 - parts.reduce((s, p) => s + p.n, 0);
  for (const p of [...parts].sort((a, b) => (b.exact % 1) - (a.exact % 1))) if (left-- > 0) p.n++;
  return parts;
}

function languages(theme) {
  const parts = shares(data.languages);
  const card = new Card(theme, 630, 360, 12, `Languages by code size: ${parts.map((p) => `${p.name} ${p.n}%`).join(', ') || 'none yet'}`);
  card.add(card.text(28, 40, 'Languages', { size: 22, weight: 700 }));
  const owners = parts.flatMap((p, i) => Array(p.n).fill(i));
  for (let i = 0; i < 100; i++) {
    const x = 28 + (i % 10) * 27, y = 66 + Math.floor(i / 10) * 27;
    card.add(rect(x, y, 23, 23, theme.levels[0], 5));
    if (i < owners.length) card.add(card.show(rect(x, y, 23, 23, theme.langs[owners[i]], 5), 0.3 + i * 0.035));
  }
  parts.forEach((p, i) => {
    const y = 90 + i * 42;
    card.add(card.show(rect(330, y - 14, 16, 16, theme.langs[i], 4) + card.text(358, y, p.name, { size: 17 }) +
      card.text(600, y, p.n ? `${p.n}%` : '<1%', { size: 17, fill: theme.muted, anchor: 'end' }), 0.6 + i * 0.4, 'right'));
  });
  if (!parts.length) card.add(card.text(330, 90, 'No code yet', { size: 17, fill: theme.muted }));
  if (data.sample) card.sample();
  return card;
}

const day = (iso, year = false) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB',
  { day: 'numeric', month: 'short', timeZone: 'UTC', ...(year && { year: 'numeric' }) });
const range = (days) => days.length ? (days.length === 1 ? day(days[0].date, true) : `${day(days[0].date)} to ${day(days.at(-1).date, true)}`) : 'none yet';

function streaks(days) {
  let longest = [], run = [];
  for (const d of days) {
    run = d.count ? [...run, d] : [];
    if (run.length > longest.length) longest = run;
  }
  // A day with nothing yet (today) doesn't break the current streak.
  let end = days.length - 1;
  if (end >= 0 && !days[end].count) end--;
  let start = end;
  while (start >= 0 && days[start].count) start--;
  return { longest, current: days.slice(start + 1, end + 1) };
}

function streak(theme) {
  const { longest, current } = streaks(data.weeks.flat());
  const card = new Card(theme, 1280, 280, 14,
    `${data.totalContributions} contributions in the past year, current streak ${current.length} days, longest streak ${longest.length} days`);
  card.add(card.text(32, 44, 'Contributions', { size: 22, weight: 700 }));
  const cell = Math.min(17, 901 / data.weeks.length), size = cell - 3.5;
  const inLongest = new Set(longest.map((d) => d.date));
  const marks = [];
  let lastMonth = '', lastLabel = -9;
  data.weeks.forEach((week, w) => {
    const x = 32 + w * cell;
    const month = week[0].date.slice(5, 7);
    if (month !== lastMonth && w - lastLabel > 2 && w < data.weeks.length - 1) {
      card.add(card.text(x, 88, day(week[0].date).split(' ')[1], { size: 12, fill: theme.muted }));
      lastLabel = w;
    }
    lastMonth = month;
    let column = '';
    for (const d of week) {
      const y = 100 + new Date(`${d.date}T00:00:00Z`).getUTCDay() * cell;
      column += rect(x, y, size, size, theme.levels[d.level], 3);
      if (inLongest.has(d.date)) marks.push([x, y]);
    }
    card.add(card.show(column, 0.2 + w * 0.045, 'fade'));
  });
  const step = Math.min(0.25, 5 / Math.max(1, marks.length));
  marks.forEach(([x, y], i) => card.add(card.show(rect(x, y, size, size, 'none', 3, ` stroke="${theme.text}" stroke-width="2"`), 3.2 + i * step)));
  card.add(card.text(32, 250, 'Outlined squares: longest streak', { size: 13, fill: theme.muted }));
  const unit = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
  [
    ['Total contributions', fmt(data.totalContributions), 'past year'],
    ['Current streak', unit(current.length), range(current)],
    ['Longest streak', unit(longest.length), range(longest)],
  ].forEach(([title, value, note], i) => {
    const y = 70 + i * 68;
    card.add(card.show(card.text(970, y, title, { size: 13, fill: theme.muted }) +
      card.text(970, y + 26, value, { size: 24, weight: 700, fill: i === 2 ? theme.accent : theme.text }) +
      card.text(970, y + 45, note, { size: 13, fill: theme.muted }), 1 + i * 0.6, 'right'));
  });
  if (data.sample) card.sample();
  return card;
}

function heading(theme) {
  const card = new Card(theme, 1280, 90, 10, 'Projects');
  card.add(card.text(32, 55, 'Projects', { size: 28, weight: 700 }));
  for (let i = 0; i < 20; i++) card.add(card.show(rect(196 + i * 24, 37, 18, 18, theme.levels[1 + (i % 4)], 4), 0.2 + i * 0.07));
  return card;
}

function project(theme, p) {
  const language = data.repoLanguages?.[p.name] ?? p.language;
  const card = new Card(theme, 630, 240, 12, `${p.title ?? p.name}: ${p.description}`);
  for (let i = 0; i < 4; i++)
    card.add(card.show(rect(28 + (i % 2) * 14, 28 + Math.floor(i / 2) * 14, 11, 11, theme.levels[[4, 2, 1, 3][i]], 2), 0.2 + i * 0.12));
  card.add(card.show(card.text(68, 49, p.name, { size: 25, weight: 700 }), 0.5, 'right'));
  wrap(p.description, 58).slice(0, 3).forEach((l, i) =>
    card.add(card.show(card.text(28, 96 + i * 26, l, { size: 16, fill: theme.muted }), 0.9 + i * 0.25, 'fade')));
  let x = 28;
  for (const [i, tag] of (p.tags ?? []).entries()) {
    const width = tag.length * 8.4 + 22;
    card.add(card.show(rect(x, 166, width, 26, theme.levels[0], 5) + card.text(x + 11, 184, tag, { size: 14 }), 1.7 + i * 0.18));
    x += width + 8;
  }
  if (language) card.add(card.show(rect(28, 208, 13, 13, theme.accent, 3) + card.text(50, 220, language, { size: 15 }), 2.5, 'fade'));
  return card;
}

function link(theme, l) {
  const card = new Card(theme, 300, 90, 10, l.label);
  const width = 36 + 14 + l.label.length * 13.2;
  const x = (300 - width) / 2;
  card.add(card.show(icon(l.label, l.icon, x, 27, 36, theme.accent), 0.3));
  card.add(card.show(card.text(x + 50, 53, l.label, { size: 22, weight: 700 }), 0.6, 'right'));
  for (let i = 0; i < 12; i++) card.add(card.show(rect(84 + i * 11, 74, 8, 8, theme.levels[1 + Math.floor(i / 3)], 2), 0.9 + i * 0.06));
  return card;
}

function footer(theme) {
  const card = new Card(theme, 1280, 160, 10, 'git push origin main: Everything up-to-date');
  [...'$ git push origin main'].forEach((ch, i) => {
    if (ch !== ' ') card.add(card.show(card.text(32 + i * 12, 46, ch, { size: 20, weight: 700 }), 0.2 + i * 0.07, 'fade', 0.05));
  });
  for (let i = 0; i < 64; i++) {
    const x = 32 + i * 19;
    card.add(rect(x, 68, 15, 28, theme.levels[0], 3));
    card.add(card.show(rect(x, 68, 15, 28, theme.levels[i < 21 ? 2 : i < 43 ? 3 : 4], 3), 2 + i * 0.045, 'fade', 0.1));
  }
  card.add(card.show(card.text(32, 132, 'Everything up-to-date', { size: 20, fill: theme.accent }), 5.2, 'fade'));
  return card;
}

/* ---------- output ---------- */
const picture = await face();
const out = root + 'profile/cards/';
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const cards = {
  header: (t) => header(t, picture), about, stack, stats, languages, streak, 'projects-heading': heading,
  ...Object.fromEntries(config.projects.map((p) => [`project-${slug(p.name)}`, (t) => project(t, p)])),
  ...Object.fromEntries(config.links.map((l) => [`link-${slug(l.label)}`, (t) => link(t, l)])),
  footer,
};
const alts = {};
for (const [name, build] of Object.entries(cards))
  for (const [mode, theme] of Object.entries(THEMES)) {
    const card = build(theme);
    alts[name] = card.label;
    await writeFile(`${out}${name}-${mode}.svg`, await card.svg());
  }

const picture_ = (name, width) => `<picture><source media="(prefers-color-scheme: dark)" srcset="./profile/cards/${name}-dark.svg"><img src="./profile/cards/${name}-light.svg" width="${width}" alt="${esc(alts[name])}"></picture>`;
const anchor = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
const full = (name) => `<p align="center">${picture_(name, '100%')}</p>`;
const readme = [
  full('header'), full('about'), full('stack'),
  `<p align="center">\n${picture_('stats', '49%')}\n${picture_('languages', '49%')}\n</p>`,
  full('streak'), full('projects-heading'),
  `<p align="center">\n${config.projects.map((p) => anchor(p.url, picture_(`project-${slug(p.name)}`, '49%'))).join('\n')}\n</p>`,
  `<p align="center">\n${config.links.map((l) => anchor(l.url, picture_(`link-${slug(l.label)}`, '23%'))).join('\n')}\n</p>`,
  full('footer'),
];
await writeFile(root + 'README.md', readme.join('\n\n') + '\n');
console.log(`Rendered ${Object.keys(cards).length * 2} cards (${data.sample ? 'sample data' : 'fetched data'}, ${picture.real ? 'your photo' : 'placeholder photo'}).`);
