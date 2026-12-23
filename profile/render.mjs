import { readFile, writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert';
import sharp from 'sharp';
import * as icons from 'simple-icons';
import subsetFont from 'subset-font';

const at = (p) => new URL(p, import.meta.url);
const cfg = JSON.parse(await readFile(at('config.json')));
const raw = await readFile(at('data/github.json'), 'utf8').catch(() => null);
// CI must never publish sample numbers
if (!raw && process.env.CI) throw new Error('No fetched data.');
const sample = !raw;
const data = raw ? JSON.parse(raw) : sampleData();

const THEMES = {
  light: { card: '#F6F8FB', border: '#D8E0EA', text: '#1C2533', sub: '#64748B', sq: ['#E6ECF3', '#C3D4E8', '#93B1D4', '#5B84B8', '#365A8C'] },
  dark: { card: '#0F141C', border: '#222C3A', text: '#E6EDF5', sub: '#8B9BB0', sq: ['#1A222E', '#27405C', '#3D648C', '#6893C0', '#A3C4E6'] },
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rect = (x, y, s, fill, r = s * 0.22, h = s) => `<rect x="${x}" y="${y}" width="${s}" height="${h}" rx="${r}" fill="${fill}"/>`;
const text = (x, y, s, size, fill, extra = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${extra}>${esc(s)}</text>`;
// wrapper <g> keeps CSS transforms from overriding SVG attributes
const anim = (cls, delay, body) => `<g class="${cls}" style="animation-delay:${delay.toFixed(2)}s">${body}</g>`;
const mix = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');

const CSS = `text{font-family:JB,monospace}
.pop,.drop,.flip,.fade,.draw,.grow{animation:12s infinite both;transform-box:fill-box;transform-origin:center}
.pop{animation-name:pop}.drop{animation-name:drop}.flip{animation-name:flip}.fade{animation-name:fade}.draw{animation-name:draw;transform-origin:top}.grow{animation-name:grow;transform-origin:left}
@keyframes pop{0%{opacity:0;transform:scale(0)}4%{opacity:1;transform:scale(1.15)}6%,93%{opacity:1;transform:none}96%,100%{opacity:0;transform:scale(0)}}
@keyframes drop{0%{opacity:0;transform:translateY(-60px)}6%,93%{opacity:1;transform:none}96%,100%{opacity:0;transform:none}}
@keyframes flip{0%{opacity:0;transform:scaleY(0)}6%,93%{opacity:1;transform:none}96%,100%{opacity:0;transform:scaleY(0)}}
@keyframes fade{0%{opacity:0}6%,93%{opacity:1}96%,100%{opacity:0}}
@keyframes draw{0%{transform:scaleY(0)}18%,93%{transform:none}96%,100%{transform:scaleY(0)}}
@keyframes grow{0%{transform:scaleX(0)}30%,93%{transform:none}96%,100%{transform:scaleX(0)}}
.sweep{opacity:0;animation:sweep 12s infinite}
@keyframes sweep{0%,22%{opacity:0;transform:translateX(0)}24%{opacity:.35}36%{opacity:0;transform:translateX(560px)}100%{opacity:0}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;

const fontFile = (w) => readFile(at(`../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}-normal.woff2`));
const fonts = { 500: await fontFile(500), 700: await fontFile(700) };

async function svg(w, h, t, body, label, isSample = false) {
  if (isSample) body += text(w - 24, 28, 'Sample data', 14, t.sub, 'text-anchor="end"');
  const used = [...body.matchAll(/>([^<]+)</g)].map((m) => m[1].replace(/&(amp|lt|gt|quot);/g, '&<>"')).join('') || ' ';
  let face = '';
  for (const [weight, buf] of Object.entries(fonts)) {
    const sub = await subsetFont(buf, used, { targetFormat: 'woff2' });
    face += `@font-face{font-family:JB;font-weight:${weight};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}"><style>${face}${CSS}</style>`
    + `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="18" fill="${t.card}" stroke="${t.border}" stroke-width="2"/>${body}</svg>`;
}

// ---- face: 40x40; background = flood fill from the edges over colours close to the corner colour
const { tolerance, shirt } = cfg.avatar;
const photo = await readFile(at('avatar.jpg'));
const { width: size } = await sharp(photo).metadata();
const grey = await sharp(photo).resize(40, 40).greyscale().sharpen({ sigma: 1 }).raw().toBuffer();
const rgb = await sharp(photo).resize(40, 40).removeAlpha().raw().toBuffer();
const inPoly = (x, y, p) => p.reduce((inside, [ax, ay], i) => {
  const [bx, by] = p[(i + p.length - 1) % p.length];
  return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !inside : inside;
}, false);
const background = new Set();
const queue = [...Array(40).keys()].flatMap((n) => [n, n * 40, n * 40 + 39]);
while (queue.length) {
  const i = queue.pop();
  if (background.has(i) || Math.hypot(...[0, 1, 2].map((c) => rgb[i * 3 + c] - rgb[c])) > tolerance) continue;
  background.add(i);
  if (i % 40) queue.push(i - 1);
  if (i % 40 < 39) queue.push(i + 1);
  if (i >= 40) queue.push(i - 40);
  if (i < 1560) queue.push(i + 40);
}
// the white shirt matches the wall, so its outline is given by hand
const onSubject = (i) => !background.has(i) || inPoly((((i % 40) + 0.5) * size) / 40, ((Math.floor(i / 40) + 0.5) * size) / 40, shirt);

// stretch contrast over subject pixels only, so the bright wall can't flatten the face
const lit = [...grey.keys()].filter(onSubject);
const sorted = lit.map((i) => grey[i]).sort((a, b) => a - b);
const [lo, hi] = [0.02, 0.96].map((q) => sorted[Math.floor(q * (sorted.length - 1))]);
const tone = new Map(lit.map((i) => [i, Math.min(0.999, Math.max(0, (grey[i] - lo) / (hi - lo))) ** 1.1]));

const FONT5x7 = { T: '11111,00100,00100,00100,00100,00100,00100', H: '10001,10001,10001,11111,10001,10001,10001', I: '11111,00100,00100,00100,00100,00100,11111', N: '10001,11001,11001,10101,10011,10011,10001' };
for (const c of cfg.name) assert(FONT5x7[c], `add a 5x7 glyph for "${c}" in FONT5x7`);

function header(t, dark) {
  const ramp = [t.sq[1], mix(t.sq[1], t.sq[2], 0.5), t.sq[2], mix(t.sq[2], t.sq[3], 0.5), t.sq[3], mix(t.sq[3], t.sq[4], 0.5), t.sq[4]];
  let b = '';
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
    const i = y * 40 + x;
    const v = tone.get(i) ?? null;
    const fill = v === null ? t.sq[0] : ramp[Math.min(6, Math.floor((dark ? v : 1 - v) * 7))];
    b += anim('pop', (x + y) * 0.025, rect(40 + x * 9, 30 + y * 9, 8, fill, 2));
  }
  const cols = cfg.name.length * 6 - 1, step = Math.min(24, Math.floor(780 / (cols + 2)));
  const gx = 450, gy = 70;
  for (let x = 0; x < cols + 2; x++) for (let y = 0; y < 9; y++) {
    const c = x - 1, glyph = c >= 0 && c < cols && c % 6 < 5 && FONT5x7[cfg.name[Math.floor(c / 6)]].split(',')[y - 1]?.[c % 6] === '1';
    const noise = (x * 7 + y * 13 + x * y) % 11;
    b += rect(gx + x * step, gy + y * step, step - 4, noise < 2 ? t.sq[1] : t.sq[0]);
    if (glyph) b += anim('pop', 1 + x * 0.06, rect(gx + x * step, gy + y * step, step - 4, t.sq[3]));
  }
  b += `<rect class="sweep" x="${gx}" y="${gy}" width="40" height="${9 * step - 4}" rx="6" fill="${t.sq[4]}"/>`;
  b += anim('fade', 2, text(gx, gy + 9 * step + 46, cfg.role, 32, t.text, 'font-weight="700"') + text(gx, gy + 9 * step + 84, cfg.location, 22, t.sub));
  return svg(1280, 420, t, b, `${cfg.name}, ${cfg.role}, ${cfg.location}`);
}

const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261).toString(16).padStart(8, '0').slice(0, 7);
function about(t) {
  const n = cfg.about.length, h = 120 + n * 64;
  let b = text(40, 52, '$ git log --graph', 22, t.sub) + `<g class="draw"><rect x="50" y="96" width="4" height="${(n - 1) * 64}" fill="${t.sq[2]}"/></g>`;
  cfg.about.forEach((a, i) => {
    const y = 96 + i * 64, hs = hash(a.message);
    b += anim('pop', i * 0.6, rect(43, y - 9, 18, t.sq[3]));
    b += anim('fade', i * 0.6, text(84, y + 7, hs, 20, t.sq[3], 'font-weight="700"')
      + (i ? '' : text(182, y + 7, '(HEAD -> main)', 20, t.sub))
      + text(i ? 182 : 362, y + 7, a.message, 20, t.text) + text(1240, y + 7, a.date, 18, t.sub, 'text-anchor="end"'));
  });
  return svg(1280, h, t, b, 'About: ' + cfg.about.map((a) => `${a.message} (${a.date})`).join('; '));
}

const SLUG = { 'Next.js': 'nextdotjs', 'Node.js': 'nodedotjs', 'React Native': 'react', Java: 'openjdk', 'Spring Boot': 'springboot', 'GitHub Actions': 'githubactions', Email: 'gmail' };
function logo(name, x, y, size, fill) {
  const slug = SLUG[name] ?? name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const icon = icons['si' + slug[0].toUpperCase() + slug.slice(1)];
  // simple-icons dropped LinkedIn
  const inner = name === 'LinkedIn' ? `<rect width="24" height="24" rx="4" fill="${fill}"/><path d="M5 10h3v9H5zM5 5h3v3H5zM10 10h3v1.5c1-2.3 6-2.5 6 1.8V19h-3v-5c0-2-3-2-3 0v5h-3z" fill="#fff"/>`
    : name === 'Azure' ? `<path d="M9 3h6L8 21H2zM15.5 6L22 21H9l7-3-4-4z" fill="${fill}"/>`
    : icon ? `<path d="${icon.path}" fill="${fill}"/>`
    : `<path d="M8 6l-6 6 6 6M16 6l6 6-6 6" fill="none" stroke="${fill}" stroke-width="2.5" stroke-linecap="round"/>`;
  return `<g transform="translate(${x} ${y}) scale(${size / 24})">${inner}</g>`;
}
function stack(t) {
  const rows = Math.ceil(cfg.stack.length / 9);
  let b = '';
  cfg.stack.forEach((s, i) => {
    const x = 28 + (i % 9) * 138, y = 24 + Math.floor(i / 9) * 144;
    b += anim('flip', i * 0.12, rect(x, y, 120, t.sq[0], 14, 128) + logo(s, x + 38, y + 26, 44, t.sq[3]) + text(x + 60, y + 106, s, 13, t.text, 'text-anchor="middle"'));
  });
  return svg(1280, 32 + rows * 144, t, b, 'Stack: ' + cfg.stack.join(', '));
}

const cc = data.contributionsCollection;
const days = cc.contributionCalendar.weeks.flatMap((w) => w.contributionDays);

function stats(t) {
  const items = [['commits', cc.totalCommitContributions], ['PRs', data.pullRequests.totalCount], ['issues', data.issues.totalCount],
    ['stars', data.repositories.nodes.reduce((a, r) => a + r.stargazerCount, 0)], ['repos', data.repositories.totalCount]];
  const max = Math.max(1, ...items.map(([, v]) => v));
  let b = text(32, 46, 'Stats (commits: last year)', 20, t.text, 'font-weight="700"');
  items.forEach(([label, v], i) => {
    const x = 45 + i * 115, blocks = v ? Math.max(1, Math.round((Math.log(v + 1) / Math.log(max + 1)) * 9)) : 0;
    for (let k = 0; k < blocks; k++) b += anim('drop', i * 0.3 + k * 0.1, rect(x + 20, 274 - k * 21, 40, t.sq[1 + Math.min(3, Math.floor(k / 2.5))], 5, 18));
    b += anim('fade', i * 0.3 + 1, text(x + 40, 284 - blocks * 21, v, 24, t.text, 'text-anchor="middle" font-weight="700"'));
    b += text(x + 40, 322, label, 16, t.sub, 'text-anchor="middle"');
  });
  return svg(630, 340, t, b, 'Stats: ' + items.map(([l, v]) => `${v} ${l}`).join(', '), sample);
}

function percentages(sizes) {
  const total = sizes.reduce((a, [, s]) => a + s, 0);
  const rows = sizes.map(([n, s]) => [n, Math.floor((s / total) * 100), ((s / total) * 100) % 1]);
  let left = total ? 100 - rows.reduce((a, r) => a + r[1], 0) : 0;
  for (const r of [...rows].sort((a, b) => b[2] - a[2])) if (left-- > 0) r[1]++;
  return rows.map(([n, p]) => [n, p]);
}
assert.deepStrictEqual(percentages([['a', 1], ['b', 1], ['c', 1]]).map((r) => r[1]), [34, 33, 33]);

function languages(t) {
  const by = {};
  for (const r of data.repositories.nodes) for (const e of r.languages.edges) by[e.node.name] = (by[e.node.name] ?? 0) + e.size;
  let sizes = Object.entries(by).sort((a, b) => b[1] - a[1]);
  if (sizes.length > 6) sizes = [...sizes.slice(0, 5), ['Other', sizes.slice(5).reduce((a, [, s]) => a + s, 0)]];
  const list = percentages(sizes);
  const colors = [t.sq[4], t.sq[3], t.sq[2], t.sq[1], mix(t.sq[3], t.text, 0.5), t.sub];
  const cells = list.flatMap(([, p], i) => Array(p).fill(colors[i]));
  let b = text(32, 46, 'Languages', 20, t.text, 'font-weight="700"');
  for (let i = 0; i < 100; i++) b += anim('pop', i * 0.025, rect(32 + (i % 10) * 26, 66 + Math.floor(i / 10) * 26, 22, cells[i] ?? t.sq[0]));
  list.forEach(([name, p], i) => { b += rect(320, 82 + i * 40, 18, colors[i]) + text(348, 97 + i * 40, name, 18, t.text) + text(598, 97 + i * 40, p + '%', 18, t.sub, 'text-anchor="end"'); });
  return svg(630, 340, t, b, 'Languages: ' + list.map(([n, p]) => `${n} ${p}%`).join(', '), sample);
}

function streaks(list) {
  let best = [], run = [];
  for (const d of list) { run = d.contributionCount ? [...run, d] : []; if (run.length > best.length) best = run; }
  // today with no commits yet does not break the current streak
  const past = list.at(-1)?.contributionCount ? list : list.slice(0, -1);
  const current = past.slice(past.findLastIndex((d) => !d.contributionCount) + 1);
  return { best, current };
}
const t3 = streaks([1, 1, 0, 1, 0].map((n, i) => ({ date: String(i), contributionCount: n })));
assert(t3.best.length === 2 && t3.current.length === 1);

function streak(t) {
  const weeks = cc.contributionCalendar.weeks, { best, current } = streaks(days);
  const inBest = new Map(best.map((d, i) => [d.date, i]));
  const max = Math.max(1, ...days.map((d) => d.contributionCount));
  let b = text(32, 46, 'A year of contributions', 20, t.text, 'font-weight="700"');
  weeks.forEach((w, x) => w.contributionDays.forEach((d) => {
    const y = new Date(d.date + 'T00:00:00Z').getUTCDay();
    const level = d.contributionCount ? 1 + Math.min(3, Math.floor((Math.sqrt(d.contributionCount / max)) * 4)) : 0;
    const px = 32 + x * 17, py = 70 + y * 17;
    b += anim('fade', x * 0.02, rect(px, py, 14, t.sq[level]));
    if (inBest.has(d.date)) b += anim('pop', 1.5 + inBest.get(d.date) * Math.min(0.2, 3 / best.length), `<rect x="${px}" y="${py}" width="14" height="14" rx="3" fill="${t.sq[level]}" stroke="${t.text}" stroke-width="2"/>`);
  }));
  const fmt = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const range = (r) => (r.length ? `${fmt(r[0].date)} - ${fmt(r.at(-1).date)}` : 'none');
  const total = cc.contributionCalendar.totalContributions;
  [['total', total, 'last 12 months'], ['current streak', current.length + ' days', range(current)], ['longest streak', best.length + ' days', range(best)]].forEach(([l, v, s], i) => {
    const y = 62 + i * 68;
    b += text(960, y, l, 14, t.sub) + text(960, y + 28, v, 28, t.sq[3], 'font-weight="700"') + text(1090, y + 26, s, 13, t.sub);
  });
  return svg(1280, 260, t, b, `${total} contributions in the last year, current streak ${current.length} days, longest ${best.length} days`, sample);
}

const wrap = (s, n) => s.split(' ').reduce((l, w) => (l.length && (l.at(-1) + ' ' + w).length <= n ? [...l.slice(0, -1), l.at(-1) + ' ' + w] : [...l, w]), []);
const heading = (t) => svg(1280, 80, t, anim('pop', 0, rect(32, 29, 22, t.sq[3])) + text(70, 49, 'Projects', 26, t.text, 'font-weight="700"'), 'Projects');
function project(t, p) {
  let b = anim('pop', 0, rect(32, 34, 20, t.sq[3])) + text(66, 52, p.name, 26, t.text, 'font-weight="700"');
  wrap(p.description, 51).forEach((line, i) => { b += anim('fade', 0.3 + i * 0.2, text(32, 98 + i * 28, line, 18, t.sub)); });
  b += `<circle cx="40" cy="202" r="7" fill="${t.sq[3]}"/>` + text(56, 208, p.language, 16, t.text);
  let x = 598;
  [...p.tags].reverse().forEach((tag, i) => {
    const w = tag.length * 9 + 22; x -= w;
    b += anim('pop', 1 + i * 0.2, rect(x, 186, w, t.sq[0], 8, 32) + text(x + w / 2, 207, tag, 15, t.text, 'text-anchor="middle"'));
    x -= 10;
  });
  return svg(630, 240, t, b, `${p.name}: ${p.description}`);
}
const link = (t, l, i) => svg(300, 80, t, anim('flip', i * 0.2, logo(l.label, 70, 24, 32, t.sq[3]) + text(118, 48, l.label, 22, t.text, 'font-weight="700"')), l.label);
function footer(t) {
  let b = text(40, 50, '$ git push origin main', 22, t.text);
  for (let i = 0; i < 48; i++) b += rect(40 + i * 25, 72, 20, t.sq[0]) + anim('pop', i * 0.08, rect(40 + i * 25, 72, 20, t.sq[1 + Math.floor(i / 12)]));
  b += anim('fade', 4.2, text(40, 132, 'Everything up-to-date', 20, t.sub));
  return svg(1280, 160, t, b, 'git push origin main: Everything up-to-date');
}

function sampleData() {
  const start = Date.UTC(2026, 0, 4);
  const weeks = Array.from({ length: 52 }, (_, w) => ({ contributionDays: Array.from({ length: 7 }, (_, d) => ({ date: new Date(start + (w * 7 + d) * 864e5).toISOString().slice(0, 10), contributionCount: (w * 7 + d * 3) % 9 > 3 ? (w + d) % 6 : 0 })) }));
  return { followers: { totalCount: 0 }, pullRequests: { totalCount: 40 }, issues: { totalCount: 5 }, repositories: { totalCount: 5, nodes: [{ stargazerCount: 3, languages: { edges: [{ size: 80, node: { name: 'TypeScript' } }, { size: 20, node: { name: 'Rust' } }] } }] }, contributionsCollection: { totalCommitContributions: 500, contributionCalendar: { totalContributions: 700, weeks } } };
}

await mkdir(at('cards/'), { recursive: true });
for (const [mode, t] of Object.entries(THEMES)) {
  const cards = { header: header(t, mode === 'dark'), about: about(t), stack: stack(t), stats: stats(t), languages: languages(t), streak: streak(t), projects: heading(t), footer: footer(t) };
  cfg.projects.forEach((p, i) => { cards[`project-${i}`] = project(t, p); });
  cfg.links.forEach((l, i) => { cards[`link-${i}`] = link(t, l, i); });
  for (const [name, s] of Object.entries(cards)) await writeFile(at(`cards/${name}-${mode}.svg`), await s);
}

const pic = (name, width, alt) => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`;
const linked = (url, p) => `<a href="${esc(url)}">${p}</a>`;
const readme = [
  pic('header', '100%', `${cfg.name}, ${cfg.role}, ${cfg.location}`),
  pic('about', '100%', 'About: ' + cfg.about.map((a) => a.message).join('; ')),
  pic('stack', '100%', 'Stack: ' + cfg.stack.join(', ')),
  pic('stats', '49%', 'GitHub stats') + ' ' + pic('languages', '49%', 'Most used languages'),
  pic('streak', '100%', 'Contribution graph and streaks'),
  pic('projects', '100%', 'Projects'),
  cfg.projects.map((p, i) => linked(`https://github.com/${cfg.username}/${p.name}`, pic(`project-${i}`, '49%', `${p.name}: ${p.description}`))).join('\n'),
  cfg.links.map((l, i) => linked(l.url, pic(`link-${i}`, '23%', l.label))).join('\n'),
  pic('footer', '100%', 'git push origin main: Everything up-to-date'),
];
const md = readme.map((r) => `<p align="center">\n${r}\n</p>`).join('\n') + '\n';
await writeFile(at('../README.md'), md);
for (const mode of ['light', 'dark']) {
  const page = md.replace(/<source[^>]*>/g, '').replaceAll('-light.svg', `-${mode}.svg`);
  await writeFile(at(`../preview-${mode}.html`), `<!doctype html><meta charset="utf-8"><title>${mode}</title><body style="margin:0 auto;max-width:860px;padding:16px;background:${mode === 'dark' ? '#0d1117' : '#fff'}">${page}`);
}
console.log('Rendered' + (sample ? ' with sample data.' : '.'));
