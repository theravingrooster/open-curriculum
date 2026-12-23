#!/usr/bin/env node
// Builds the site into dist/ from data/curriculum.json, pages/, guides/ and public/.
// No dependencies. Run: node build.js
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const OUT = path.join(ROOT, 'dist');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const readBuf = (p) => fs.readFileSync(path.join(ROOT, p));

function contentHash(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);
}

function hashedBasename(filename, content) {
  const ext = path.extname(filename);
  const base = path.basename(filename, ext);
  return `${base}.${contentHash(content)}${ext}`;
}

// Content-hashed CSS/JS emitted into dist/ (referenced from HTML templates below).
const hashedAssets = Object.fromEntries([
  ['styles.css', 'public/styles.css'],
  ['progress.js', 'public/progress.js'],
  ['library.js', 'public/library.js'],
  ['spine-wall.js', 'public/spine-wall.js'],
  ['curriculum-map.js', 'public/curriculum-map.js'],
  ['graph.js', 'public/graph.js'],
  ['science.js', 'public/science.js'],
  ['search.js', 'public/search.js'],
].map(([key, srcRel]) => {
  const content = readBuf(srcRel);
  return [key, { srcRel, content, name: hashedBasename(key, content) }];
}));

function assetHref(key, prefix = '') {
  return `${prefix}${hashedAssets[key].name}`;
}

const data = JSON.parse(read('data/curriculum.json'));
const scienceRoutes = JSON.parse(read('data/science-routes.json'));
const biologyRoutes = JSON.parse(read('data/biology-routes.json'));
const readingPathsData = JSON.parse(read('data/reading-paths.json'));
const errors = [];
const warnings = [];

// ---------- data ----------

const tracks = [...data.tracks].sort((a, b) => a.order - b.order);
const trackById = new Map(tracks.map((t) => [t.id, t]));
const topicById = new Map((data.topics || []).map((t) => [t.id, t]));
const allBooks = data.books;
const books = allBooks.filter((b) => !b.hidden);
const bookBySlug = new Map();
const FEYNMAN_TRACK = 'feynman';
const VOLUME_OVERVIEW_SLUGS = new Set(['feynman-lectures-1', 'feynman-lectures-2', 'feynman-lectures-3']);
const FEYNMAN_VOL = { i: 1, ii: 2, iii: 3 };
const FEYNMAN_ROMAN = { 1: 'I', 2: 'II', 3: 'III', i: 'I', ii: 'II', iii: 'III' };

