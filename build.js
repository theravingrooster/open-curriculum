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
  ['spine-fit.js', 'public/spine-fit.js'],
  ['curriculum-map.js', 'public/curriculum-map.js'],
  ['graph.js', 'public/graph.js'],
  ['hero-graph.js', 'public/hero-graph.js'],
  ['search.js', 'public/search.js'],
  ['study.js', 'public/study.js'],
  ['study-page.js', 'public/study-page.js'],
].map(([key, srcRel]) => {
  const content = readBuf(srcRel);
  return [key, { srcRel, content, name: hashedBasename(key, content) }];
}));

function assetHref(key) {
  return `/${hashedAssets[key].name}`;
}

// Favicon stays at /favicon.svg so /favicon.ico can keep rewriting to it.
// The query hash changes with the file bytes so returning visitors skip a cached diamond.
const FAVICON_HASH = contentHash(readBuf('public/favicon.svg'));
function faviconHref() {
  return `/favicon.svg?v=${FAVICON_HASH}`;
}
const APPLE_TOUCH_HASH = contentHash(readBuf('public/apple-touch-icon.png'));
function appleTouchHref() {
  return `/apple-touch-icon.png?v=${APPLE_TOUCH_HASH}`;
}

const data = JSON.parse(read('data/curriculum.json'));
const scienceResourcesData = JSON.parse(read('data/science-resources.json'));
const readingPathsData = JSON.parse(read('data/reading-paths.json'));
const studyPromptsData = JSON.parse(read('data/study-prompts.json'));
const errors = [];
const warnings = [];

// ---------- data ----------

const tracks = [...data.tracks].sort((a, b) => a.order - b.order);
const trackById = new Map(tracks.map((t) => [t.id, t]));
const topicById = new Map((data.topics || []).map((t) => [t.id, t]));
const allBooks = data.books;
const books = allBooks.filter((b) => !b.hidden);
const bookBySlug = new Map();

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

const booksInTrack = (id) => books.filter((b) => b.tracks.includes(id)).sort(byLevel);

const bookTracks = tracks;
const coreBooks = books;

const BANNED_STUDY_WORDS = [
  'explores', 'delves', 'journey', 'powerful', 'timeless', 'game-changer',
  "at its core", "ultimately", "in today's world", "it's important to note",
];

function studyCopyError(label, text) {
  const s = String(text || '');
  if (!s.trim()) return `${label}: empty text`;
  if (/!/.test(s)) return `${label}: exclamation point`;
  if (/\*\*/.test(s) || /<\/?strong>/i.test(s)) return `${label}: bold`;
  const lower = s.toLowerCase();
  for (const w of BANNED_STUDY_WORDS) {
    if (lower.includes(w)) return `${label}: banned word "${w}"`;
  }
  return null;
}

const studyPromptsBySlug = studyPromptsData && typeof studyPromptsData === 'object' && !Array.isArray(studyPromptsData)
  ? studyPromptsData
  : {};

for (const b of coreBooks.filter(isPublished)) {
  const entry = studyPromptsBySlug[b.slug];
  const items = entry && entry.testYourself;
  if (!Array.isArray(items) || items.length !== 3) {
    errors.push(`data/study-prompts.json: ${b.slug}: expected 3 questions, found ${Array.isArray(items) ? items.length : 0}`);
    continue;
  }
  items.forEach((item, i) => {
    if (!item || typeof item.question !== 'string' || typeof item.answer !== 'string') {
      errors.push(`data/study-prompts.json: ${b.slug}: question ${i + 1} needs a question and an answer`);
      return;
    }
    const qErr = studyCopyError(`data/study-prompts.json: ${b.slug} q${i + 1}`, item.question);
    const aErr = studyCopyError(`data/study-prompts.json: ${b.slug} a${i + 1}`, item.answer);
    if (qErr) errors.push(qErr);
    if (aErr) errors.push(aErr);
  });
  if (entry.readAgainst !== undefined) {
    const pairing = entry.readAgainst;
    if (!pairing || typeof pairing !== 'object') {
      errors.push(`data/study-prompts.json: ${b.slug}: readAgainst must be an object`);
    } else {
      const against = pairing.slug;
      const other = bookBySlug.get(against);
      if (!against || !other || other.hidden) errors.push(`data/study-prompts.json: ${b.slug}: unknown opposing book "${against}"`);
      else if (!isPublished(other)) errors.push(`data/study-prompts.json: ${b.slug}: "${against}" is not published`);
      if (against === b.slug) errors.push(`data/study-prompts.json: ${b.slug}: cannot pair a guide with itself`);
      const lineErr = studyCopyError(`data/study-prompts.json: ${b.slug} readAgainst`, pairing.line);
      if (lineErr) errors.push(lineErr);
    }
  }
}
for (const slug of Object.keys(studyPromptsBySlug)) {
  const b = bookBySlug.get(slug);
  if (!b || b.hidden) errors.push(`data/study-prompts.json: unknown or hidden book "${slug}"`);
}

