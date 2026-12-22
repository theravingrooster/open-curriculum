#!/usr/bin/env node
// Fails if any internal link or asset reference in dist/ is broken.
// Resolves links the way Vercel serves the site (cleanUrls, vercel.json rewrites)
// and checks #fragments against element ids. Also fails if built HTML still emits
// internal .html hrefs (those cause 308 redirects under cleanUrls).
// Run after the build: node scripts/check-links.js
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
if (!fs.existsSync(DIST)) { console.error('dist/ not found. Run `node build.js` first.'); process.exit(1); }

const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
const routed = new Set([...(vercel.rewrites || []), ...(vercel.redirects || [])].map((r) => r.source));

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p); else files.push(p);
  }
})(DIST);

const ids = new Map();
function idsOf(file) {
  if (!ids.has(file)) {
    const html = fs.readFileSync(file, 'utf8');
    ids.set(file, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
  }
  return ids.get(file);
}

// Resolve a filesystem path the way cleanUrls serves it:
//   /           → dist/index.html
//   /foo        → dist/foo.html or dist/foo/index.html
//   /foo.html   → dist/foo.html (legacy; still resolvable)
function resolve(target) {
  const candidates = target.endsWith('/') || target === DIST || target === DIST + path.sep
    ? [path.join(target, 'index.html')]
    : [target, target + '.html', path.join(target, 'index.html')];
  return candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
}

const broken = [];
const htmlHrefs = [];
let checked = 0;
for (const file of files) {
  const ext = path.extname(file);
  if (ext !== '.html' && ext !== '.css') continue;
  const src = fs.readFileSync(file, 'utf8');
  const refs = ext === '.html'
    ? [...src.matchAll(/\s(?:href|src)="([^"]*)"/g)].map((m) => m[1])
    : [...src.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((m) => m[1]);
  for (const raw of refs) {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(raw)) continue; // external, mailto:, data:
    checked++;
    const ref = raw.replace(/&amp;/g, '&');
    const [pathPart, frag] = ref.split('#');
    const clean = decodeURIComponent(pathPart.split('?')[0]);
    const rel = path.relative(ROOT, file);
    // Vercel Web Analytics is served at runtime, not from dist/.
    if (clean === '/_vercel/insights/script.js') continue;

    // Internal page links should be extensionless (assets like styles.css are fine).
    if (ext === '.html' && /\.html(?:$|[?#])/i.test(raw) && !/\.(?:css|js|svg|png|jpg|jpeg|gif|webp|ico)(?:$|[?#])/i.test(raw)) {
      htmlHrefs.push(`${rel}: ${raw}`);
    }

    if (clean === '' && frag === undefined) { broken.push(`${rel}: empty link`); continue; }
    let target;
    if (clean === '') target = file;
    else {
      const abs = clean.startsWith('/')
        ? path.join(DIST, clean === '/' ? '' : clean)
        : path.join(path.dirname(file), clean);
      if (!abs.startsWith(DIST)) { broken.push(`${rel}: ${raw} (outside the site)`); continue; }
      const urlPath = '/' + path.relative(DIST, abs).split(path.sep).join('/').replace(/\/$/, '');
      const urlPathSlash = urlPath === '/' ? '/' : urlPath;
      target = resolve(abs === DIST ? DIST + path.sep : abs);
      if (!target && (routed.has(urlPathSlash) || routed.has(urlPathSlash + '/'))) continue;
    }
    if (!target) { broken.push(`${rel}: ${raw}`); continue; }
    if (frag && target.endsWith('.html') && !idsOf(target).has(frag)) {
      // /science#physics and /science#biology are tab routes handled in science.js.
      // The panels themselves use panel-physics / panel-biology so native hash
      // scrolling does not jump past the header and tab switcher.
      const sciencePage = path.join(DIST, 'science.html');
      const scienceTabHash = target === sciencePage && (frag === 'physics' || frag === 'biology');
      if (!scienceTabHash) broken.push(`${rel}: ${raw} (no id="${frag}")`);
    }
  }
}

if (htmlHrefs.length) {
  console.error(`Link check failed: ${htmlHrefs.length} internal .html href(s) (use extensionless URLs)\n` +
    htmlHrefs.slice(0, 40).map((b) => '  ✗ ' + b).join('\n') +
    (htmlHrefs.length > 40 ? `\n  … and ${htmlHrefs.length - 40} more` : ''));
  process.exit(1);
}

if (broken.length) {
  console.error(`Link check failed: ${broken.length} broken internal link(s)\n` + broken.map((b) => '  ✗ ' + b).join('\n'));
  process.exit(1);
}
console.log(`Link check passed: ${checked} internal links in ${files.length} files`);