for (const t of tracks) {
  for (const k of ['id', 'name', 'description', 'order']) if (t[k] === undefined) errors.push(`track ${t.id}: missing ${k}`);
  if (t.guide !== undefined && t.guide !== 'fiction') errors.push(`track ${t.id}: guide must be "fiction" if set`);
}
if (new Set(tracks.map((t) => t.id)).size !== tracks.length) errors.push('duplicate track id');
allBooks.forEach((b, i) => {
  b.index = i;
  if (b.hidden !== undefined && typeof b.hidden !== 'boolean') errors.push(`book ${b.slug}: hidden must be true or false`);
  for (const k of ['slug', 'title', 'author', 'year', 'tracks', 'level', 'status']) {
    if (b[k] === undefined) errors.push(`book ${b.slug || i}: missing ${k}`);
  }
  if (bookBySlug.has(b.slug)) errors.push(`duplicate book slug ${b.slug}`);
  bookBySlug.set(b.slug, b);
  if (!/^[a-z0-9-]+$/.test(b.slug)) errors.push(`book ${b.slug}: slug must be lowercase letters, digits and hyphens`);
  if (!['draft', 'published'].includes(b.status)) errors.push(`book ${b.slug}: status must be "draft" or "published"`);
  if (!Number.isInteger(b.level) || b.level < 1) errors.push(`book ${b.slug}: level must be a whole number from 1`);
  if (!Array.isArray(b.tracks) || b.tracks.length === 0) errors.push(`book ${b.slug}: needs at least one track`);
  for (const t of b.tracks || []) if (!trackById.has(t)) errors.push(`book ${b.slug}: unknown track "${t}"`);
  for (const t of b.topics || []) if (!topicById.has(t)) errors.push(`book ${b.slug}: unknown topic "${t}"`);
  if (b.freeEdition !== undefined) {
    if (!b.freeEdition || typeof b.freeEdition !== 'object' || Array.isArray(b.freeEdition)) {
      errors.push(`book ${b.slug}: freeEdition must be an object with url and label`);
    } else {
      if (!b.freeEdition.url || !/^https:\/\//.test(b.freeEdition.url)) errors.push(`book ${b.slug}: freeEdition.url must be an https URL`);
      if (!b.freeEdition.label) errors.push(`book ${b.slug}: freeEdition.label is required`);
    }
  }
  b.guidePath = `guides/${b.slug}.md`;
  b.hasGuide = fs.existsSync(path.join(ROOT, b.guidePath));
  if (b.status === 'published' && !b.hasGuide) errors.push(`book ${b.slug}: published but ${b.guidePath} does not exist`);
});

const isPublished = (b) => b.status === 'published';
const byLevel = (a, b) => a.level - b.level || a.index - b.index;

function parseFeynmanChapter(slug) {
  const m = String(slug).match(/^feynman-(i|ii|iii)-(\d+)$/);
  if (!m) return null;
  return { vol: FEYNMAN_VOL[m[1]], roman: FEYNMAN_ROMAN[m[1]], num: parseInt(m[2], 10) };
}

function parseFeynmanVolumeOverview(slug) {
  const m = String(slug).match(/^feynman-lectures-([123])$/);
  if (!m) return null;
  const vol = parseInt(m[1], 10);
  return { vol, roman: FEYNMAN_ROMAN[vol], sectionId: ['vol-i', 'vol-ii', 'vol-iii'][vol - 1] };
}

function feynmanSort(a, b) {
  const pa = parseFeynmanChapter(a.slug);
  const pb = parseFeynmanChapter(b.slug);
  if (pa && pb) return pa.vol - pb.vol || pa.num - pb.num || a.index - b.index;
  if (pa) return -1;
  if (pb) return 1;
  return byLevel(a, b);
}

const booksInTrack = (id) => {
  const list = books.filter((b) => b.tracks.includes(id));
  return id === FEYNMAN_TRACK ? list.sort(feynmanSort) : list.sort(byLevel);
};

const bookTracks = tracks.filter((t) => t.id !== FEYNMAN_TRACK);
const feynmanTrackBooks = booksInTrack(FEYNMAN_TRACK);
const feynmanChapters = feynmanTrackBooks.filter((b) => parseFeynmanChapter(b.slug));
const coreBooks = books.filter((b) => !b.tracks.includes(FEYNMAN_TRACK) && !VOLUME_OVERVIEW_SLUGS.has(b.slug));

for (const route of scienceRoutes.routes || []) {
  for (const slug of route.chapters || []) {
    const b = bookBySlug.get(slug);
    if (!b) errors.push(`data/science-routes.json: ${route.id}: unknown chapter "${slug}"`);
    else if (!b.tracks.includes(FEYNMAN_TRACK)) errors.push(`data/science-routes.json: ${route.id}: "${slug}" is not a Feynman chapter`);
  }
}
for (const vol of scienceRoutes.volumes || []) {
  const overview = bookBySlug.get(vol.overview);
  if (!overview) errors.push(`data/science-routes.json: volume ${vol.id}: unknown overview "${vol.overview}"`);
}

const biologyChapters = biologyRoutes.chapters || [];
const biologyChapterByNum = new Map(biologyChapters.map((ch) => [ch.num, ch]));
if (biologyChapters.length !== 47) errors.push(`data/biology-routes.json: expected 47 chapters, found ${biologyChapters.length}`);
biologyChapters.forEach((ch, i) => {
  const expected = i + 1;
  if (ch.num !== expected) errors.push(`data/biology-routes.json: chapter index ${i} has num ${ch.num}, expected ${expected}`);
  for (const k of ['num', 'title', 'unit', 'takeaway', 'url']) {
    if (ch[k] === undefined || ch[k] === '') errors.push(`data/biology-routes.json: chapter ${ch.num || expected}: missing ${k}`);
  }
  const expectedUrl = `https://openstax.org/books/biology-2e/pages/${ch.num}-introduction`;
  if (ch.url !== expectedUrl) errors.push(`data/biology-routes.json: chapter ${ch.num}: url must be ${expectedUrl}`);
});
const biologyUnits = biologyRoutes.units || [];
if (biologyUnits.length !== 8) errors.push(`data/biology-routes.json: expected 8 units, found ${biologyUnits.length}`);
const biologyUnitChapterNums = biologyUnits.flatMap((u) => u.chapters || []);
if (biologyUnitChapterNums.length !== 47 || new Set(biologyUnitChapterNums).size !== 47) {
  errors.push('data/biology-routes.json: units must cover chapters 1–47 exactly once');
}
for (const unit of biologyUnits) {
  for (const num of unit.chapters || []) {
    const ch = biologyChapterByNum.get(num);
    if (!ch) errors.push(`data/biology-routes.json: unit ${unit.id}: unknown chapter ${num}`);
    else if (ch.unit !== unit.number) errors.push(`data/biology-routes.json: chapter ${num} unit ${ch.unit} does not match ${unit.id}`);
  }
}
const expectedBioRouteCounts = { core: 14, molecular: 11, physiology: 12, evolution: 8 };
for (const route of biologyRoutes.routes || []) {
  const expectedCount = expectedBioRouteCounts[route.id];
  if (expectedCount && (route.chapters || []).length !== expectedCount) {
    errors.push(`data/biology-routes.json: ${route.id}: expected ${expectedCount} chapters, found ${(route.chapters || []).length}`);
  }
  for (const num of route.chapters || []) {
    if (!biologyChapterByNum.has(num)) errors.push(`data/biology-routes.json: ${route.id}: unknown chapter ${num}`);
  }
}
if ((biologyRoutes.routes || []).length !== 4) errors.push('data/biology-routes.json: expected 4 study routes');
const biologyRoutesByChapter = new Map();
for (const ch of biologyChapters) biologyRoutesByChapter.set(ch.num, []);
for (const route of biologyRoutes.routes || []) {
  for (const num of route.chapters || []) {
    const list = biologyRoutesByChapter.get(num);
    if (list) list.push(route.id);
  }
}

const readingPaths = Array.isArray(readingPathsData.paths) ? readingPathsData.paths : [];
if (readingPaths.length !== 5) errors.push(`data/reading-paths.json: expected 5 paths, found ${readingPaths.length}`);
const pathBySlug = new Map();
const expectedPathCounts = { foundations: 10, markets: 10, power: 9, thinking: 10, 'human-nature': 8 };
let pathStepTotal = 0;
readingPaths.forEach((p, i) => {
  for (const k of ['slug', 'number', 'title', 'goal']) {
    if (!p[k]) errors.push(`data/reading-paths.json: path ${p.slug || i}: missing ${k}`);
  }
  if (p.slug && !/^[a-z0-9-]+$/.test(p.slug)) errors.push(`data/reading-paths.json: path ${p.slug}: slug must be lowercase letters, digits and hyphens`);
  if (p.slug && pathBySlug.has(p.slug)) errors.push(`data/reading-paths.json: duplicate path slug ${p.slug}`);
  if (p.slug) pathBySlug.set(p.slug, p);
  const steps = Array.isArray(p.steps) ? p.steps : [];
  const expectedCount = expectedPathCounts[p.slug];
  if (expectedCount && steps.length !== expectedCount) {
    errors.push(`data/reading-paths.json: ${p.slug}: expected ${expectedCount} steps, found ${steps.length}`);
  }
  pathStepTotal += steps.length;
  const seen = new Set();
  steps.forEach((step, si) => {
    if (!step || !step.slug) {
      errors.push(`data/reading-paths.json: ${p.slug}: step ${si + 1} missing slug`);
      return;
    }
    if (!step.bridge) errors.push(`data/reading-paths.json: ${p.slug}: step ${step.slug} missing bridge`);
    if (seen.has(step.slug)) errors.push(`data/reading-paths.json: ${p.slug}: duplicate step "${step.slug}"`);
    seen.add(step.slug);
    const b = bookBySlug.get(step.slug);
    if (!b) errors.push(`data/reading-paths.json: ${p.slug}: unknown book "${step.slug}"`);
    else if (b.hidden) errors.push(`data/reading-paths.json: ${p.slug}: "${step.slug}" is hidden`);
    else if (!isPublished(b)) errors.push(`data/reading-paths.json: ${p.slug}: "${step.slug}" is not published`);
  });
});
if (pathStepTotal !== 47) errors.push(`data/reading-paths.json: expected 47 steps, found ${pathStepTotal}`);

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const TRACK_CODES = {
  thinking: 'THK',
  body: 'BDY',
  self: 'SLF',
  investing: 'INV',
  trading: 'TRD',
  companies: 'CMP',
  power: 'PWR',
  history: 'HIS',
  literature: 'LIT',
  feynman: 'FEY',
};
// Canonical shelf order matches the homepage curriculum schematic (not curriculum.json order).
const SCHEMATIC_ACTS = [
  {
    kicker: '01 REALITY, BODY & SELF',
    trackIds: ['thinking', 'body', 'self'],
  },
  {
    kicker: '02 MARKETS & FIRMS',
    trackIds: ['investing', 'trading', 'companies'],
  },
  {
    kicker: '03 POWER, HISTORY & LITERATURE',
    trackIds: ['power', 'history', 'literature'],
  },
];
const SHELF_ORDER = SCHEMATIC_ACTS.flatMap((act) => act.trackIds);
const shelfRankById = new Map(SHELF_ORDER.map((id, i) => [id, i]));
for (const id of SHELF_ORDER) {
  if (!trackById.has(id)) errors.push(`ledger: unknown track "${id}"`);
}
for (const t of bookTracks) {
  if (!shelfRankById.has(t.id)) errors.push(`track ${t.id}: missing from ledger shelf order`);
}

bookTracks.forEach((t, i) => {
  t.numeral = ROMAN[i] || String(i + 1);
  t.label = `Track ${t.numeral}`;
  t.code = TRACK_CODES[t.id] || t.id.slice(0, 3).toUpperCase();
  const shelfRank = shelfRankById.has(t.id) ? shelfRankById.get(t.id) : i;
  t.shelfIndex = String(shelfRank + 1).padStart(2, '0');
  t.shelfLabel = `SHELF ${t.shelfIndex}`;
  t.shelfTitle = `SHELF ${t.shelfIndex} // ${t.name.toUpperCase()}`;
  t.domain = t.name.replace(/^The\s+/i, '').toUpperCase();
});
tracks.filter((t) => t.id === FEYNMAN_TRACK).forEach((t) => {
  t.numeral = 'X';
  t.label = 'Track X';
  t.code = 'FEY';
  t.shelfIndex = 'FEY';
  t.shelfLabel = 'SHELF FEY';
  t.shelfTitle = 'SHELF FEY // FEYNMAN LECTURES';
  t.domain = 'SCIENCE';
});
const shelvesByRank = [...bookTracks].sort((a, b) =>
  (shelfRankById.get(a.id) ?? 99) - (shelfRankById.get(b.id) ?? 99));

// Deterministic call numbers from each book's primary track: THK-01 … LIT-NN;
// Feynman chapters FEY-I.01 … (each book belongs to exactly one track).
for (const t of bookTracks) {
  const list = booksInTrack(t.id).filter((b) => !VOLUME_OVERVIEW_SLUGS.has(b.slug) && b.tracks[0] === t.id);
  list.forEach((b, i) => {
    b.callNo = `${t.code}-${String(i + 1).padStart(2, '0')}`;
    b.shelfLabel = t.shelfLabel;
    b.catalogTrack = t;
  });
}
for (const b of booksInTrack(FEYNMAN_TRACK)) {
  if (b.tracks[0] !== FEYNMAN_TRACK) continue;
  const chapter = parseFeynmanChapter(b.slug);
  const overview = parseFeynmanVolumeOverview(b.slug);
  if (chapter) b.callNo = `FEY-${chapter.roman}.${String(chapter.num).padStart(2, '0')}`;
  else if (overview) b.callNo = `FEY-${overview.roman}.00`;
  else b.callNo = `FEY-${String(b.level).padStart(2, '0')}`;
  b.shelfLabel = 'SHELF FEY';
  b.catalogTrack = trackById.get(FEYNMAN_TRACK);
}

const SITE = 'The Open Curriculum';
const SITE_URL = 'https://open-curriculum-mu.vercel.app';

const esc = (s) => String(s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

function truncateDescription(s, max = 160) {
  const t = String(s).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const last = cut.lastIndexOf(' ');
  return `${(last > 90 ? cut.slice(0, last) : cut).trimEnd()}…`;
}

const OG_IMAGE = `${SITE_URL}/assets/og-card.png`;
const OG_IMAGE_ALT = 'The Open Curriculum — 102 Core Books, 9 Tracks, and Free Science Curriculum';

function seoMeta({ title, description, canonicalPath, ogType = 'website', noindex = false }) {
  const desc = esc(truncateDescription(description));
  const ogTitle = esc(title);
  const url = esc(`${SITE_URL}${canonicalPath || '/'}`);
  let out = `\n  <meta name="description" content="${desc}" />`;
  if (noindex) out += `\n  <meta name="robots" content="noindex" />`;
  if (canonicalPath) out += `\n  <link rel="canonical" href="${url}" />`;
  out += `\n  <meta property="og:site_name" content="${esc(SITE)}" />`;
  out += `\n  <meta property="og:type" content="${ogType}" />`;
  out += `\n  <meta property="og:title" content="${ogTitle}" />`;
  out += `\n  <meta property="og:description" content="${desc}" />`;
  out += `\n  <meta property="og:url" content="${url}" />`;
  out += `\n  <meta property="og:image" content="${esc(OG_IMAGE)}" />`;
  out += `\n  <meta property="og:image:width" content="1200" />`;
  out += `\n  <meta property="og:image:height" content="630" />`;
  out += `\n  <meta property="og:image:alt" content="${esc(OG_IMAGE_ALT)}" />`;
  out += `\n  <meta name="twitter:card" content="summary_large_image" />`;
  out += `\n  <meta name="twitter:title" content="${ogTitle}" />`;
  out += `\n  <meta name="twitter:description" content="${desc}" />`;
  out += `\n  <meta name="twitter:image" content="${esc(OG_IMAGE)}" />`;
  return out;
}

function footerHtml(inner = '') {
  const siteLinks = [
    ['Library', '/library'],
    ['Graph', '/graph'],
    ['Science', '/science'],
    ['Mission', '/mission'],
    ['Credits', '/credits'],
  ].map(([label, href]) => `<a href="${href}">${label}</a>`).join('<span class="footer-sep" aria-hidden="true">·</span>');
  if (!inner) {
    return `<span>The Open Curriculum</span>\n      <span class="footer-nav">${siteLinks}</span>`;
  }
  return `${inner}\n      <span class="footer-nav">${siteLinks}</span>`;
}

const guideHref = (b) => `/readings/${b.slug}`;
const trackHref = (t) => (t.id === FEYNMAN_TRACK ? '/science' : `/tracks/${t.id}`);

function chapterCodeAndTitle(b) {
  const parsed = parseFeynmanChapter(b.slug);
  if (!parsed) return { code: '', title: b.title };
  const code = `${parsed.roman}-${parsed.num}`;
  const stripped = b.title.replace(new RegExp(`^${code}\\s*:\\s*`, 'i'), '');
  return { code, title: stripped || b.title };
}

function bookSearchMeta(b) {
  const trackNames = (b.tracks || []).map((id) => {
    const t = trackById.get(id);
    if (!t) return '';
    if (id === FEYNMAN_TRACK) return 'Science Feynman Lectures';
    return `${t.label} ${t.name}`;
  }).filter(Boolean).join(' ');
  const topicNames = (b.topics || []).map((id) => (topicById.get(id) || {}).name || id).join(' ');
  return { trackNames, topicNames };
}

function bookItem(b) {
  const meta = bookSearchMeta(b);
  const call = b.callNo ? `<span class="call-no">${esc(b.callNo)}</span>` : '';
  const attrs = ` data-title="${esc(b.title)}" data-author="${esc(b.author)}" data-track-names="${esc(meta.trackNames)}" data-topics="${esc(meta.topicNames)}"${b.callNo ? ` data-call-no="${esc(b.callNo)}"` : ''}`;
  const inner = `${call}<span class="title">${esc(b.title)}</span><span class="who">${esc(b.author)}</span>`;
  return isPublished(b)
    ? `<li${attrs}><a href="${guideHref(b)}" data-reading-slug="${esc(b.slug)}">${inner}</a></li>`
    : `<li${attrs}><span class="row">${inner}</span></li>`;
}

function estimateReadMinutes(src) {
  const words = String(src).replace(/[#*[\]()`_>-]/g, ' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

function wrapLimitsSection(html) {
  const re = /<h2 id="(limits|where-it-falls-short)">/i;
  const match = html.match(re);
  if (!match) return html;
  const start = match.index;
  const afterOpen = html.indexOf('>', start) + 1;
  const nextH2 = html.indexOf('<h2 ', afterOpen);
  const end = nextH2 === -1 ? html.length : nextH2;
  const section = html.slice(start, end);
  const wrapped = `<section class="guide-limits"><div class="guide-limits-kicker">// WHERE THE ARGUMENT BREAKS</div>\n${section}</section>`;
  return html.slice(0, start) + wrapped + html.slice(end);
}

function publishedSlugsInTrack(trackId) {
  return booksInTrack(trackId).filter(isPublished).map((b) => b.slug);
}

function tagReadingLinks(html) {
  return html.replace(/href="readings\/([a-z0-9-]+)\.html"/g, 'href="readings/$1.html" data-reading-slug="$1"');
}

const PROGRESS_SCRIPT = `\n  <script src="${assetHref('progress.js')}" defer></script>`;
const PROGRESS_SCRIPT_NESTED = `\n  <script src="${assetHref('progress.js', '../')}" defer></script>`;

const bookNavOverrides = new Map([
  ['feynman-lectures-1', { next: 'feynman-i-01' }],
  ['feynman-lectures-2', { prev: 'feynman-lectures-1', next: 'feynman-ii-01' }],
  ['feynman-lectures-3', { prev: 'feynman-lectures-2', next: 'feynman-iii-01' }],
  ['feynman-i-01', { prev: 'feynman-lectures-1' }],
]);

function readingNeighbors(b) {
  const primary = trackById.get(b.tracks[0]);
  const isFeynmanChapter = !!parseFeynmanChapter(b.slug);
  const list = (isFeynmanChapter ? feynmanChapters : booksInTrack(primary.id)).filter(isPublished);
  const idx = list.findIndex((x) => x.slug === b.slug);
  let prev = idx > 0 ? list[idx - 1] : null;
  let next = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;
  const ov = bookNavOverrides.get(b.slug);
  if (ov) {
    if ('prev' in ov) prev = ov.prev ? bookBySlug.get(ov.prev) : null;
    if ('next' in ov) next = ov.next ? bookBySlug.get(ov.next) : null;
  }
  return { prev, next, primary };
}

function readToggle(slug) {
  return `<button type="button" class="read-toggle" data-reading-slug="${esc(slug)}" aria-pressed="false">Mark read</button>`;
}

function trackCloth(trackId) {
  if (SPINE_CLOTH_BY_TRACK[trackId]) return SPINE_CLOTH_BY_TRACK[trackId];
  if (trackId === FEYNMAN_TRACK) return { fill: '#1f2f4d', border: '#385385' };
  return { fill: '#272624', border: '#3f3d3a' };
}

function trackSwatchHtml(cloth) {
  return `<span class="track-swatch" style="background:${cloth.fill};border-color:${cloth.border}" aria-hidden="true"></span>`;
}

function guideDossierBar(b, minutes) {
  const call = b.callNo || '—';
  const shelf = b.shelfLabel || '—';
  const level = Number.isInteger(b.level) ? `LEVEL ${b.level}` : 'LEVEL —';
  const cloth = trackCloth(b.tracks[0]);
  // Keep label and value in separate spans: .guide-dossier-item is inline-flex and
  // collapses whitespace-only text nodes, which was rendering as "CALL NO.PWR-08".
  return `<div class="guide-dossier" style="--track-fill:${cloth.fill};--track-border:${cloth.border}">
      <div class="guide-dossier-meta" aria-label="Catalog">
        <span class="guide-dossier-item"><span class="guide-dossier-key">CALL NO.</span><span class="guide-dossier-val">${esc(call)}</span></span>
        <span class="guide-dossier-item">${esc(shelf)}</span>
        <span class="guide-dossier-item">${esc(level)}</span>
        <span class="guide-dossier-item">~${minutes} MIN READ</span>
      </div>
      ${readToggle(b.slug)}
    </div>`;
}

function guideNavHtml(prev, next) {
  const prevCell = prev
    ? `<div class="guide-nav-cell guide-nav-prev"><span class="guide-nav-kicker">← Previous</span><a href="${guideHref(prev)}">${esc(prev.title)}</a></div>`
    : '<div class="guide-nav-cell guide-nav-prev"></div>';
  const nextCell = next
    ? `<div class="guide-nav-cell guide-nav-next"><span class="guide-nav-kicker">Next →</span><a href="${guideHref(next)}">${esc(next.title)}</a></div>`
    : '<div class="guide-nav-cell guide-nav-next"></div>';
  return `
    <nav class="guide-nav" aria-label="Continue reading">
      <div class="guide-nav-grid">
${prevCell}
${nextCell}
      </div>
    </nav>`;
}

const NAV = [
  ['library', 'Library', '/library'],
  ['graph', 'Graph', '/graph'],
  ['science', 'Science', '/science'],
  ['mission', 'Mission', '/mission'],
];

function layout({
  title,
  body,
  prefix = '',
  active = '',
  head = '',
  footer = '',
  description = '',
  canonicalPath,
  ogType = 'website',
  noindex = false,
}) {
  const nav = NAV.map(([id, label, href]) => {
    const isActive = id === active;
    const attrs = isActive ? ' class="active" aria-current="page"' : '';
    return `        <a${attrs} href="${href}">${label}</a>`;
  }).join('\n');
  const seoHead = seoMeta({ title, description, canonicalPath, ogType, noindex });
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <link rel="icon" type="image/svg+xml" href="${prefix}favicon.svg" />
  <link rel="apple-touch-icon" href="${prefix}favicon.svg" />
  <title>${esc(title)}</title>${seoHead}
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@600;700;800&family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Serif:ital,wght@0,400;0,600;0,700;1,400&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="${assetHref('styles.css', prefix)}" />${head}
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to content</a>
  <header class="site">
    <div class="wrap">
      <a class="brand" href="/"><img class="brand-mark" src="${prefix}favicon.svg" alt="" />The Open Curriculum</a>
      <nav>
${nav}
        <button type="button" class="nav-search-btn" aria-label="Search curriculum (Command+K)" data-search-index="${esc(`${prefix}${searchIndexName}`)}">
          <span class="nav-search-copy"><span class="nav-search-label">SEARCH</span> <kbd class="nav-search-kbd">⌘K</kbd></span>
          <svg class="nav-search-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <circle cx="6.5" cy="6.5" r="4.25" fill="none" stroke="currentColor" stroke-width="1.4" />
            <path d="M9.85 9.85 L13.4 13.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="square" />
          </svg>
        </button>
      </nav>
    </div>
  </header>

  <main id="main-content">
${body.trim()}
  </main>

  <footer class="site">
    <div class="wrap">
      ${footerHtml(footer)}
    </div>
  </footer>
  <script src="${assetHref('search.js', prefix)}" defer></script>
  <script defer src="/_vercel/insights/script.js"></script>
</body>
</html>
`;
}

const pages = new Map();

function flagshipBook(trackId) {
  return booksInTrack(trackId)
    .filter((b) => isPublished(b) && !VOLUME_OVERVIEW_SLUGS.has(b.slug))
    .sort(byLevel)[0] || null;
}

function shortTrackName(t) {
  return t.name.replace(/^The\s+/i, '');
}

function bookOwnBlurb(b) {
  const own = b.blurb || b.description || b.thesis;
  if (own) return truncateDescription(String(own), 140);
  return guideThesisExcerpt(b);
}

function guideThesisExcerpt(b) {
  if (!b.hasGuide) return truncateDescription(b.title, 140);
  const src = read(b.guidePath);
  const tracksOf = b.tracks.map((id) => trackById.get(id)).filter(Boolean);
  const fiction = tracksOf.some((t) => t.guide === 'fiction');
  const leadHeading = fiction ? 'Premise' : 'Thesis';
  const blocks = src.replace(/\r/g, '').trim().split(/\n\s*\n/);
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (!block.startsWith(`## ${leadHeading}`)) continue;
    const lines = block.split('\n').slice(1).filter((l) => l.trim() && !l.startsWith('- '));
    if (lines.length) return truncateDescription(stripMdHeading(lines.join(' ')), 140);
    // Guides keep the heading and the thesis paragraph in separate blocks.
    for (let j = i + 1; j < blocks.length; j++) {
      if (blocks[j].startsWith('## ') || blocks[j].startsWith('- ')) break;
      const text = stripMdHeading(blocks[j].replace(/\n/g, ' '));
      if (text) return truncateDescription(text, 140);
    }
  }
  for (const block of blocks) {
    if (block.startsWith('## ') || block.startsWith('- ')) continue;
    const text = stripMdHeading(block.replace(/\n/g, ' '));
    if (text) return truncateDescription(text, 140);
  }
  return truncateDescription(b.title, 140);
}

function schematicNode(t, { start = false, href, starterTitle, countLabel, name } = {}) {
  const count = countLabel != null
    ? countLabel
    : `${booksInTrack(t.id).filter((b) => !VOLUME_OVERVIEW_SLUGS.has(b.slug)).length} BOOKS`;
  const starter = starterTitle || (flagshipBook(t.id)?.title || '');
  const link = href || `/library?track=${encodeURIComponent(t.id)}`;
  const nodeName = name || shortTrackName(t);
  const startBadge = start ? '<span class="schematic-start">START</span>' : '';
  return `          <a class="schematic-node" href="${link}" data-schematic-node data-label="${esc(t.shelfLabel)} // ${esc(nodeName)}" data-starter="${esc(starter)}">
            ${startBadge}
            <span class="schematic-shelf">${esc(t.shelfLabel)}</span>
            <span class="schematic-name">${esc(nodeName)}</span>
            <span class="schematic-count">${esc(count)}</span>
          </a>`;
}

const feynmanTrack = trackById.get(FEYNMAN_TRACK);
const curriculumSchematic = `<div class="curriculum-map" data-curriculum-map>
        <div class="schematic-blueprint" aria-label="Curriculum progression schematic">
${SCHEMATIC_ACTS.map((act) => {
  const nodes = act.trackIds.map((id, idx) => {
    const t = trackById.get(id);
    if (!t) { errors.push(`schematic: unknown track "${id}"`); return ''; }
    const isStart = act === SCHEMATIC_ACTS[0] && idx === 0;
    return schematicNode(t, { start: isStart });
  }).filter(Boolean).join('\n');
  return `          <div class="schematic-tier">
            <p class="schematic-tier-kicker">${esc(act.kicker)}</p>
            <div class="schematic-tier-nodes">
${nodes}
            </div>
          </div>`;
}).join('\n')}
          <div class="schematic-tier schematic-tier-parallel">
            <p class="schematic-tier-kicker">PARALLEL SCIENCE</p>
            <div class="schematic-tier-nodes">
${schematicNode(feynmanTrack, {
  href: '/science',
  starterTitle: 'Feynman Physics · OpenStax Biology',
  countLabel: `${feynmanChapters.length} PHYSICS`,
  name: 'Feynman Physics',
})}
          <a class="schematic-node" href="/science#biology" data-schematic-node data-label="SCIENCE // OPENSTAX BIOLOGY" data-starter="OpenStax Biology 2e">
            <span class="schematic-shelf">SHELF BIO</span>
            <span class="schematic-name">OpenStax Biology</span>
            <span class="schematic-count">${biologyChapters.length} BIOLOGY</span>
          </a>
            </div>
          </div>
        </div>
        <div class="schematic-readout" data-schematic-readout data-default="HOVER A NODE // START WITH A LEVEL-1 BOOK">HOVER A NODE // START WITH A LEVEL-1 BOOK</div>
      </div>`;

// Track-keyed archival book-cloth fills + matching spine borders.
// IDs match data/curriculum.json (no "the-" prefix; no "world" track).
const SPINE_CLOTH_BY_TRACK = {
  thinking: { fill: '#1f2f4d', border: '#385385' }, // cobalt
  body: { fill: '#1f3627', border: '#365e44' }, // forest moss
  self: { fill: '#32223b', border: '#563b66' }, // aubergine
  investing: { fill: '#2b3620', border: '#4b5e38' }, // burnished olive
  trading: { fill: '#1d363b', border: '#325c64' }, // slate teal
  companies: { fill: '#3f301c', border: '#6b5230' }, // warm ochre
  power: { fill: '#422024', border: '#70363d' }, // oxblood
  history: { fill: '#3d2820', border: '#694538' }, // terracotta umber
  literature: { fill: '#252642', border: '#404270' }, // steel indigo
};

for (const id of SHELF_ORDER) {
  if (!SPINE_CLOTH_BY_TRACK[id]) errors.push(`spine cloth: missing track color for "${id}"`);
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < String(s).length; i++) {
    h ^= String(s).charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function spineShortTitle(title) {
  let t = String(title)
    .replace(/^The\s+/i, '')
    .replace(/^A\s+/i, '')
    .replace(/^An\s+/i, '')
    .trim();
  if (t.length <= 28) return t.toUpperCase();
  const cut = t.slice(0, 28);
  const last = cut.lastIndexOf(' ');
  return `${(last > 10 ? cut.slice(0, last) : cut).trimEnd().toUpperCase()}`;
}

function spineBookMarkup(b, t) {
  const h = hashStr(b.slug);
  const height = 135 + (h % 56); // 135–190
  const width = 26 + ((h >>> 8) % 4); // 26–29
  const cloth = SPINE_CLOTH_BY_TRACK[t.id] || { fill: '#272624', border: '#3f3d3a' };
  const short = spineShortTitle(b.title);
  const trackName = String(t.name).toUpperCase();
  const href = isPublished(b) ? guideHref(b) : '/library';
  return `            <a class="arch-spine" href="${esc(href)}" data-spine-book data-track="${esc(trackName)}" data-title="${esc(String(b.title).toUpperCase())}" data-author="${esc(String(b.author).toUpperCase())}" style="--spine-h:${height}px;--spine-w:${width}px;--spine-cloth:${cloth.fill};--spine-border:${cloth.border}" title="${esc(b.title)} — ${esc(b.author)}">
              <span class="arch-spine-title">${esc(short)}</span>
            </a>`;
}

function shelfLegendMarkup(trackIds) {
  return trackIds.map((id) => {
    const t = trackById.get(id);
    const cloth = SPINE_CLOTH_BY_TRACK[id];
    if (!t || !cloth) return '';
    const label = shortTrackName(t).toUpperCase();
    return `<span class="arch-shelf-legend-item"><span class="arch-shelf-swatch" style="background:${cloth.fill};border-color:${cloth.border}" aria-hidden="true"></span>${esc(label)}</span>`;
  }).filter(Boolean).join('<span class="arch-shelf-legend-sep" aria-hidden="true">·</span>');
}

const BOOKCASE_SHELVES = SCHEMATIC_ACTS.map((act, actIdx) => {
  const shelfBooks = act.trackIds.flatMap((id) => {
    const t = trackById.get(id);
    if (!t) return [];
    return booksInTrack(id)
      .filter((b) => !VOLUME_OVERVIEW_SLUGS.has(b.slug) && b.tracks[0] === id)
      .map((b) => ({ b, t }));
  });
  const roman = ROMAN[actIdx] || String(actIdx + 1);
  const label = act.kicker.replace(/^\d+\s+/, '');
  return {
    label: `SHELF ${roman} // ${label}`,
    trackIds: act.trackIds,
    books: shelfBooks,
  };
});

const spineWallBookCount = BOOKCASE_SHELVES.reduce((n, s) => n + s.books.length, 0);
if (spineWallBookCount !== coreBooks.length) {
  warnings.push(`spine wall: ${spineWallBookCount} spines vs ${coreBooks.length} core books`);
}

const architecturalBookshelf = `<div class="arch-bookcase" data-spine-wall>
        <div class="arch-bookcase-frame">
${BOOKCASE_SHELVES.map((shelf) => `          <div class="arch-shelf">
            <div class="arch-shelf-rail">
              <div class="arch-shelf-rail-top">
                <span class="arch-shelf-label">${esc(shelf.label)}</span>
                <span class="arch-shelf-count">${shelf.books.length} VOLUMES</span>
              </div>
              <div class="arch-shelf-legend" aria-label="Track colors">${shelfLegendMarkup(shelf.trackIds)}</div>
            </div>
            <div class="bookcase-shelf" data-bookcase-shelf>
              <div class="arch-shelf-row" role="list">
${shelf.books.map(({ b, t }) => spineBookMarkup(b, t)).join('\n')}
              </div>
            </div>
            <div class="arch-shelf-plank" aria-hidden="true"></div>
          </div>`).join('\n')}
        </div>
        <div class="arch-bookcase-readout" data-spine-readout aria-live="polite">
          <span data-spine-readout-text data-default="HOVER A SPINE // ${spineWallBookCount} BOOKS">HOVER A SPINE // ${spineWallBookCount} BOOKS</span>
          <a class="arch-bookcase-open" data-spine-readout-open hidden>Open guide →</a>
        </div>
      </div>`;

// ---------- knowledge graph (build-time) ----------

function parseGuideRefs(src) {
  const slugs = new Set();
  for (const m of String(src).matchAll(/\[\[([a-z0-9-]+)\]\]/g)) slugs.add(m[1]);
  for (const m of String(src).matchAll(/\/readings\/([a-z0-9-]+)/g)) slugs.add(m[1]);
  return slugs;
}

const graphCoreBooks = coreBooks.filter((b) => b.tracks[0] !== FEYNMAN_TRACK);
const graphNodeIds = new Set(graphCoreBooks.map((b) => b.slug));
const FEYNMAN_HUB_ID = 'feynman-hub';
graphNodeIds.add(FEYNMAN_HUB_ID);

const refEdgeKeys = new Set();
const refEdges = [];
for (const b of graphCoreBooks) {
  if (!b.hasGuide) continue;
  const refs = parseGuideRefs(read(b.guidePath));
  for (const to of refs) {
    if (to === b.slug) continue;
    if (!graphNodeIds.has(to)) continue;
    const key = [b.slug, to].sort().join('|');
    if (refEdgeKeys.has(key)) continue;
    refEdgeKeys.add(key);
    refEdges.push({ source: b.slug, target: to, kind: 'ref' });
  }
}
const edgeCount = refEdges.length;

const seqEdges = [];
for (const t of bookTracks) {
  const list = booksInTrack(t.id)
    .filter((b) => !VOLUME_OVERVIEW_SLUGS.has(b.slug) && b.tracks[0] === t.id && graphNodeIds.has(b.slug));
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i].slug;
    const c = list[i + 1].slug;
    const key = [a, c].sort().join('|');
    if (refEdgeKeys.has(key)) continue;
    seqEdges.push({ source: a, target: c, kind: 'seq' });
  }
}

const PHYSICS_CORE_SLUGS = new Set(['hawking-brief-history', 'laughlin-different-universe']);

// Soft links from science-adjacent books into the Feynman hub.
for (const b of graphCoreBooks) {
  if (!b.hasGuide) continue;
  const refs = parseGuideRefs(read(b.guidePath));
  let citesFeynman = false;
  for (const to of refs) {
    const other = bookBySlug.get(to);
    if (other && other.tracks.includes(FEYNMAN_TRACK)) { citesFeynman = true; break; }
  }
  if (citesFeynman || PHYSICS_CORE_SLUGS.has(b.slug)) {
    const key = [b.slug, FEYNMAN_HUB_ID].sort().join('|');
    if (!refEdgeKeys.has(key)) {
      refEdgeKeys.add(key);
      refEdges.push({ source: b.slug, target: FEYNMAN_HUB_ID, kind: 'ref' });
    }
  }
}

const CLUSTER_LAYOUT = {
  thinking: { x: 180, y: 120 },
  body: { x: 420, y: 100 },
  self: { x: 660, y: 120 },
  investing: { x: 140, y: 320 },
  trading: { x: 340, y: 340 },
  companies: { x: 560, y: 340 },
  power: { x: 180, y: 540 },
  history: { x: 420, y: 560 },
  literature: { x: 660, y: 540 },
  feynman: { x: 860, y: 340 },
};

function placeCluster(cx, cy, count, radius) {
  const pts = [];
  if (count <= 1) return [{ x: cx, y: cy }];
  for (let i = 0; i < count; i++) {
    const ang = -Math.PI / 2 + (i / count) * Math.PI * 2;
    const r = radius * (0.55 + (i % 3) * 0.18);
    pts.push({ x: cx + Math.cos(ang) * r, y: cy + Math.sin(ang) * r });
  }
  return pts;
}

const graphNodes = [];
const graphLabels = [];
for (const t of shelvesByRank) {
  const list = booksInTrack(t.id)
    .filter((b) => !VOLUME_OVERVIEW_SLUGS.has(b.slug) && b.tracks[0] === t.id);
  const center = CLUSTER_LAYOUT[t.id] || { x: 400, y: 300 };
  const pts = placeCluster(center.x, center.y, list.length, 28 + list.length * 3.2);
  graphLabels.push({
    text: t.code,
    code: t.code,
    x: center.x,
    y: center.y - (38 + list.length * 2.2),
  });
  list.forEach((b, i) => {
    const p = pts[i] || center;
    const cloth = SPINE_CLOTH_BY_TRACK[t.id] || { fill: '#f4f4f2', border: '#3f3d3a' };
    graphNodes.push({
      id: b.slug,
      title: b.title,
      author: b.author,
      callNo: b.callNo || '',
      code: t.code,
      shelf: t.shelfLabel,
      trackId: t.id,
      fill: cloth.fill,
      border: cloth.border,
      href: isPublished(b) ? guideHref(b) : '/library',
      blurb: bookOwnBlurb(b),
      thesis: bookOwnBlurb(b),
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
    });
  });
}
const feyCenter = CLUSTER_LAYOUT.feynman;
graphLabels.push({ text: 'FEY', code: 'FEY', x: feyCenter.x, y: feyCenter.y - 36 });
graphNodes.push({
  id: FEYNMAN_HUB_ID,
  title: 'Feynman Lectures',
  author: 'Richard P. Feynman',
  callNo: 'FEY',
  code: 'FEY',
  shelf: 'SHELF FEY',
  trackId: FEYNMAN_TRACK,
  fill: '#1f2f4d',
  border: '#385385',
  href: '/science',
  blurb: 'Chapter-by-chapter guides to the complete Feynman Lectures on Physics—Caltech’s free edition.',
  thesis: 'Chapter-by-chapter guides to the complete Feynman Lectures on Physics—Caltech’s free edition.',
  hub: true,
  x: feyCenter.x,
  y: feyCenter.y,
});

// edgeCount is the curated cross-reference count before hub soft-links appended above.
const curatedEdgeCount = edgeCount;
const graphData = {
  nodes: graphNodes,
  edges: [...refEdges, ...seqEdges],
  labels: graphLabels,
  edgeCount: curatedEdgeCount,
};

function libraryShelfBar() {
  const spines = [
    ...shelvesByRank.map((t) => {
      const count = booksInTrack(t.id).filter((b) => !VOLUME_OVERVIEW_SLUGS.has(b.slug)).length;
      const cloth = SPINE_CLOTH_BY_TRACK[t.id] || { fill: '#272624', border: '#3f3d3a' };
      return { id: t.id, code: t.code, shelfIndex: t.shelfIndex, shelfLabel: t.shelfLabel, count, fill: cloth.fill, border: cloth.border };
    }),
    {
      id: FEYNMAN_TRACK,
      code: 'FEY',
      shelfIndex: 'FEY',
      shelfLabel: 'SHELF FEY',
      count: feynmanChapters.length,
      fill: '#1f2f4d',
      border: '#385385',
    },
  ];
  return `<div class="shelf-bar" aria-label="Browse by shelf" data-shelf-bar>
${spines.map((s, i) => {
    const h = 72 + ((i * 17) % 36);
    return `        <button type="button" class="shelf-spine" data-track="${esc(s.id)}" style="--spine-h:${h}px;--spine-cloth:${s.fill};--spine-border:${s.border}" aria-pressed="false" title="${esc(s.shelfLabel)}">
          <span class="shelf-spine-code">${esc(s.shelfIndex)}</span>
          <span class="shelf-spine-count">${s.count}</span>
        </button>`;
  }).join('\n')}
      </div>`;
}

function splitAuthors(field) {
  const parts = field.replace(/\s*\(ed\.[^)]*\)/g, '').split(/,\s*|\s+and\s+|\s+with\s+|\s*&\s*/).map((p) => p.trim()).filter(Boolean);
  return parts.map((p, i) => {
    if (!/\s/.test(p) && parts.length > 1 && i < parts.length - 1) {
      const surname = parts[parts.length - 1].split(/\s+/).pop();
      return `${p} ${surname}`;
    }
    return p;
  });
}

const authorData = JSON.parse(read('data/authors.json')).authors;
const authors = [];
const authorByName = new Map();
for (const t of tracks) {
  for (const b of booksInTrack(t.id)) {
    for (const name of splitAuthors(b.author)) {
      if (!authorByName.has(name)) {
        const a = { name, books: [] };
        authorByName.set(name, a);
        authors.push(a);
      }
      const a = authorByName.get(name);
      if (!a.books.includes(b)) a.books.push(b);
    }
  }
}
for (const a of authors) {
  const d = authorData[a.name] || {};
  a.quoteBook = d.quoteBook || null;
  if (a.quoteBook) {
    const qb = books.find((x) => x.slug === a.quoteBook);
    if (!qb) errors.push(`data/authors.json: ${a.name}: quoteBook "${a.quoteBook}" is not a book`);
    else if (!a.books.includes(qb)) errors.push(`data/authors.json: ${a.name}: quoteBook "${a.quoteBook}" is not one of their books`);
    a.guide = qb && isPublished(qb) ? qb : null;
  } else {
    a.guide = a.books.find(isPublished) || null;
  }
  a.portrait = d.portrait || null;
  a.credit = d.credit || null;
  a.quote = d.quote || null;
  a.quoteSource = d.quoteSource || null;
  if (a.portrait) {
    if (!fs.existsSync(path.join(ROOT, a.portrait))) errors.push(`data/authors.json: ${a.name}: ${a.portrait} does not exist`);
    const c = a.credit;
    if (c) for (const k of ['creator', 'license', 'licenseUrl', 'source']) if (!c[k]) errors.push(`data/authors.json: ${a.name}: credit needs ${k}`);
  }
}
const hiddenAuthors = new Set(allBooks.filter((b) => b.hidden).flatMap((b) => splitAuthors(b.author)));
for (const name of Object.keys(authorData)) {
  if (!authorByName.has(name) && !hiddenAuthors.has(name)) warnings.push(`data/authors.json: "${name}" is not an author of any book`);
}

function initials(name) {
  const words = name.split(/\s+/).filter((w) => /^\p{Lu}/u.test(w));
  if (words.length === 0) return name[0].toUpperCase();
  return words.length === 1 ? words[0][0] : words[0][0] + words[words.length - 1][0];
}

function authorDomain(a) {
  const trackId = a.books[0] && a.books[0].tracks[0];
  const t = trackById.get(trackId);
  return t ? t.domain : 'ARCHIVE';
}

function authorItem(a, prefix, copy) {
  const face = a.portrait
    ? `<img src="${prefix}${a.portrait}" alt="" width="173" height="173" loading="lazy" decoding="async" />`
    : `<span class="initials" aria-hidden="true">${esc(initials(a.name))}</span>`;
  const quote = a.quote
    ? `<span class="quote"><q>${esc(a.quote)}</q>${a.quoteSource ? `<cite>${esc(a.quoteSource)}</cite>` : ''}</span>`
    : '';
  const label = `<span class="name">${esc(a.name.toUpperCase())} // ${esc(authorDomain(a))}</span>`;
  const inner = `${quote}${face}${label}`;
  if (!a.guide) return `<li class="author">${inner}</li>`;
  return `<li class="author"><a href="${guideHref(a.guide)}"${copy ? ' tabindex="-1"' : ''}>${inner}</a></li>`;
}

const shownAuthors = (() => {
  const withPortrait = authors.filter((a) => a.portrait);
  const trackOf = (a) => a.books[0].tracks[0];
  const groups = new Map();
  for (const a of withPortrait) {
    if (!groups.has(trackOf(a))) groups.set(trackOf(a), []);
    groups.get(trackOf(a)).push(a);
  }
  const order = tracks.map((t) => t.id);
  const placed = [...groups.entries()].flatMap(([id, list]) =>
    list.map((a, i) => ({ a, pos: (i + 0.5) / list.length, rank: order.indexOf(id) })));
  placed.sort((x, y) => x.pos - y.pos || x.rank - y.rank);
  const mixed = placed.map((p) => p.a);
  const n = mixed.length;
  const clash = (i) => trackOf(mixed[i]) === trackOf(mixed[(i + 1) % n]);
  const fits = (k, i) => [-1, 1].every((d) => {
    const nb = (k + d + n) % n;
    return nb === i || trackOf(mixed[nb]) !== trackOf(mixed[i]);
  });
  for (let i = 0; i < n && n > 2; i++) {
    if (!clash(i)) continue;
    const b = (i + 1) % n;
    for (let k = 0; k < n; k++) {
      if (k === i || k === b) continue;
      if (trackOf(mixed[k]) === trackOf(mixed[b])) continue;
      [mixed[b], mixed[k]] = [mixed[k], mixed[b]];
      if (fits(b, b) && fits(k, k)) break;
      [mixed[b], mixed[k]] = [mixed[k], mixed[b]];
    }
  }
  return mixed;
})();
const vars = {
  curriculum_schematic: curriculumSchematic,
  architectural_bookshelf: architecturalBookshelf,
  track_count: String(bookTracks.length),
  book_count: String(coreBooks.length),
  guide_count: String(books.filter(isPublished).length),
  feynman_count: String(feynmanChapters.length),
  biology_count: String(biologyChapters.length),
  edge_count: String(graphData.edgeCount),
};
const fill = (s) => s.replace(/\{\{(\w+)\}\}/g, (m, k) => {
  if (!(k in vars)) { errors.push(`unknown placeholder ${m}`); return m; }
  return vars[k];
});

function stripGuideForSearch(src) {
  return String(src)
    .replace(/\r/g, '')
    .replace(/\[\[([a-z0-9-]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([a-z0-9-]+)\]\]/g, (_, slug) => (bookBySlug.get(slug)?.title || slug.replace(/-/g, ' ')))
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/`+/g, '')
    .replace(/[*#_>`]/g, '')
    .replace(/\[|\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function searchIndexItem({ kind, title, author, track, fill, border, href, text }) {
  return { kind, title, author, track, fill, border, href, text };
}

const searchIndexItems = [];
for (const b of coreBooks.filter(isPublished)) {
  const track = trackById.get(b.tracks[0]);
  const cloth = SPINE_CLOTH_BY_TRACK[b.tracks[0]] || { fill: '#272624', border: '#3f3d3a' };
  searchIndexItems.push(searchIndexItem({
    kind: 'BOOK',
    title: b.title,
    author: b.author,
    track: track ? track.name : '',
    fill: cloth.fill,
    border: cloth.border,
    href: guideHref(b),
    text: b.hasGuide ? stripGuideForSearch(read(b.guidePath)) : '',
  }));
}
const physicsBooks = [
  ...books.filter((b) => VOLUME_OVERVIEW_SLUGS.has(b.slug) && isPublished(b)),
  ...feynmanChapters.filter(isPublished),
];
for (const b of physicsBooks) {
  searchIndexItems.push(searchIndexItem({
    kind: 'PHYSICS',
    title: b.title,
    author: 'Richard P. Feynman',
    track: 'Physics',
    fill: '#1f2f4d',
    border: '#385385',
    href: guideHref(b),
    text: b.hasGuide ? stripGuideForSearch(read(b.guidePath)) : '',
  }));
}
const biologyUnitByNumber = new Map(biologyUnits.map((u) => [u.number, u]));
for (const ch of biologyChapters) {
  const unit = biologyUnitByNumber.get(ch.unit);
  const unitName = unit ? unit.title : `Unit ${ch.unit}`;
  searchIndexItems.push(searchIndexItem({
    kind: 'BIOLOGY',
    title: ch.title,
    author: 'OpenStax Biology 2e',
    track: unitName,
    fill: '#1f3627',
    border: '#365e44',
    href: '/science#biology',
    text: `${ch.title} ${unitName} ${ch.takeaway}`.replace(/\s+/g, ' ').trim(),
  }));
}
const searchKindCounts = searchIndexItems.reduce((acc, item) => {
  acc[item.kind] = (acc[item.kind] || 0) + 1;
  return acc;
}, {});
if (searchIndexItems.length !== 267) errors.push(`search index: expected 267 items, found ${searchIndexItems.length}`);
if ((searchKindCounts.BOOK || 0) !== 102) errors.push(`search index: expected 102 BOOK items, found ${searchKindCounts.BOOK || 0}`);
if ((searchKindCounts.PHYSICS || 0) !== 118) errors.push(`search index: expected 118 PHYSICS items, found ${searchKindCounts.PHYSICS || 0}`);
if ((searchKindCounts.BIOLOGY || 0) !== 47) errors.push(`search index: expected 47 BIOLOGY items, found ${searchKindCounts.BIOLOGY || 0}`);
for (const item of searchIndexItems) {
  if (!item.text) errors.push(`search index: empty text for ${item.kind} "${item.title}"`);
  if (/\[\[|#|\*|`/.test(item.text)) errors.push(`search index: leftover markdown in "${item.title}"`);
}

const searchIndexJson = Buffer.from(JSON.stringify(searchIndexItems));
const searchIndexName = `search-index.${contentHash(searchIndexJson)}.json`;

const pathsManifest = {
  paths: readingPaths.map((p) => ({
    slug: p.slug,
    number: p.number,
    title: p.title,
    steps: (p.steps || []).map((s) => s.slug),
  })),
};
const pathsManifestJson = Buffer.from(JSON.stringify(pathsManifest));
const pathsManifestName = `paths-data.${contentHash(pathsManifestJson)}.json`;

const scienceReadingSlugs = books.filter((b) => isPublished(b) && /^feynman-/.test(b.slug)).map((b) => b.slug).join(',');

const HOME_SCRIPTS = `
  <script src="${assetHref('spine-wall.js')}" defer></script>
  <script src="${assetHref('curriculum-map.js')}" defer></script>`;

const STATIC_PAGES = [
  { src: 'index.html', title: `${SITE} — The establishment syllabus is broken`, active: 'home',
    head: HOME_SCRIPTS,
    description: `${coreBooks.length} primary books, ${feynmanChapters.length} Feynman Lectures, and ${biologyChapters.length} OpenStax Biology chapters—free, self-directed, zero fluff.`,
    canonicalPath: '/' },
  { src: 'mission.html', title: `Mission — ${SITE}`, active: 'mission',
    description: 'The best education in the world is free. Nobody told you because no one profits from it. The age of waiting for a syllabus is over.',
    canonicalPath: '/mission' },
];
for (const p of STATIC_PAGES) {
  if (!fs.existsSync(path.join(ROOT, 'pages', p.src))) continue;
  let head = p.head || '';
  let body = fill(read(`pages/${p.src}`));
  if (p.src === 'index.html') head += PROGRESS_SCRIPT;
  pages.set(p.src, layout({
    title: p.title,
    active: p.active,
    head,
    body,
    description: p.description,
    canonicalPath: p.canonicalPath,
  }));
}

// ---------- knowledge graph page ----------

const GRAPH_FILTERS = ['ALL', ...bookTracks.map((t) => t.code), 'FEY'];
const GRAPH_CLOTH_BY_CODE = Object.fromEntries([
  ...bookTracks.map((t) => [t.code, SPINE_CLOTH_BY_TRACK[t.id]]),
  ['FEY', { fill: '#1f2f4d', border: '#385385' }],
]);
const graphFilterChips = GRAPH_FILTERS.map((code, i) => {
  const label = code === 'ALL' ? 'All' : code;
  const active = i === 0 ? ' is-active' : '';
  const pressed = i === 0 ? 'true' : 'false';
  const cloth = GRAPH_CLOTH_BY_CODE[code];
  const style = cloth ? ` style="--track-fill:${cloth.fill};--track-border:${cloth.border}"` : '';
  return `          <button type="button" class="filter-chip${active}" data-graph-filter="${code}" aria-pressed="${pressed}"${style}>${label}</button>`;
}).join('\n');

pages.set('graph.html', layout({
  title: `Knowledge Graph — ${SITE}`,
  active: 'graph',
  head: `\n  <script src="${assetHref('graph.js')}" defer></script>`,
  description: `${coreBooks.length} books and ${graphData.edgeCount} direct cross-references across ${bookTracks.length} tracks—click any node to trace ideas across disciplines or open its guide.`,
  canonicalPath: '/graph',
  body: `
  <div class="hero graph-hero">
    <div class="wrap">
      <p class="kicker">// KNOWLEDGE GRAPH</p>
      <h1>How the ideas connect.</h1>
      <p class="lede">${esc(String(coreBooks.length))} books · ${esc(String(graphData.edgeCount))} cross-refs · ${esc(String(bookTracks.length))} tracks</p>
    </div>
  </div>

  <section class="graph-section">
    <div class="wrap graph-shell" data-knowledge-graph>
      <div class="graph-toolbar">
        <div class="filter-chips graph-filters" role="group" aria-label="Filter by shelf">
${graphFilterChips}
        </div>
        <div class="graph-tools">
          <label class="sr-only" for="graph-search">Search books</label>
          <input id="graph-search" class="graph-search" type="search" placeholder="Search…" data-graph-search autocomplete="off" />
          <button type="button" class="btn ghost graph-tool-btn" data-graph-zoom-in aria-label="Zoom in">+</button>
          <button type="button" class="btn ghost graph-tool-btn" data-graph-zoom-out aria-label="Zoom out">−</button>
          <button type="button" class="btn ghost graph-tool-btn" data-graph-reset>Reset</button>
        </div>
      </div>
      <div class="graph-layout">
        <div class="graph-stage">
          <canvas class="graph-canvas" data-graph-canvas role="img" aria-label="Interactive knowledge graph of curriculum books"></canvas>
        </div>
        <aside class="graph-dossier" data-graph-dossier aria-live="polite" aria-hidden="true">
          <p class="graph-dossier-empty">Tap or click a node to open its dossier.</p>
        </aside>
      </div>
      <script type="application/json" id="graph-data">${JSON.stringify(graphData).replace(/</g, '\\u003c')}</script>
    </div>
  </section>`,
}));

// ---------- science curriculum (data-driven) ----------

function scienceChapterLink(b) {
  const { code, title } = chapterCodeAndTitle(b);
  const label = code ? `${code} ${title}` : b.title;
  if (isPublished(b)) return `<a href="${guideHref(b)}" data-reading-slug="${esc(b.slug)}">${esc(label)}</a>`;
  return `<span>${esc(label)}</span>`;
}

function scienceChapterRow(b) {
  const { code, title } = chapterCodeAndTitle(b);
  const inner = `<span class="chap-code">${esc(code)}</span><span class="chap-title">${esc(title)}</span>`;
  return isPublished(b)
    ? `<li><a href="${guideHref(b)}" data-reading-slug="${esc(b.slug)}">${inner}</a></li>`
    : `<li><span class="row">${inner}</span></li>`;
}

function scienceRouteList(route) {
  const items = (route.chapters || []).map((slug) => {
    const b = bookBySlug.get(slug);
    return b ? `<li>${scienceChapterLink(b)}</li>` : '';
  }).filter(Boolean).join('\n');
  return items;
}

const scienceJump = `<nav class="science-jump" aria-label="Physics on this page">
      <a href="#core">Core Path</a>
      <a href="#routes">Routes</a>
${(scienceRoutes.volumes || []).map((v) => `      <a href="#${v.id}">Vol. ${esc(v.roman)}</a>`).join('\n')}
    </nav>`;

const biologyJump = `<nav class="science-jump" aria-label="Biology on this page">
      <a href="#bio-core">Core Path</a>
      <a href="#bio-routes">Routes</a>
${biologyUnits.map((u) => `      <a href="#${esc(u.id)}">Unit ${esc(String(u.number))}</a>`).join('\n')}
    </nav>`;

const coreRoute = (scienceRoutes.routes || []).find((r) => r.id === 'core');
const otherRoutes = (scienceRoutes.routes || []).filter((r) => r.id !== 'core');

const scienceCore = coreRoute ? `
    <section class="science-core" id="core">
      <p class="science-band-kicker">${esc(coreRoute.kicker || 'Start here')}</p>
      <h2>${esc(coreRoute.name)} (${coreRoute.chapters.length} chapters)</h2>
      <p>${esc(coreRoute.blurb || '')}</p>
      <ul class="science-route-list">
${scienceRouteList(coreRoute)}
      </ul>
    </section>` : '';

const scienceOtherRoutes = `
    <section class="science-routes" id="routes">
      <h2>Study routes</h2>
${otherRoutes.map((route) => `      <details class="science-route">
        <summary><span class="science-band-kicker">${esc(route.kicker || 'Route')}</span> ${esc(route.name)} <span class="route-count">${route.chapters.length}</span></summary>
        <p>${esc(route.blurb || '')}</p>
        <ul class="science-route-list">
${scienceRouteList(route)}
        </ul>
      </details>`).join('\n')}
    </section>`;

const scienceVolumeCards = `<div class="science-volume-cards">
${(scienceRoutes.volumes || []).map((vol) => {
  const chapters = feynmanChapters.filter((b) => b.slug.startsWith(vol.slugPrefix));
  const overview = bookBySlug.get(vol.overview);
  const href = overview && isPublished(overview) ? guideHref(overview) : `#${vol.id}`;
  return `      <a class="science-volume-card" href="${href}">
        <span class="science-volume-card-kicker">Volume ${esc(vol.roman)}</span>
        <span class="science-volume-card-title">${esc(vol.title)}</span>
        <span class="science-volume-card-meta">${chapters.length} chapters</span>
      </a>`;
}).join('\n')}
    </div>`;

const scienceVolumes = (scienceRoutes.volumes || []).map((vol) => {
  const chapters = feynmanChapters.filter((b) => b.slug.startsWith(vol.slugPrefix));
  const overview = bookBySlug.get(vol.overview);
  const overviewLink = overview && isPublished(overview)
    ? `<a class="volume-overview-link" href="${guideHref(overview)}">Volume overview →</a>`
    : '';
  return `    <section class="science-volume" id="${vol.id}">
      <div class="science-volume-head">
        <h2>Volume ${esc(vol.roman)} — ${esc(vol.title)}</h2>
        ${overviewLink}
      </div>
      <p class="desc">${chapters.length} chapters</p>
      <ul class="science-chapters">
${chapters.map((b) => '        ' + scienceChapterRow(b)).join('\n')}
      </ul>
    </section>`;
}).join('\n\n');

function biologyChapterLink(ch) {
  return `<a href="${esc(ch.url)}" target="_blank" rel="noopener">${esc(String(ch.num) + ' ' + ch.title)}</a>`;
}

function biologyChapterRow(ch) {
  const routeIds = (biologyRoutesByChapter.get(ch.num) || []).join(' ');
  return `<li class="biology-chapter" data-bio-chapter data-bio-routes="${esc(routeIds)}">
          <a href="${esc(ch.url)}" target="_blank" rel="noopener">
            <span class="chap-code">${esc(String(ch.num).padStart(2, '0'))}</span>
            <span class="chap-body">
              <span class="chap-title">${esc(ch.title)}</span>
              <span class="chap-takeaway">${esc(ch.takeaway)}</span>
            </span>
          </a>
        </li>`;
}

const biologyCore = (biologyRoutes.routes || []).find((r) => r.id === 'core');
const biologyOtherRoutes = (biologyRoutes.routes || []).filter((r) => r.id !== 'core');

const biologyRoutePills = `<div class="filter-chips science-route-pills" data-biology-routes role="group" aria-label="Filter biology chapters by study route">
        <button type="button" class="filter-chip is-active" data-bio-route="all" aria-pressed="true">All 47</button>
${(biologyRoutes.routes || []).map((route) => `        <button type="button" class="filter-chip" data-bio-route="${esc(route.id)}" aria-pressed="false">${esc(route.name)} (${route.chapters.length})</button>`).join('\n')}
      </div>`;

const biologyCoreSection = biologyCore ? `
    <section class="science-core" id="bio-core">
      <p class="science-band-kicker">${esc(biologyCore.kicker || 'Start here')}</p>
      <h2>${esc(biologyCore.name)} (${biologyCore.chapters.length} chapters)</h2>
      <p>${esc(biologyCore.blurb || '')}</p>
      <ul class="science-route-list">
${biologyCore.chapters.map((num) => {
  const ch = biologyChapterByNum.get(num);
  return ch ? `<li>${biologyChapterLink(ch)}</li>` : '';
}).filter(Boolean).join('\n')}
      </ul>
    </section>` : '';

const biologyRoutesSection = `
    <section class="science-routes" id="bio-routes">
      <h2>Study routes</h2>
${biologyOtherRoutes.map((route) => `      <details class="science-route">
        <summary><span class="science-band-kicker">${esc(route.kicker || 'Route')}</span> ${esc(route.name)} <span class="route-count">${route.chapters.length}</span></summary>
        <p>${esc(route.blurb || '')}</p>
        <ul class="science-route-list">
${route.chapters.map((num) => {
  const ch = biologyChapterByNum.get(num);
  return ch ? `<li>${biologyChapterLink(ch)}</li>` : '';
}).filter(Boolean).join('\n')}
        </ul>
      </details>`).join('\n')}
    </section>`;

const biologyUnitsHtml = biologyUnits.map((unit) => {
  const chapters = (unit.chapters || []).map((num) => biologyChapterByNum.get(num)).filter(Boolean);
  return `    <section class="science-volume biology-unit" id="${esc(unit.id)}" data-bio-unit>
      <div class="science-volume-head">
        <h2>Unit ${esc(String(unit.number))} — ${esc(unit.title)}</h2>
      </div>
      <p class="desc">${chapters.length} chapters</p>
      <ul class="science-chapters biology-chapters">
${chapters.map((ch) => '        ' + biologyChapterRow(ch)).join('\n')}
      </ul>
    </section>`;
}).join('\n\n');

const bioBook = biologyRoutes.book || {};

pages.set('science.html', layout({
  title: `Science — Free Science Curriculum — ${SITE}`,
  active: 'science',
  head: `\n  <script src="${assetHref('science.js')}" defer></script>` + PROGRESS_SCRIPT,
  description: `Free science curriculum: ${feynmanChapters.length} Feynman Lectures on Physics and ${biologyChapters.length} chapters of OpenStax Biology 2e, with study routes and links to the official texts.`,
  canonicalPath: '/science',
  body: `
  <div data-science-page>
  <div class="hero science-hero">
    <div class="wrap">
      <p class="kicker">// FIRST PRINCIPLES</p>
      <h1>Free Science Curriculum</h1>
      <p class="lede">Two free pillars: the ${feynmanChapters.length} Feynman Lectures on Physics, and all ${biologyChapters.length} chapters of OpenStax Biology 2e. Read the source. Keep the claim.</p>
      <div class="science-tabs" data-science-tabs role="tablist" aria-label="Science pillars">
        <a class="science-tab is-active" id="tab-physics" href="#physics" role="tab" aria-selected="true" aria-controls="panel-physics" data-science-tab="physics">01 PHYSICS // FEYNMAN LECTURES (${feynmanChapters.length})</a>
        <a class="science-tab" id="tab-biology" href="#biology" role="tab" aria-selected="false" aria-controls="panel-biology" data-science-tab="biology" tabindex="-1">02 BIOLOGY // OPENSTAX BIOLOGY 2E (${biologyChapters.length})</a>
      </div>
    </div>
  </div>

  <div class="wrap science-page">
    <div class="science-pillar" id="panel-physics" role="tabpanel" aria-labelledby="tab-physics" data-science-pillar="physics">
      <p class="science-pillar-kicker">Richard P. Feynman, Robert B. Leighton &amp; Matthew Sands <span class="reading-progress-counter" data-track-slugs="${scienceReadingSlugs}"></span></p>
      ${scienceJump}

    <p>Richard Feynman taught Caltech’s introductory physics course from 1961 to 1963. Robert B. Leighton and Matthew Sands edited the recorded lectures into three volumes. The New Millennium Edition, corrected and typeset for the web, is available at no charge from <a href="https://www.feynmanlectures.caltech.edu/" rel="noopener">The Feynman Lectures on Physics website</a>, run by Caltech with the editors Michael A. Gottlieb and Rudolf Pfeiffer. The site also holds the original lecture recordings, photographs of the blackboards, Feynman’s handwritten notes, and a problem-solving supplement.</p>

    <p>The lectures are free to read in a browser. The posting does not transfer any right to download or redistribute the text. The Open Curriculum chapter guides distill the central claim of each lecture; the links send you to the source.</p>

${scienceVolumeCards}

${scienceCore}

${scienceOtherRoutes}

${scienceVolumes}

    <section class="science-supporting">
      <h2>Supporting materials on the same site</h2>
      <ul>
        <li><a href="https://www.feynmanlectures.caltech.edu/recordings.html" rel="noopener">Original lecture recordings</a> — the unedited tapes of the 1961–63 course, with links that open the matching chapter.</li>
        <li><a href="https://www.feynmanlectures.caltech.edu/TIPS_toc.html" rel="noopener">Feynman’s Tips on Physics</a> — four review lectures and selected exercises that fill the gap between ideas and problem-solving.</li>
        <li><a href="https://www.feynmanlectures.caltech.edu/info/exercises.html" rel="noopener">Exercises</a> — problems drawn from the course and later collections, with solutions where available.</li>
        <li><a href="https://www.feynmanlectures.caltech.edu/handouts.html" rel="noopener">Original course handouts</a> — the mimeographed notes, quizzes, and lab materials Feynman’s students actually received.</li>
      </ul>
      <p>The lectures are demanding. Feynman himself judged that he had not done well by most of his students. They work best for readers who already know some calculus and who treat them as a way of seeing rather than as a course in solving problems. The free official text, the recordings, and the Tips on Physics together form a complete free physics curriculum.</p>
    </section>
    </div>

    <div class="science-pillar" id="panel-biology" role="tabpanel" aria-labelledby="tab-biology" data-science-pillar="biology">
      <p class="science-pillar-kicker">${esc(bioBook.authors || 'Mary Ann Clark, Matthew Douglas, and Jung Choi')} · OpenStax Biology 2e</p>
      ${biologyJump}

    <p>OpenStax <em>Biology 2e</em> is a free, openly licensed textbook for a two-semester biology course. All ${biologyChapters.length} chapters are free to read on the web. Each chapter below carries a one-sentence claim and a direct link to the official OpenStax text.</p>

    <p>The book is organized in eight units, from the chemistry of life through ecology. The four study routes pick a path through those units. Filter the chapter list, or read a unit straight through.</p>

      ${biologyRoutePills}

${biologyCoreSection}

${biologyRoutesSection}

${biologyUnitsHtml}

    <p class="science-attribution">OpenStax <cite>Biology 2e</cite> by ${esc(bioBook.authors || 'Mary Ann Clark, Matthew Douglas, and Jung Choi')}. Access for free at <a href="${esc(bioBook.url || 'https://openstax.org/details/books/biology-2e')}" target="_blank" rel="noopener">openstax.org</a>. Textbook content is licensed <a href="${esc(bioBook.licenseUrl || 'https://creativecommons.org/licenses/by-nc-sa/4.0/')}" target="_blank" rel="license noopener">${esc(bioBook.license || 'CC BY-NC-SA 4.0')}</a>.</p>
    </div>
  </div>
  </div>`,
}));

// ---------- library ----------

pages.set('library.html', layout({
  title: `Library — ${SITE}`,
  active: 'library',
  head: `\n  <script src="${assetHref('library.js')}" defer></script>` + PROGRESS_SCRIPT,
  description: `Browse ${coreBooks.length} books across ${bookTracks.length} tracks, plus ${feynmanChapters.length} Physics + ${biologyChapters.length} Biology science chapters. Published reading guides are linked; drafts are listed without a page yet.`,
  canonicalPath: '/library',
  body: `
  <div class="hero library-hero">
    <div class="wrap">
      <p class="kicker">The library</p>
      <h1>Every book, by track.</h1>
      <p class="lede">${coreBooks.length} books across ${bookTracks.length} tracks, plus ${feynmanChapters.length} Physics + ${biologyChapters.length} Biology science chapters.</p>
      ${libraryShelfBar()}
      <div class="library-search">
        <label class="sr-only" for="library-search">Search books</label>
        <input id="library-search" type="search" placeholder="Search by title, author, track, or topic…" autocomplete="off" />
      </div>
    </div>
  </div>

  <section class="library-paths" id="reading-paths">
    <div class="wrap">
      <p class="kicker">READING PATHS</p>
      <div class="library-path-grid">
${readingPaths.map((p) => {
    const slugs = (p.steps || []).map((s) => s.slug).join(',');
    const n = (p.steps || []).length;
    return `        <a class="path-card" href="/paths/${esc(p.slug)}" data-path-slugs="${esc(slugs)}">
          <span class="path-card-kicker">PATH ${esc(p.number)}</span>
          <span class="path-card-title">${esc(p.title)}</span>
          <span class="path-card-meta">${n} BOOKS</span>
          <span class="path-card-goal">${esc(p.goal)}</span>
          <span class="path-card-progress" data-path-progress>0 / ${n} READ</span>
        </a>`;
  }).join('\n')}
      </div>
    </div>
  </section>

  <section class="library-filter">
    <div class="wrap">
      <div class="filter-bar" data-filter-bar>
        <div class="filter-chips" role="group" aria-label="Show books from">
          <button type="button" class="filter-chip is-active" data-track="all" aria-pressed="true">All</button>
${bookTracks.map((t) => {
    const cloth = SPINE_CLOTH_BY_TRACK[t.id];
    return `          <button type="button" class="filter-chip" data-track="${t.id}" aria-pressed="false" style="--track-fill:${cloth.fill};--track-border:${cloth.border}">${esc(t.name.replace(/^The /, ''))}</button>`;
  }).join('\n')}
          <button type="button" class="filter-chip" data-track="${FEYNMAN_TRACK}" aria-pressed="false" style="--track-fill:#1f2f4d;--track-border:#385385">Science / Feynman</button>
        </div>
        <button type="button" class="filter-chip filter-toggle" data-filter-toggle hidden aria-expanded="false">Filters</button>
      </div>
      <div class="library-status" aria-live="polite">
        <p class="library-count" data-library-count></p>
        <div class="library-empty" data-library-empty hidden>
          <p data-empty-message></p>
          <button type="button" class="btn ghost library-reset" data-library-reset>Clear search and filters</button>
        </div>
      </div>
    </div>
  </section>

  <section class="library-list">
    <div class="wrap">
      <div class="toc">
${bookTracks.map((t) => `        <div class="toc-track" id="${t.id}" data-track-label="${esc(t.name)}">
          <h2><a href="${trackHref(t)}">${t.label} — ${esc(t.name)}</a></h2>
          <p class="desc">${esc(t.description)}</p>
          <ul class="toc-list">
${booksInTrack(t.id).map((b) => '            ' + bookItem(b)).join('\n')}
          </ul>
        </div>`).join('\n\n')}

        <div class="toc-track" id="${FEYNMAN_TRACK}" data-track-label="Science Feynman Lectures">
          <h2><a href="/science">Science Curriculum — Feynman Lectures</a></h2>
          <p class="desc">${esc(trackById.get(FEYNMAN_TRACK).description)} See the full curriculum with study routes on the <a href="/science">Science</a> page.</p>
          <ul class="toc-list">
${[...feynmanTrackBooks.filter((b) => VOLUME_OVERVIEW_SLUGS.has(b.slug)), ...feynmanChapters].map((b) => '            ' + bookItem(b)).join('\n')}
          </ul>
        </div>
      </div>
    </div>
  </section>`,
}));

// ---------- reading path pages ----------

function pathStepPad(n) {
  return String(n).padStart(2, '0');
}

function pathGuideHref(bookSlug, pathSlug) {
  return `/readings/${bookSlug}?path=${encodeURIComponent(pathSlug)}`;
}

readingPaths.forEach((p) => {
  const steps = p.steps || [];
  const slugs = steps.map((s) => s.slug);
  const first = steps[0];
  const firstBook = first ? bookBySlug.get(first.slug) : null;
  const startHref = firstBook ? pathGuideHref(firstBook.slug, p.slug) : `/paths/${p.slug}`;
  pages.set(`paths/${p.slug}.html`, layout({
    title: `${p.title} — ${SITE}`,
    prefix: '../',
    active: 'library',
    head: PROGRESS_SCRIPT_NESTED,
    description: p.goal,
    canonicalPath: `/paths/${p.slug}`,
    body: `
  <div class="hero path-hero" data-path-page data-path-slug="${esc(p.slug)}" data-path-slugs="${esc(slugs.join(','))}">
    <div class="wrap">
      <p class="kicker">READING PATH // ${esc(p.number)}</p>
      <h1>${esc(p.title)}</h1>
      <p class="lede">${esc(p.goal)}</p>
      <div class="path-progress">
        <p class="path-progress-count" data-path-progress>0 / ${steps.length} READ</p>
        <div class="path-progress-bar" data-path-bar role="progressbar" aria-valuemin="0" aria-valuemax="${steps.length}" aria-valuenow="0" aria-label="Path progress">
          <span data-path-bar-fill></span>
        </div>
      </div>
      <p class="path-cta-row">
        <a class="btn path-cta" data-path-cta href="${esc(startHref)}">START STEP 01 →</a>
      </p>
    </div>
  </div>

  <section class="path-sequence">
    <div class="wrap">
      <ol class="path-steps">
${steps.map((step, i) => {
    const b = bookBySlug.get(step.slug);
    if (!b) return '';
    const track = trackById.get(b.tracks[0]);
    const cloth = trackCloth(b.tracks[0]);
    const trackName = track ? shortTrackName(track) : '';
    const n = pathStepPad(i + 1);
    return `        <li class="path-step">
          <button type="button" class="read-toggle path-read-check" data-reading-slug="${esc(b.slug)}" data-book-title="${esc(b.title)}" aria-pressed="false" aria-label="Mark ${esc(b.title)} read"></button>
          <span class="path-step-num">${n}</span>
          <div class="path-step-body">
            <p class="path-step-track">${trackSwatchHtml(cloth)}<span>${esc(trackName)}</span></p>
            <a class="path-step-title" href="${esc(pathGuideHref(b.slug, p.slug))}" data-reading-slug="${esc(b.slug)}">${esc(b.title)} — ${esc(b.author)}</a>
            <p class="path-bridge">${esc(step.bridge)}</p>
          </div>
        </li>`;
  }).join('\n')}
      </ol>
    </div>
  </section>`,
    footer: `<a href="/library#reading-paths">← Reading paths</a>`,
  }));
});

// ---------- track pages (book tracks only; Feynman redirects to /science) ----------

bookTracks.forEach((t, i) => {
  const prev = bookTracks[i - 1];
  const next = bookTracks[i + 1];
  const list = booksInTrack(t.id);
  const trackSlugs = publishedSlugsInTrack(t.id).join(',');
  const levels = [...new Set(list.map((b) => b.level))];
  const cloth = SPINE_CLOTH_BY_TRACK[t.id] || { fill: '#272624', border: '#3f3d3a' };
  pages.set(`tracks/${t.id}.html`, layout({
    title: `${t.label} — ${t.name} — ${SITE}`,
    prefix: '../',
    active: 'library',
    head: PROGRESS_SCRIPT_NESTED,
    description: t.description,
    canonicalPath: `/tracks/${t.id}`,
    body: `
  <div class="hero">
    <div class="wrap">
      <p class="kicker track-kicker" style="--track-fill:${cloth.fill};--track-border:${cloth.border}"><span class="track-kicker-swatch" aria-hidden="true"></span>${esc(t.shelfTitle)}</p>
      <h1>${esc(t.name)} <span class="reading-progress-counter" data-track-slugs="${trackSlugs}"></span></h1>
      <p class="lede">${esc(t.description)}</p>
    </div>
  </div>

  <section>
    <div class="wrap topics">
${levels.map((lv) => `      <div class="topic">
        <h2>Level ${lv}</h2>
        <ul class="readings">
${list.filter((b) => b.level === lv).map((b) => '          ' + bookItem(b)).join('\n')}
        </ul>
      </div>`).join('\n')}
    </div>
  </section>`,
    footer: `${prev ? `<a href="${trackHref(prev)}">← ${esc(prev.name)}</a>` : `<span>${t.label} of ${ROMAN[bookTracks.length - 1] || bookTracks.length}</span>`}
      ${next ? `<a href="${trackHref(next)}">Next: ${esc(next.name)} →</a>` : ''}`,
  }));
});

// ---------- credits ----------

const credited = authors.filter((a) => a.portrait && a.credit);
const placeholders = authors.filter((a) => !a.portrait);
pages.set('credits.html', layout({
  title: `Credits — ${SITE}`,
  description: 'Portrait, typeface, and software attribution for The Open Curriculum.',
  canonicalPath: '/credits',
  body: `
  <article class="reading wrap">
    <p class="kicker">Credits</p>
    <h1>Credits</h1>
    <ul>
${credited.map((a) => `      <li><strong>${esc(a.name)}</strong> — portrait by ${esc(a.credit.creator)}, <a href="${a.credit.licenseUrl}" rel="license noopener">${esc(a.credit.license)}</a>, <a href="${a.credit.source}" rel="noopener">source</a>.</li>`).join('\n')}
      <li>Type is Archivo by Omnibus-Type, IBM Plex Sans / Serif / Mono by IBM, all under the <a href="https://openfontlicense.org/" rel="license noopener">SIL Open Font License</a>, served by Google Fonts.</li>
      <li><cite>The Feynman Lectures on Physics</cite> by Richard P. Feynman, Robert B. Leighton, and Matthew Sands — California Institute of Technology, freely readable online at <a href="https://www.feynmanlectures.caltech.edu/" rel="noopener">https://www.feynmanlectures.caltech.edu/</a>.</li>
      <li>OpenStax <cite>Biology 2e</cite> by Mary Ann Clark, Matthew Douglas, and Jung Choi is linked from the <a href="/science#biology">Science</a> curriculum. Access for free at <a href="https://openstax.org/details/books/biology-2e" rel="noopener">openstax.org</a>. Textbook content is licensed <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" rel="license noopener">CC BY-NC-SA 4.0</a>.</li>
    </ul>
  </article>`,
}));

// ---------- guides ----------

// Minimal Markdown: ## / ### headings, "- " bullets, paragraphs, *em*, [text](url),
// and [[slug]] for a book in the data file (linked if published, plain title if draft).
function inline(s, ctx) {
  return esc(s)
    .replace(/\[\[([a-z0-9-]+)\]\]/g, (m, slug) => {
      const b = bookBySlug.get(slug);
      if (!b) { errors.push(`${ctx}: [[${slug}]] is not a book in data/curriculum.json`); return m; }
      return isPublished(b) && !b.hidden ? `<a href="${guideHref(b)}"><em>${esc(b.title)}</em></a>` : `<em>${esc(b.title)}</em>`;
    })
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^\*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\*\w])\*([^\*\n]+)\*(?![\*\w])/g, '$1<em>$2</em>');
}

function stripMdHeading(s) {
  return s
    .replace(/\[\[([a-z0-9-]+)\]\]/g, (_, slug) => (bookBySlug.get(slug)?.title || slug))
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim();
}

function guideMetaDescription(src, b) {
  const tracksOf = b.tracks.map((id) => trackById.get(id)).filter(Boolean);
  const fiction = tracksOf.some((t) => t.guide === 'fiction');
  const leadHeading = fiction ? 'Premise' : 'Thesis';
  const blocks = src.replace(/\r/g, '').trim().split(/\n\s*\n/);
  for (const block of blocks) {
    if (block.startsWith(`## ${leadHeading}`)) {
      const lines = block.split('\n').slice(1).filter((l) => l.trim() && !l.startsWith('- '));
      if (lines.length) return truncateDescription(stripMdHeading(lines.join(' ')));
    }
  }
  for (const block of blocks) {
    if (block.startsWith('## ') || block.startsWith('- ')) continue;
    const text = stripMdHeading(block.replace(/\n/g, ' '));
    if (text) return truncateDescription(text);
  }
  return truncateDescription(`${b.title} by ${b.author} (${b.year}). A reading guide from The Open Curriculum.`);
}

function headingSlug(text, used) {
  let base = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';
  let slug = base;
  let n = 2;
  while (used.has(slug)) slug = `${base}-${n++}`;
  used.add(slug);
  return slug;
}

function buildToc(toc) {
  if (toc.length < 3) return '';
  const items = toc.map(({ id, label }) => `        <li><a href="#${esc(id)}">${esc(label)}</a></li>`).join('\n');
  return `
    <nav class="guide-toc" aria-label="Contents">
      <div class="guide-toc-kicker">Contents</div>
      <ol class="guide-toc-list">
${items}
      </ol>
    </nav>
    <details class="guide-toc-mobile">
      <summary>Contents</summary>
      <ol class="guide-toc-list">
${items}
      </ol>
    </details>`;
}

function markdown(src, ctx) {
  const out = [];
  const toc = [];
  const usedIds = new Set();
  const blocks = src.replace(/\r/g, '').trim().split(/\n\s*\n/);
  for (const block of blocks) {
    const lines = block.split('\n');
    if (lines[0].startsWith('### ')) {
      const plain = stripMdHeading(lines[0].slice(4));
      const id = headingSlug(plain, usedIds);
      out.push(`<h3 id="${id}">${inline(lines[0].slice(4), ctx)}</h3>`);
    } else if (lines[0].startsWith('## ')) {
      const plain = stripMdHeading(lines[0].slice(3));
      const id = headingSlug(plain, usedIds);
      out.push(`<h2 id="${id}">${inline(lines[0].slice(3), ctx)}</h2>`);
      toc.push({ id, label: plain });
    } else if (lines.every((l) => l.startsWith('- '))) {
      out.push('<ul>');
      for (const l of lines) out.push(`<li>${inline(l.slice(2), ctx)}</li>`);
      out.push('</ul>');
    } else {
      out.push(`<p>${inline(lines.join(' '), ctx)}</p>`);
    }
  }
  return { html: out.join('\n'), toc };
}

function feynmanGuideMeta(b) {
  const chapter = parseFeynmanChapter(b.slug);
  if (chapter) {
    return {
      vol: chapter.vol,
      roman: chapter.roman,
      sectionId: ['vol-i', 'vol-ii', 'vol-iii'][chapter.vol - 1],
      isChapter: true,
    };
  }
  const overview = parseFeynmanVolumeOverview(b.slug);
  if (overview) {
    return {
      vol: overview.vol,
      roman: overview.roman,
      sectionId: overview.sectionId,
      isChapter: false,
    };
  }
  return null;
}

books.filter(isPublished).forEach((b) => {
  const src = read(b.guidePath);
  const { html: rawGuideBody, toc } = markdown(src, b.guidePath);
  const guideBody = wrapLimitsSection(rawGuideBody);
  const tocHtml = buildToc(toc);
  const tracksOf = b.tracks.map((id) => trackById.get(id));
  const feynman = feynmanGuideMeta(b);
  const { prev, next } = readingNeighbors(b);
  const minutes = estimateReadMinutes(src);
  const dossier = guideDossierBar(b, minutes);
  const cloth = trackCloth(b.tracks[0]);
  const kickerLinks = feynman
    ? `<a href="/science">Science Curriculum</a> · <a href="/science#${feynman.sectionId}">Volume ${feynman.roman}</a>`
    : tracksOf.map((t) => `<a href="${trackHref(t)}">${t.label} — ${esc(t.name)}</a>`).join(' · ');
  const kicker = `${trackSwatchHtml(cloth)}${kickerLinks}`;
  const volumeLink = feynman && !feynman.isChapter
    ? `\n    <p class="volume-chapters-link"><a href="/science#${feynman.sectionId}">Browse Volume ${feynman.roman} chapters →</a></p>`
    : '';
  const freeEditionLink = !feynman && b.freeEdition && b.freeEdition.url
    ? `\n      <p class="free-edition"><a href="${esc(b.freeEdition.url)}" target="_blank" rel="noopener">${esc(b.freeEdition.label || 'Read the free text')}</a></p>`
    : '';
  pages.set(`readings/${b.slug}.html`, layout({
    title: `${b.title} — ${SITE}`,
    prefix: '../',
    active: feynman ? 'science' : 'library',
    head: PROGRESS_SCRIPT_NESTED,
    description: guideMetaDescription(src, b),
    canonicalPath: `/readings/${b.slug}`,
    ogType: 'article',
    body: `
  <article class="reading guide wrap" data-reading-page="${esc(b.slug)}">
    <p class="kicker kicker-with-track">${kicker}</p>
    <h1>${esc(b.title)}</h1>
    <div class="reading-meta">
      <div class="reading-meta-copy">
        <p class="byline">${esc(b.author)}, ${esc(b.year)}</p>${freeEditionLink}
      </div>
    </div>${volumeLink}
    ${dossier}
${tocHtml}
    <div class="guide-body">
${guideBody}
    </div>
    ${readToggle(b.slug)}
${guideNavHtml(prev, next)}
    <nav class="path-strip" data-path-strip data-reading-slug="${esc(b.slug)}" data-paths-src="/${pathsManifestName}" hidden aria-label="Reading path"></nav>
  </article>`,
  }));
});

pages.set('404.html', layout({
  title: `Page not found — ${SITE}`,
  description: 'This page is not on The Open Curriculum.',
  canonicalPath: '/404',
  noindex: true,
  body: `
  <div class="hero hero-compact">
    <div class="wrap">
      <p class="kicker">404</p>
      <h1>Page not found.</h1>
      <p class="lede">That URL is not part of this site.</p>
      <p class="not-found-links"><a href="/">Home</a> · <a href="/library">Library</a> · <a href="/graph">Graph</a> · <a href="/science">Science</a></p>
    </div>
  </div>`,
}));

// ---------- write ----------

if (errors.length) {
  console.error('Build failed:');
  errors.forEach((e) => console.error('  ' + e));
  process.exit(1);
}
warnings.forEach((w) => console.warn('Warning: ' + w));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const [rel, html] of pages) {
  const dest = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, html);
}