const scienceResources = Array.isArray(scienceResourcesData.resources) ? scienceResourcesData.resources : [];
if (scienceResources.length !== 10) errors.push(`data/science-resources.json: expected 10 resources, found ${scienceResources.length}`);
const scienceResourceIds = new Set();
scienceResources.forEach((resource, i) => {
  for (const k of ['id', 'subject', 'title', 'url', 'source', 'color', 'reason']) {
    if (!resource[k]) errors.push(`data/science-resources.json: resource ${resource.id || i}: missing ${k}`);
  }
  if (resource.id && !/^[a-z0-9-]+$/.test(resource.id)) errors.push(`data/science-resources.json: ${resource.id}: id must be lowercase letters, digits and hyphens`);
  if (resource.id && scienceResourceIds.has(resource.id)) errors.push(`data/science-resources.json: duplicate id ${resource.id}`);
  if (resource.id) scienceResourceIds.add(resource.id);
  if (resource.url && !/^https:\/\//.test(resource.url)) errors.push(`data/science-resources.json: ${resource.id}: url must be https`);
  if (resource.color && !/^#[0-9a-fA-F]{6}$/.test(resource.color)) errors.push(`data/science-resources.json: ${resource.id}: color must be a 6-digit hex`);
  for (const extra of resource.more || []) {
    if (!extra.label || !extra.url) errors.push(`data/science-resources.json: ${resource.id}: extra link needs label and url`);
    else if (!/^https:\/\//.test(extra.url)) errors.push(`data/science-resources.json: ${resource.id}: extra url must be https`);
  }
});

const readingPaths = Array.isArray(readingPathsData.paths) ? readingPathsData.paths : [];
if (readingPaths.length < 1) errors.push('data/reading-paths.json: expected at least 1 path');
const pathBySlug = new Map();
readingPaths.forEach((p, i) => {
  for (const k of ['slug', 'number', 'title', 'goal']) {
    if (!p[k]) errors.push(`data/reading-paths.json: path ${p.slug || i}: missing ${k}`);
  }
  if (p.slug && !/^[a-z0-9-]+$/.test(p.slug)) errors.push(`data/reading-paths.json: path ${p.slug}: slug must be lowercase letters, digits and hyphens`);
  if (p.slug && pathBySlug.has(p.slug)) errors.push(`data/reading-paths.json: duplicate path slug ${p.slug}`);
  if (p.slug) pathBySlug.set(p.slug, p);
  const steps = Array.isArray(p.steps) ? p.steps : [];
  if (!steps.length) errors.push(`data/reading-paths.json: ${p.slug}: needs at least one step`);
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
const shelvesByRank = [...bookTracks].sort((a, b) =>
  (shelfRankById.get(a.id) ?? 99) - (shelfRankById.get(b.id) ?? 99));

// Deterministic call numbers from each book's primary track: THK-01 … LIT-NN.
for (const t of bookTracks) {
  const list = booksInTrack(t.id).filter((b) => b.tracks[0] === t.id);
  list.forEach((b, i) => {
    b.callNo = `${t.code}-${String(i + 1).padStart(2, '0')}`;
    b.shelfLabel = t.shelfLabel;
    b.catalogTrack = t;
  });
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

const OG_IMAGE_HASH = contentHash(readBuf('assets/og-card.png'));
const OG_IMAGE = `${SITE_URL}/assets/og-card.png?v=${OG_IMAGE_HASH}`;
const OG_IMAGE_ALT = 'The Open Curriculum — 102 Core Books, 9 Tracks, and Free Science Resources';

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
const trackHref = (t) => `/tracks/${t.id}`;

function bookSearchMeta(b) {
  const trackNames = (b.tracks || []).map((id) => {
    const t = trackById.get(id);
    if (!t) return '';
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

function hashStr(s) {
  let h = 2166136261;
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Spine feet show the first-named author's surname. Editor, translator, and
// attribution notes stay on the guide. The Gospel of Thomas keeps the full
// traditional name rather than a Western last-token surname. Gao Yuan is
// Chinese order, so Gao is the family name.
function spineSurname(field) {
  const cleaned = String(field || '')
    .replace(/^Attributed to\s+/i, '')
    .replace(/\s*\((?:ed\.|trans\.|as)\s[^)]*\)/gi, '')
    .replace(/\s*;\s*trans\.\s*.+$/i, '')
    .trim();
  const names = splitAuthors(cleaned);
  const first = (names[0] || cleaned).trim();
  if (!first) return '';
  if (/^Didymos Judas Thomas$/i.test(first)) return 'Didymos Judas Thomas';
  if (/^Sun Tzu$/i.test(first)) return 'Sun Tzu';
  if (/^Gao Yuan$/i.test(first)) return 'Gao';
  const parts = first.split(/\s+/).filter(Boolean);
  return parts[parts.length - 1] || first;
}

// Lettering on the spine only. Guides, search, readout, and accessible names
// keep the full combined title from the data file.
const SPINE_TITLE_BY_SLUG = {
  'schwager-market-wizards': 'Market Wizards',
  'taleb-incerto': 'Incerto',
  'doyle-sherlock-holmes': 'Sherlock Holmes',
};

function spineTitle(b) {
  return SPINE_TITLE_BY_SLUG[b.slug] || String(b.title || '');
}

function spineSize(b) {
  const h = hashStr(b.slug);
  const titleLen = spineTitle(b).length;
  let width = 36 + (h % 13);
  if (titleLen >= 40) width = Math.max(width, 42);
  if (titleLen >= 55) width = 48;
  width = Math.min(48, Math.max(36, width));
  let height = 160 + (h % 41);
  if (titleLen >= 26) height = Math.max(height, 184 + (h % 17));
  if (titleLen >= 40) height = Math.max(height, 192 + (h % 9));
  height = Math.min(200, Math.max(160, height));
  return { width, height };
}

function splitSpineTitleLines(words, lineCount) {
  if (lineCount <= 1 || words.length < 2) return [words.join(' ')];
  if (lineCount === 2 || words.length === 2) {
    const text = words.join(' ');
    const target = text.length / 2;
    let acc = '';
    let splitAt = 1;
    let best = Infinity;
    for (let i = 0; i < words.length - 1; i++) {
      acc = acc ? `${acc} ${words[i]}` : words[i];
      const delta = Math.abs(acc.length - target);
      if (delta < best) {
        best = delta;
        splitAt = i + 1;
      }
    }
    return [words.slice(0, splitAt).join(' '), words.slice(splitAt).join(' ')];
  }
  let best = null;
  for (let i = 1; i < words.length - 1; i++) {
    for (let j = i + 1; j < words.length; j++) {
      const lines = [
        words.slice(0, i).join(' '),
        words.slice(i, j).join(' '),
        words.slice(j).join(' '),
      ];
      const lens = lines.map((line) => line.length);
      const max = Math.max(...lens);
      const min = Math.min(...lens);
      const score = max * 1000 + (max - min);
      if (!best || score < best.score) best = { score, lines };
    }
  }
  return best.lines;
}

function spineTitleLines(title, size) {
  const text = String(title || '').trim();
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 2) return [text];
  const height = size && size.height ? size.height : 196;
  const width = size && size.width ? size.width : 40;
  const availH = height - 95;
  if (text.length >= 50 && width >= 46) return splitSpineTitleLines(words, 3);
  if (text.length >= 16 || text.length * 5.8 > availH) return splitSpineTitleLines(words, 2);
  return [text];
}

function spineTitleMarkup(title, size) {
  const lines = spineTitleLines(title, size);
  const wrap = lines.length > 1 ? ' is-wrapped' : '';
  const wrap3 = lines.length > 2 ? ' is-wrapped-3' : '';
  return `<span class="spine-title${wrap}${wrap3}">${lines.map((line) => `<span class="spine-title-line">${esc(line)}</span>`).join('')}</span>`;
}

function bookSpineFace(b, t) {
  const cloth = SPINE_CLOTH_BY_TRACK[t.id] || { fill: '#272624', border: '#3f3d3a' };
  const trackName = String(t.name).toUpperCase();
  const size = spineSize(b);
  return {
    cloth,
    trackName,
    size,
    html: `${spineTitleMarkup(spineTitle(b), size)}
              <span class="spine-surname">${esc(spineSurname(b.author))}</span>
              <span class="spine-read" aria-hidden="true"></span>`,
  };
}

function spineStyle(face) {
  return `--spine-w:${face.size.width}px;--spine-h:${face.size.height}px;--cover-cloth:${face.cloth.fill};--cover-border:${face.cloth.border}`;
}

function libraryBookItem(b, t) {
  const meta = bookSearchMeta(b);
  const attrs = ` data-title="${esc(b.title)}" data-author="${esc(b.author)}" data-track-names="${esc(meta.trackNames)}" data-topics="${esc(meta.topicNames)}"${b.callNo ? ` data-call-no="${esc(b.callNo)}"` : ''}`;
  const face = bookSpineFace(b, t);
  const spine = `<span class="spine library-spine" style="${spineStyle(face)}">
              ${face.html}
            </span>`;
  return isPublished(b)
    ? `<li${attrs}><a href="${guideHref(b)}" data-reading-slug="${esc(b.slug)}" title="${esc(b.title)} — ${esc(b.author)}" aria-label="${esc(b.title)} — ${esc(b.author)}">${spine}</a></li>`
    : `<li${attrs}><span class="row" aria-label="${esc(b.title)} — ${esc(b.author)}">${spine}</span></li>`;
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
const PROGRESS_SCRIPT_NESTED = PROGRESS_SCRIPT;
const STUDY_SCRIPT_NESTED = `\n  <script src="${assetHref('study.js')}" defer></script>`;
const STUDY_SCRIPT = STUDY_SCRIPT_NESTED;
const STUDY_PAGE_SCRIPT = `\n  <script src="${assetHref('study-page.js')}" defer></script>`;

function readingNeighbors(b) {
  const primary = trackById.get(b.tracks[0]);
  const list = booksInTrack(primary.id).filter(isPublished);
  const idx = list.findIndex((x) => x.slug === b.slug);
  const prev = idx > 0 ? list[idx - 1] : null;
  const next = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;
  return { prev, next, primary };
}

function readToggle(slug) {
  return `<button type="button" class="read-toggle" data-reading-slug="${esc(slug)}" aria-pressed="false">Mark read</button>`;
}

function noteToggle() {
  return `<button type="button" class="note-toggle" data-note-toggle aria-expanded="false" aria-controls="guide-note">Add note</button>`;
}

function freeEditionAction(b) {
  if (!b || !b.freeEdition || !b.freeEdition.url) return '';
  return `<a class="free-edition-link" href="${esc(b.freeEdition.url)}" target="_blank" rel="noopener">READ FREE EDITION ↗</a>`;
}

function studyActions(slug, extra) {
  return `<div class="guide-study-actions">${readToggle(slug)}${extra || ''}${noteToggle()}</div>`;
}

function testYourselfHtml(slug) {
  const items = studyPromptsBySlug[slug] && studyPromptsBySlug[slug].testYourself;
  if (!Array.isArray(items) || items.length !== 3) return '';
  const rows = items.map((item, i) => {
    const qid = `test-q-${i + 1}`;
    const aid = `test-a-${i + 1}`;
    return `      <div class="test-yourself-item">
        <button type="button" class="test-yourself-q" id="${qid}" aria-expanded="false" aria-controls="${aid}"><span class="test-yourself-q-text">${esc(item.question)}</span><span class="test-yourself-hint">SHOW ANSWER</span></button>
        <p class="test-yourself-a" id="${aid}" hidden>${esc(item.answer)}</p>
      </div>`;
  }).join('\n');
  return `
    <details class="test-yourself">
      <summary><span class="test-yourself-label">TEST YOURSELF</span><span class="test-yourself-cue" aria-hidden="true">+</span></summary>
      <div class="test-yourself-list">
${rows}
      </div>
    </details>`;
}

function readAgainstHtml(slug) {
  const pairing = studyPromptsBySlug[slug] && studyPromptsBySlug[slug].readAgainst;
  if (!pairing) return '';
  const other = bookBySlug.get(pairing.slug);
  if (!other || !isPublished(other) || other.hidden) return '';
  const cloth = trackCloth(other.tracks[0]);
  return `
    <div class="read-against">
      <p class="read-against-kicker">READ AGAINST</p>
      <p class="read-against-row">${trackSwatchHtml(cloth)}<a href="${guideHref(other)}" data-reading-slug="${esc(other.slug)}">${esc(other.title)}</a></p>
      <p class="read-against-line">${esc(pairing.line)}</p>
    </div>`;
}

function guideNoteHtml(slug) {
  return `
    <div class="guide-note" data-guide-note>
      <label class="sr-only" for="guide-note">Note</label>
      <textarea id="guide-note" class="guide-note-field" data-note-field data-reading-slug="${esc(slug)}" rows="6" hidden></textarea>
    </div>`;
}

function studyIoHtml() {
  return `
    <p class="study-io">
      <button type="button" class="study-io-link" data-study-export>Export</button>
      <span class="study-io-sep" aria-hidden="true">·</span>
      <button type="button" class="study-io-link" data-study-import>Import</button>
      <input type="file" class="sr-only" data-study-import-file accept=".json,.md,application/json,text/markdown,text/plain" />
    </p>
    <p class="study-io-formats" data-study-export-formats hidden>
      <button type="button" class="study-io-link" data-study-export-json>JSON</button>
      <span class="study-io-sep" aria-hidden="true">·</span>
      <button type="button" class="study-io-link" data-study-export-md>Markdown</button>
    </p>`;
}

function trackCloth(trackId) {
  if (SPINE_CLOTH_BY_TRACK[trackId]) return SPINE_CLOTH_BY_TRACK[trackId];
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
      ${studyActions(b.slug, freeEditionAction(b))}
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
  <link rel="icon" type="image/svg+xml" href="${faviconHref()}" />
  <link rel="apple-touch-icon" href="${appleTouchHref()}" />
  <title>${esc(title)}</title>${seoHead}
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@600;700;800&family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Serif:ital,wght@0,400;0,600;0,700;1,400&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="${assetHref('styles.css')}" />${head}
</head>
<body>
  <canvas class="site-graph" data-site-graph aria-hidden="true"></canvas>
  <a class="skip-link" href="#main-content">Skip to content</a>
  <header class="site">
    <div class="wrap">
      <a class="brand" href="/" aria-label="The Open Curriculum"><img class="brand-mark" src="${faviconHref()}" alt="" /><span class="brand-name">The Open Curriculum</span></a>
      <nav>
${nav}
        <button type="button" class="nav-search-btn" aria-label="Search curriculum (Command+K)" data-search-index="${esc(`/${searchIndexName}`)}">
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
  <script src="${assetHref('hero-graph.js')}" defer></script>
  <script src="${assetHref('search.js')}" defer></script>
  <script defer src="/_vercel/insights/script.js"></script>
</body>
</html>
`;
}

const pages = new Map();

function flagshipBook(trackId) {
  return booksInTrack(trackId)
    .filter((b) => isPublished(b))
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
    : `${booksInTrack(t.id).length} BOOKS`;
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
          <a class="schematic-node" href="/science" data-schematic-node data-label="SCIENCE // FREE RESOURCES" data-starter="The Feynman Lectures on Physics">
            <span class="schematic-shelf">SHELF SCI</span>
            <span class="schematic-name">Free Science Resources</span>
            <span class="schematic-count">${scienceResources.length} SOURCES</span>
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

function spineBookMarkup(b, t) {
  const face = bookSpineFace(b, t);
  const href = isPublished(b) ? guideHref(b) : '/library';
  return `            <a class="spine arch-spine" href="${esc(href)}" data-spine-book data-reading-slug="${esc(b.slug)}" data-track="${esc(face.trackName)}" data-title="${esc(String(b.title).toUpperCase())}" data-author="${esc(String(b.author).toUpperCase())}" style="${spineStyle(face)}" title="${esc(b.title)} — ${esc(b.author)}" aria-label="${esc(b.title)} — ${esc(b.author)}">
              ${face.html}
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
      .filter((b) => b.tracks[0] === id)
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
${BOOKCASE_SHELVES.map((shelf) => `          <div class="arch-shelf" data-shelf-slugs="${esc(shelf.books.map(({ b }) => b.slug).join(','))}">
            <div class="arch-shelf-rail">
              <div class="arch-shelf-rail-top">
                <span class="arch-shelf-label">${esc(shelf.label)}</span>
                <span class="arch-shelf-meta">
                  <span class="arch-shelf-read" data-shelf-read hidden></span>
                  <span class="arch-shelf-count">${shelf.books.length} VOLUMES</span>
                </span>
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

const graphCoreBooks = coreBooks;
const graphNodeIds = new Set(graphCoreBooks.map((b) => b.slug));
const SCIENCE_HUB_ID = 'science-hub';
graphNodeIds.add(SCIENCE_HUB_ID);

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
    .filter((b) => b.tracks[0] === t.id && graphNodeIds.has(b.slug));
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i].slug;
    const c = list[i + 1].slug;
    const key = [a, c].sort().join('|');
    if (refEdgeKeys.has(key)) continue;
    seqEdges.push({ source: a, target: c, kind: 'seq' });
  }
}

const PHYSICS_CORE_SLUGS = new Set(['hawking-brief-history', 'laughlin-different-universe']);

// Soft links from science-adjacent books into the science hub.
for (const b of graphCoreBooks) {
  if (!b.hasGuide) continue;
  const src = read(b.guidePath);
  const citesScience = /\/science\b/.test(src) || /\[\[\/science\]\]/.test(src) || /\[\[feynman-/.test(src) || PHYSICS_CORE_SLUGS.has(b.slug);
  if (citesScience) {
    const key = [b.slug, SCIENCE_HUB_ID].sort().join('|');
    if (!refEdgeKeys.has(key)) {
      refEdgeKeys.add(key);
      refEdges.push({ source: b.slug, target: SCIENCE_HUB_ID, kind: 'ref' });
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
  science: { x: 860, y: 340 },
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
    .filter((b) => b.tracks[0] === t.id);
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
const scienceCenter = CLUSTER_LAYOUT.science;
graphLabels.push({ text: 'SCI', code: 'SCI', x: scienceCenter.x, y: scienceCenter.y - 36 });
graphNodes.push({
  id: SCIENCE_HUB_ID,
  title: 'Free Science Resources',
  author: 'Caltech, OpenStax, and others',
  callNo: 'SCI',
  code: 'SCI',
  shelf: 'SHELF SCI',
  trackId: 'science',
  fill: '#1f2f4d',
  border: '#385385',
  href: '/science',
  blurb: 'Free textbooks, lectures, and courses you can read at the source.',
  thesis: 'Free textbooks, lectures, and courses you can read at the source.',
  hub: true,
  x: scienceCenter.x,
  y: scienceCenter.y,
});

// edgeCount is the curated cross-reference count before hub soft-links appended above.
const curatedEdgeCount = edgeCount;
const graphData = {
  nodes: graphNodes,
  edges: [...refEdges, ...seqEdges],
  labels: graphLabels,
  edgeCount: curatedEdgeCount,
};

function libraryTrackChips() {
  return `<div class="filter-chips" role="group" aria-label="Show books from">
          <button type="button" class="filter-chip is-active" data-track="all" aria-pressed="true">All</button>
${bookTracks.map((t) => {
    const cloth = SPINE_CLOTH_BY_TRACK[t.id];
    return `          <button type="button" class="filter-chip" data-track="${t.id}" aria-pressed="false" style="--track-fill:${cloth.fill};--track-border:${cloth.border}">${esc(t.name.replace(/^The /, ''))}</button>`;
  }).join('\n')}
        </div>`;
}

function pathCardMarkup(p, { compact = false } = {}) {
  const slugs = (p.steps || []).map((s) => s.slug).join(',');
  const n = (p.steps || []).length;
  if (compact) {
    return `        <a class="path-row" href="/paths/${esc(p.slug)}" data-path-slugs="${esc(slugs)}">
          <span class="path-row-kicker">PATH ${esc(p.number)}</span>
          <span class="path-row-title">${esc(p.title)}</span>
          <span class="path-row-meta">${n} BOOKS</span>
          <span class="path-row-progress" data-path-progress>0 / ${n} READ</span>
        </a>`;
  }
  return `        <a class="path-card" href="/paths/${esc(p.slug)}" data-path-slugs="${esc(slugs)}">
          <span class="path-card-kicker">PATH ${esc(p.number)}</span>
          <span class="path-card-title">${esc(p.title)}</span>
          <span class="path-card-meta">${n} BOOKS</span>
          <span class="path-card-goal">${esc(p.goal)}</span>
          <span class="path-card-progress" data-path-progress>0 / ${n} READ</span>
        </a>`;
}

function shelfTrackNameLines(name) {
  const text = String(name || '').trim();
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 2) return [text];
  const target = text.length / 2;
  let acc = '';
  let splitAt = 1;
  let best = Infinity;
  for (let i = 0; i < words.length - 1; i++) {
    acc = acc ? `${acc} ${words[i]}` : words[i];
    const delta = Math.abs(acc.length - target);
    if (delta < best) {
      best = delta;
      splitAt = i + 1;
    }
  }
  return [words.slice(0, splitAt).join(' '), words.slice(splitAt).join(' ')];
}

function shelfTrackNameMarkup(name) {
  const lines = shelfTrackNameLines(name);
  const wrap = lines.length > 1 ? ' is-wrapped' : '';
  return `<span class="shelf-spine-code${wrap}">${lines.map((line) => `<span class="shelf-spine-code-line">${esc(line)}</span>`).join('')}</span>`;
}

function libraryShelfBar() {
  const spines = [
    ...shelvesByRank.map((t) => {
      const count = booksInTrack(t.id).length;
      const cloth = SPINE_CLOTH_BY_TRACK[t.id] || { fill: '#272624', border: '#3f3d3a' };
      return { id: t.id, code: t.code, name: shortTrackName(t), shelfIndex: t.shelfIndex, shelfLabel: t.shelfLabel, count, fill: cloth.fill, border: cloth.border };
    }),
  ];
  return `<div class="shelf-bar" aria-label="Browse by track" data-shelf-bar>
${spines.map((s, i) => {
    const h = 184 + ((i * 11) % 20);
    return `        <button type="button" class="shelf-spine" data-track="${esc(s.id)}" style="--spine-h:${h}px;--spine-cloth:${s.fill};--spine-border:${s.border}" aria-pressed="false" aria-label="${esc(s.name)}, ${s.count} books" title="${esc(s.name)}">
          ${shelfTrackNameMarkup(s.name)}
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
    .replace(/\[\[(\/?[a-z0-9/-]+)\]\]/g, (_, target) => (wikiPlainTitle(target) || target.replace(/-/g, ' ')))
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
for (const resource of scienceResources) {
  searchIndexItems.push(searchIndexItem({
    kind: 'SCIENCE',
    title: resource.title,
    author: resource.source,
    track: resource.subject,
    fill: resource.color,
    border: resource.color,
    href: '/science',
    text: `${resource.subject} ${resource.title} ${resource.source} ${resource.reason}`.replace(/\s+/g, ' ').trim(),
  }));
}
const searchKindCounts = searchIndexItems.reduce((acc, item) => {
  acc[item.kind] = (acc[item.kind] || 0) + 1;
  return acc;
}, {});
if (searchIndexItems.length !== 112) errors.push(`search index: expected 112 items, found ${searchIndexItems.length}`);
if ((searchKindCounts.BOOK || 0) !== 102) errors.push(`search index: expected 102 BOOK items, found ${searchKindCounts.BOOK || 0}`);
if ((searchKindCounts.SCIENCE || 0) !== 10) errors.push(`search index: expected 10 SCIENCE items, found ${searchKindCounts.SCIENCE || 0}`);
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
  books: Object.fromEntries(coreBooks.map((b) => {
    const track = trackById.get(b.tracks[0]);
    return [b.slug, {
      title: b.title,
      trackId: b.tracks[0],
      track: track ? shortTrackName(track).toUpperCase() : '',
      href: isPublished(b) ? guideHref(b) : '/library',
    }];
  })),
  tracks: Object.fromEntries(bookTracks.map((t) => [
    t.id,
    booksInTrack(t.id).filter((b) => b.tracks[0] === t.id).map((b) => b.slug),
  ])),
};
const pathsManifestJson = Buffer.from(JSON.stringify(pathsManifest));
const pathsManifestName = `paths-data.${contentHash(pathsManifestJson)}.json`;

const studyManifest = {
  books: Object.fromEntries(coreBooks.filter(isPublished).map((b) => {
    const items = studyPromptsBySlug[b.slug] && studyPromptsBySlug[b.slug].testYourself;
    return [b.slug, {
      title: b.title,
      author: b.author,
      href: guideHref(b),
      questions: Array.isArray(items)
        ? items.map((item) => ({ question: item.question, answer: item.answer }))
        : [],
    }];
  })),
};
const studyManifestJson = Buffer.from(JSON.stringify(studyManifest));
const studyManifestName = `study-data.${contentHash(studyManifestJson)}.json`;

function continueBarMarkup() {
  return `<p class="continue-bar" data-continue-bar data-paths-src="/${pathsManifestName}" hidden>
    <span class="continue-bar-inner">
      <a data-continue-link href="/library" hidden>CONTINUE →</a>
      <a class="continue-bar-study" href="/study">STUDY</a>
    </span>
  </p>`;
}
vars.continue_bar = continueBarMarkup();

const HOME_SCRIPTS = `
  <script src="${assetHref('spine-wall.js')}" defer></script>
  <script src="${assetHref('spine-fit.js')}" defer></script>
  <script src="${assetHref('curriculum-map.js')}" defer></script>`;

const STATIC_PAGES = [
  { src: 'index.html', title: `${SITE} — No credentials. All knowledge.`, active: 'home',
    head: HOME_SCRIPTS,
    description: `${coreBooks.length} primary books and free science resources—self-directed, zero fluff.`,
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

const GRAPH_FILTERS = ['ALL', ...bookTracks.map((t) => t.code), 'SCI'];
const GRAPH_CLOTH_BY_CODE = Object.fromEntries([
  ...bookTracks.map((t) => [t.code, SPINE_CLOTH_BY_TRACK[t.id]]),
  ['SCI', { fill: '#1f2f4d', border: '#385385' }],
]);
const GRAPH_FILTER_LABELS = Object.fromEntries([
  ['ALL', 'All'],
  ...bookTracks.map((t) => [t.code, shortTrackName(t)]),
  ['SCI', 'Science'],
]);
const graphFilterChips = GRAPH_FILTERS.map((code, i) => {
  const label = GRAPH_FILTER_LABELS[code] || code;
  const active = i === 0 ? ' is-active' : '';
  const pressed = i === 0 ? 'true' : 'false';
  const cloth = GRAPH_CLOTH_BY_CODE[code];
  const style = cloth ? ` style="--track-fill:${cloth.fill};--track-border:${cloth.border}"` : '';
  return `          <button type="button" class="filter-chip${active}" data-graph-filter="${code}" aria-pressed="${pressed}"${style}>${esc(label)}</button>`;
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

// ---------- science resources ----------

function scienceResourceCard(resource) {
  const more = (resource.more || []).map((extra) =>
    `<a class="science-resource-more-link" href="${esc(extra.url)}" target="_blank" rel="noopener noreferrer">${esc(extra.label)} ↗</a>`
  ).join('');
  const moreHtml = more
    ? `<p class="science-resource-more">Also free: ${more}</p>`
    : '';
  return `        <article class="science-resource-card">
          <div class="science-resource-top">
            <p class="science-resource-subject"><span class="science-resource-swatch" style="background:${esc(resource.color)}" aria-hidden="true"></span>${esc(resource.subject)}</p>
            <p class="science-resource-source">${esc(resource.source)}</p>
          </div>
          <h2 class="science-resource-title">${esc(resource.title)}</h2>
          <p class="science-resource-reason">${esc(resource.reason)}</p>
          ${moreHtml}
          <a class="science-resource-cta" href="${esc(resource.url)}" target="_blank" rel="noopener noreferrer">READ FREE ↗</a>
        </article>`;
}

pages.set('science.html', layout({
  title: `Science — Free Science Resources — ${SITE}`,
  active: 'science',
  description: 'Free science resources: textbooks, lectures, and courses you can read at the source, including the Feynman Lectures, OpenStax, 3Blue1Brown, and MIT OpenCourseWare.',
  canonicalPath: '/science',
  body: `
  <div class="hero science-hero">
    <div class="wrap">
      <p class="kicker">// FIRST PRINCIPLES</p>
      <h1>Free Science Resources</h1>
      <p class="lede">A small directory of free textbooks, lectures, and courses. Read the originals. Keep the claim.</p>
    </div>
  </div>

  <section class="science-resources">
    <div class="wrap">
      <div class="science-resource-grid">
${scienceResources.map((resource) => scienceResourceCard(resource)).join('\n')}
      </div>
    </div>
  </section>`,
}));

// ---------- library ----------

pages.set('library.html', layout({
  title: `Library — ${SITE}`,
  active: 'library',
  head: `\n  <script src="${assetHref('library.js')}" defer></script>\n  <script src="${assetHref('spine-fit.js')}" defer></script>` + PROGRESS_SCRIPT,
  description: `Browse ${coreBooks.length} books across ${bookTracks.length} tracks, plus free science resources. Published reading guides are linked; drafts are listed without a page yet.`,
  canonicalPath: '/library',
  body: `
  ${continueBarMarkup()}
  <div class="hero library-hero">
    <div class="wrap">
      <p class="kicker">The library</p>
      <h1>Every book, by track.</h1>
      <p class="lede">${coreBooks.length} books across ${bookTracks.length} tracks, plus free science resources.</p>
      ${libraryShelfBar()}
      <p class="library-filter-status" data-library-filter-status hidden aria-live="polite">
        <span data-library-filter-label></span>
        <button type="button" class="library-filter-clear" data-library-filter-clear>CLEAR</button>
      </p>
      <div class="library-search">
        <label class="sr-only" for="library-search">Search books</label>
        <input id="library-search" type="search" placeholder="Search books…" autocomplete="off" />
      </div>
      <div class="library-track-chips" data-library-track-chips>
        ${libraryTrackChips()}
      </div>
    </div>
  </div>

  <section class="library-paths" id="reading-paths">
    <div class="wrap">
      <p class="kicker">READING PATHS</p>
${(() => {
    const featured = readingPaths.find((p) => p.slug === 'foundations') || readingPaths[0];
    const rest = readingPaths.filter((p) => p !== featured);
    return `      <div class="library-path-featured">
${featured ? pathCardMarkup(featured) : ''}
      </div>
      <div class="library-path-rows">
${rest.map((p) => pathCardMarkup(p, { compact: true })).join('\n')}
      </div>`;
  })()}
    </div>
  </section>

  <section class="library-filter">
    <div class="wrap">
      <div class="filter-bar" data-filter-bar>
        ${libraryTrackChips()}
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
${bookTracks.map((t) => `        <div class="toc-track" id="${t.id}" data-track-label="${esc(t.name)}" data-track-short="${esc(shortTrackName(t))}">
          <h2><a href="${trackHref(t)}">${t.label} — ${esc(t.name)}</a></h2>
          <p class="desc">${esc(t.description)}</p>
          <div class="library-shelf">
            <ul class="toc-list">
${booksInTrack(t.id).map((b) => '            ' + libraryBookItem(b, t)).join('\n')}
            </ul>
            <div class="arch-shelf-plank" aria-hidden="true"></div>
          </div>
        </div>`).join('\n\n')}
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
      <li>OpenStax textbooks linked from the <a href="/science">Science</a> page, including <cite>Biology 2e</cite> by Mary Ann Clark, Matthew Douglas, and Jung Choi, are free at <a href="https://openstax.org/" rel="noopener">openstax.org</a>. Textbook content is licensed <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" rel="license noopener">CC BY-NC-SA 4.0</a>.</li>
    </ul>
  </article>`,
}));

// ---------- guides ----------

// Minimal Markdown: ## / ### headings, "- " bullets, paragraphs, *em*, [text](url),
// [[slug]] for a book in the data file (linked if published, plain title if draft),
// and [[/science]] (or another internal path) for a site page.
function retiredScienceTitle(slug) {
  if (slug === 'feynman-lectures-1') return 'The Feynman Lectures on Physics, Volume I';
  if (slug === 'feynman-lectures-2') return 'The Feynman Lectures on Physics, Volume II';
  if (slug === 'feynman-lectures-3') return 'The Feynman Lectures on Physics, Volume III';
  if (/^feynman-/.test(slug)) return 'The Feynman Lectures on Physics';
  return null;
}

function internalPageTitle(href) {
  const path = String(href || '').replace(/\/+$/, '') || '/';
  if (path === '/') return SITE;
  if (path === '/library') return 'Library';
  if (path === '/graph') return 'Graph';
  if (path === '/science') return 'Free Science Resources';
  if (path === '/mission') return 'Mission';
  if (path === '/credits') return 'Credits';
  if (path === '/study') return 'Study';
  const track = path.match(/^\/tracks\/([a-z0-9-]+)$/);
  if (track) {
    const t = trackById.get(track[1]);
    return t ? t.name : null;
  }
  const readingPath = path.match(/^\/paths\/([a-z0-9-]+)$/);
  if (readingPath) {
    const p = pathBySlug.get(readingPath[1]);
    return p ? p.title : null;
  }
  const reading = path.match(/^\/readings\/([a-z0-9-]+)$/);
  if (reading) {
    const b = bookBySlug.get(reading[1]);
    return b && isPublished(b) && !b.hidden ? b.title : null;
  }
  return null;
}

function wikiPlainTitle(target) {
  if (String(target).startsWith('/')) return internalPageTitle(target);
  return retiredScienceTitle(target) || bookBySlug.get(target)?.title || null;
}

function inline(s, ctx) {
  return esc(s)
    .replace(/\[\[(\/?[a-z0-9/-]+)\]\]/g, (m, target) => {
      if (target.startsWith('/')) {
        const title = internalPageTitle(target);
        if (!title) { errors.push(`${ctx}: [[${target}]] is not an internal page`); return m; }
        return `<a href="${esc(target)}">${esc(title)}</a>`;
      }
      const retired = retiredScienceTitle(target);
      if (retired) return `<a href="/science"><em>${esc(retired)}</em></a>`;
      const b = bookBySlug.get(target);
      if (!b) { errors.push(`${ctx}: [[${target}]] is not a book in data/curriculum.json`); return m; }
      return isPublished(b) && !b.hidden ? `<a href="${guideHref(b)}"><em>${esc(b.title)}</em></a>` : `<em>${esc(b.title)}</em>`;
    })
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/href="\/readings\/feynman-[^"]*"/g, 'href="/science"')
    .replace(/\*\*([^\*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\*\w])\*([^\*\n]+)\*(?![\*\w])/g, '$1<em>$2</em>');
}

function stripMdHeading(s) {
  return s
    .replace(/\[\[(\/?[a-z0-9/-]+)\]\]/g, (_, target) => (wikiPlainTitle(target) || target))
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

function guideBylineHtml(b) {
  const text = `${esc(b.author)}, ${esc(b.year)}`;
  const first = authorByName.get(splitAuthors(b.author)[0]);
  if (!first || !first.portrait) return `<p class="byline">${text}</p>`;
  const face = `<img class="byline-portrait" src="../${esc(first.portrait)}" alt="" width="32" height="32" decoding="async" />`;
  return `<p class="byline"><span class="byline-portraits">${face}</span><span class="byline-text">${text}</span></p>`;
}

books.filter(isPublished).forEach((b) => {
  const src = read(b.guidePath);
  const { html: rawGuideBody, toc } = markdown(src, b.guidePath);
  const guideBody = wrapLimitsSection(rawGuideBody);
  const tocHtml = buildToc(toc);
  const tracksOf = b.tracks.map((id) => trackById.get(id));
  const { prev, next } = readingNeighbors(b);
  const minutes = estimateReadMinutes(src);
  const dossier = guideDossierBar(b, minutes);
  const cloth = trackCloth(b.tracks[0]);
  const kickerLinks = tracksOf.map((t) => `<a href="${trackHref(t)}">${t.label} — ${esc(t.name)}</a>`).join(' · ');
  const kicker = `${trackSwatchHtml(cloth)}${kickerLinks}`;
  pages.set(`readings/${b.slug}.html`, layout({
    title: `${b.title} — ${SITE}`,
    prefix: '../',
    active: 'library',
    head: PROGRESS_SCRIPT_NESTED + STUDY_SCRIPT_NESTED,
    description: guideMetaDescription(src, b),
    canonicalPath: `/readings/${b.slug}`,
    ogType: 'article',
    body: `
  <article class="reading guide wrap" data-reading-page="${esc(b.slug)}">
    <p class="kicker kicker-with-track">${kicker}</p>
    <h1>${esc(b.title)}</h1>
    <div class="reading-meta">
      ${guideBylineHtml(b)}
    </div>
    ${dossier}
${tocHtml}
    <div class="guide-body">
${guideBody}
    </div>
${readAgainstHtml(b.slug)}
${testYourselfHtml(b.slug)}
    ${studyActions(b.slug)}
${guideNoteHtml(b.slug)}
${studyIoHtml()}
    <p class="guide-study-link"><a href="/study">STUDY →</a></p>
${guideNavHtml(prev, next)}
    <nav class="path-strip" data-path-strip data-reading-slug="${esc(b.slug)}" data-paths-src="/${pathsManifestName}" hidden aria-label="Reading path"></nav>
  </article>`,
  }));
});

pages.set('study.html', layout({
  title: `Study — ${SITE}`,
  head: PROGRESS_SCRIPT + STUDY_SCRIPT + STUDY_PAGE_SCRIPT,
  description: 'Review Test Yourself questions from books you marked read, and reread the notes you wrote on the guides.',
  canonicalPath: '/study',
  noindex: true,
  body: `
  ${continueBarMarkup()}
  <div class="hero study-hero">
    <div class="wrap">
      <p class="kicker">// STUDY</p>
      <h1>Review and notes.</h1>
      <p class="lede">Questions from books you marked read, and the notes you wrote on the guides.</p>
    </div>
  </div>

  <section class="study-page">
    <div class="wrap" data-study-page data-study-src="/${studyManifestName}">
      <div class="study-tabs" role="tablist" aria-label="Study">
        <button type="button" class="study-tab is-active" role="tab" id="study-tab-review" aria-controls="study-panel-review" aria-selected="true" tabindex="0">REVIEW</button>
        <button type="button" class="study-tab" role="tab" id="study-tab-notes" aria-controls="study-panel-notes" aria-selected="false" tabindex="-1">NOTES</button>
      </div>
      <div class="study-panel" role="tabpanel" id="study-panel-review" aria-labelledby="study-tab-review" data-study-review>
        <p class="study-empty">Loading review…</p>
      </div>
      <div class="study-panel" role="tabpanel" id="study-panel-notes" aria-labelledby="study-tab-notes" data-study-notes hidden>
        <p class="study-empty">Loading notes…</p>
      </div>
    </div>
  </section>`,
}));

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
fs.writeFileSync(path.join(OUT, studyManifestName), studyManifestJson);

const hashedPublic = new Set([
  'styles.css', 'progress.js', 'library.js',
  'spine-wall.js', 'spine-fit.js', 'curriculum-map.js', 'graph.js', 'hero-graph.js', 'search.js', 'study.js',
  'study-page.js',
]);
for (const name of fs.readdirSync(path.join(ROOT, 'public'))) {
  if (hashedPublic.has(name)) continue;
  fs.cpSync(path.join(ROOT, 'public', name), path.join(OUT, name), { recursive: true });
}
fs.copyFileSync(path.join(OUT, 'apple-touch-icon.png'), path.join(OUT, 'apple-touch-icon-precomposed.png'));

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
  '/study',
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