// Emit content-hashed CSS/JS, then copy remaining public/ and assets/ files.
for (const [key, asset] of Object.entries(hashedAssets)) {
  fs.writeFileSync(path.join(OUT, asset.name), asset.content);
}

fs.writeFileSync(path.join(OUT, searchIndexName), searchIndexJson);
fs.writeFileSync(path.join(OUT, pathsManifestName), pathsManifestJson);

const hashedPublic = new Set([
  'styles.css', 'progress.js', 'library.js',
  'spine-wall.js', 'curriculum-map.js', 'graph.js', 'science.js', 'search.js',
]);
for (const name of fs.readdirSync(path.join(ROOT, 'public'))) {
  if (hashedPublic.has(name)) continue;
  fs.cpSync(path.join(ROOT, 'public', name), path.join(OUT, name), { recursive: true });
}

function copyAssets(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const from = path.join(srcDir, entry.name);
    const to = path.join(destDir, entry.name);
    // Drop retired Three.js hero assets; portraits remain.
    if (entry.name === 'hero-reference.png') continue;
    if (entry.name === 'hero-static.webp') continue;
    if (entry.name === 'hero-cube.js') continue;
    if (entry.name === 'js' && entry.isDirectory()) {
      // Only copy non-hero JS if any remain.
      const children = fs.readdirSync(from).filter((n) => n !== 'hero-cube.js');
      if (!children.length) continue;
    }
    if (entry.isDirectory()) copyAssets(from, to);
    else fs.copyFileSync(from, to);
  }
}
if (fs.existsSync(path.join(ROOT, 'assets'))) copyAssets(path.join(ROOT, 'assets'), path.join(OUT, 'assets'));

const sitemapPaths = [
  '/',
  '/library',
  '/graph',
  '/science',
  '/mission',
  '/credits',
  ...bookTracks.map((t) => `/tracks/${t.id}`),
  ...readingPaths.map((p) => `/paths/${p.slug}`),
  ...books.filter(isPublished).map((b) => `/readings/${b.slug}`),
];
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapPaths.map((p) => `  <url><loc>${SITE_URL}${p}</loc></url>`).join('\n')}
</urlset>
`;
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), sitemap);

const robots = `User-agent: *
Allow: /

Sitemap: ${SITE_URL}/sitemap.xml
`;
fs.writeFileSync(path.join(OUT, 'robots.txt'), robots);

console.log(`Built ${pages.size} pages to dist/`);
