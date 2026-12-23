// Study progress: marks reading guides read in localStorage (key oc-read-slugs).
(function () {
  const KEY = 'oc-read-slugs';
  const LAST_KEY = 'oc-last-slug';
  let continueCatalog = null;

  function loadLastSlug() {
    try {
      return localStorage.getItem(LAST_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  function saveLastSlug(slug) {
    if (!slug) return;
    try {
      localStorage.setItem(LAST_KEY, slug);
    } catch (e) { /* private browsing */ }
  }

  function loadSlugs() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((s) => typeof s === 'string') : [];
    } catch (e) {
      return [];
    }
  }

  function saveSlugs(slugs) {
    try {
      localStorage.setItem(KEY, JSON.stringify(slugs));
    } catch (e) { /* private browsing */ }
  }

  function setRead(slug, read) {
    let slugs = loadSlugs();
    const has = slugs.includes(slug);
    if (read && !has) slugs = [...slugs, slug];
    else if (!read && has) slugs = slugs.filter((s) => s !== slug);
    else return loadSlugs();
    saveSlugs(slugs);
    return slugs;
  }

  function padStep(n) {
    return String(n).padStart(2, '0');
  }

  function splitSlugs(raw) {
    return String(raw || '').split(',').map((s) => s.trim()).filter(Boolean);
  }

  function updateToggle(btn, read) {
    btn.setAttribute('aria-pressed', read ? 'true' : 'false');
    btn.classList.toggle('is-read', read);
    if (btn.classList.contains('path-read-check')) {
      const title = btn.getAttribute('data-book-title') || 'book';
      btn.setAttribute('aria-label', read ? `${title} read` : `Mark ${title} read`);
      return;
    }
    if (btn.classList.contains('path-strip-toggle')) {
      btn.textContent = read ? 'READ ✓' : 'MARK READ';
      return;
    }
    btn.textContent = read ? '✓ Read' : 'Mark read';
  }

  function pathReadCount(list, slugs) {
    return list.filter((s) => slugs.includes(s)).length;
  }

  function applyPathProgress(slugs) {
    document.querySelectorAll('[data-path-slugs]').forEach((el) => {
      const list = splitSlugs(el.getAttribute('data-path-slugs'));
      if (!list.length) return;
      const read = pathReadCount(list, slugs);
      const label = `${read} / ${list.length} READ`;
      el.querySelectorAll('[data-path-progress]').forEach((node) => {
        node.textContent = label;
      });
      if (el.hasAttribute('data-path-progress')) el.textContent = label;
    });

    document.querySelectorAll('[data-path-page]').forEach((page) => {
      const list = splitSlugs(page.getAttribute('data-path-slugs'));
      const pathSlug = page.getAttribute('data-path-slug') || '';
      const read = pathReadCount(list, slugs);
      const fill = page.querySelector('[data-path-bar-fill]');
      const bar = page.querySelector('[data-path-bar]');
      const pct = list.length ? Math.round((read / list.length) * 100) : 0;
      if (fill) fill.style.width = `${pct}%`;
      if (bar) {
        bar.setAttribute('aria-valuenow', String(read));
        bar.setAttribute('aria-valuemax', String(list.length));
      }
      const cta = page.querySelector('[data-path-cta]');
      if (!cta || !list.length) return;
      const firstUnread = list.findIndex((s) => !slugs.includes(s));
      if (read === 0) {
        cta.textContent = 'START STEP 01 →';
        cta.setAttribute('href', `/readings/${list[0]}?path=${encodeURIComponent(pathSlug)}`);
      } else if (firstUnread === -1) {
        cta.textContent = 'REVIEW STEP 01 →';
        cta.setAttribute('href', `/readings/${list[0]}?path=${encodeURIComponent(pathSlug)}`);
      } else {
        cta.textContent = `CONTINUE STEP ${padStep(firstUnread + 1)} →`;
        cta.setAttribute('href', `/readings/${list[firstUnread]}?path=${encodeURIComponent(pathSlug)}`);
      }
    });
  }

  function apply(slugs) {
    const show = slugs.length > 0;
    document.querySelectorAll('.read-toggle').forEach((btn) => {
      const slug = btn.getAttribute('data-reading-slug');
      if (!slug) return;
      updateToggle(btn, slugs.includes(slug));
    });
    document.querySelectorAll('a[data-reading-slug]').forEach((link) => {
      const slug = link.getAttribute('data-reading-slug');
      link.classList.toggle('is-read', show && slugs.includes(slug));
    });
    document.querySelectorAll('.reading-progress-counter[data-track-slugs]').forEach((el) => {
      const list = (el.getAttribute('data-track-slugs') || '').split(',').filter(Boolean);
      if (!show || list.length === 0) {
        el.textContent = '';
        el.hidden = true;
        return;
      }
      const read = list.filter((s) => slugs.includes(s)).length;
      el.textContent = `${read} / ${list.length} read`;
      el.hidden = false;
    });
    document.querySelectorAll('a.track[data-track-slugs]').forEach((card) => {
      let badge = card.querySelector('.track-progress-badge');
      const list = (card.getAttribute('data-track-slugs') || '').split(',').filter(Boolean);
      if (!show || list.length === 0) {
        if (badge) badge.remove();
        return;
      }
      const read = list.filter((s) => slugs.includes(s)).length;
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'track-progress-badge';
        card.querySelector('.n')?.appendChild(badge);
      }
      badge.textContent = `${read} / ${list.length}`;
    });
    applyPathProgress(slugs);
    applyShelfRead(slugs);
    applyContinue(slugs);
  }

  function applyShelfRead(slugs) {
    const show = slugs.length > 0;
    document.querySelectorAll('[data-shelf-slugs]').forEach((shelf) => {
      const node = shelf.querySelector('[data-shelf-read]');
      if (!node) return;
      if (!show) {
        node.textContent = '';
        node.hidden = true;
        return;
      }
      const list = splitSlugs(shelf.getAttribute('data-shelf-slugs'));
      const read = list.filter((s) => slugs.includes(s)).length;
      node.textContent = `${read} READ`;
      node.hidden = false;
    });
  }

  function pathRecency(path, slugs) {
    let best = -1;
    (path.steps || []).forEach((slug) => {
      const i = slugs.lastIndexOf(slug);
      if (i > best) best = i;
    });
    return best;
  }

  function continueTarget(slugs) {
    if (!slugs.length || !continueCatalog) return null;
    const books = continueCatalog.books || {};
    const started = (continueCatalog.paths || [])
      .filter((p) => (p.steps || []).some((s) => slugs.includes(s)))
      .sort((a, b) => pathRecency(b, slugs) - pathRecency(a, slugs));
    for (const path of started) {
      const idx = (path.steps || []).findIndex((s) => !slugs.includes(s));
      if (idx < 0) continue;
      const slug = path.steps[idx];
      const book = books[slug];
      if (!book) continue;
      return {
        href: `/readings/${slug}?path=${encodeURIComponent(path.slug)}`,
        label: `PATH ${path.number} · STEP ${padStep(idx + 1)} — ${book.title}`,
      };
    }
    const last = loadLastSlug() || slugs[slugs.length - 1];
    const lastBook = books[last];
    const trackId = lastBook && lastBook.trackId;
    const trackSlugs = (trackId && continueCatalog.tracks && continueCatalog.tracks[trackId]) || [];
    const nextInTrack = trackSlugs.find((s) => !slugs.includes(s) && books[s] && books[s].href !== '/library');
    const fallback = nextInTrack || Object.keys(books).find((s) => !slugs.includes(s) && books[s] && books[s].href !== '/library');
    if (!fallback) return null;
    const book = books[fallback];
    return {
      href: book.href || `/readings/${fallback}`,
      label: `${book.track} · NEXT — ${book.title}`,
    };
  }

  function hasNotes() {
    try {
      const raw = localStorage.getItem('oc-notes');
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
      return Object.keys(parsed).some((slug) => typeof parsed[slug] === 'string' && parsed[slug].trim());
    } catch (e) {
      return false;
    }
  }

  function applyContinue(slugs) {
    const bar = document.querySelector('[data-continue-bar]');
    if (!bar) return;
    const link = bar.querySelector('[data-continue-link]');
    const target = continueTarget(slugs);
    if (target && link) {
      link.setAttribute('href', target.href);
      link.replaceChildren();
      const prefix = document.createElement('span');
      prefix.className = 'continue-bar-prefix';
      prefix.textContent = 'CONTINUE // ';
      link.appendChild(prefix);
      link.appendChild(document.createTextNode(target.label));
      const arrow = document.createElement('span');
      arrow.className = 'continue-bar-arrow';
      arrow.textContent = ' →';
      link.appendChild(arrow);
      link.hidden = false;
    } else if (link) {
      link.hidden = true;
    }
    const studyLink = bar.querySelector('.continue-bar-study');
    const onStudy = /^\/study\/?$/.test(location.pathname);
    if (studyLink) studyLink.hidden = onStudy;
    const showStudy = !!(studyLink && !studyLink.hidden && (slugs.length || hasNotes() || target));
    bar.hidden = !(target || showStudy);
  }

  function loadContinue() {
    const bar = document.querySelector('[data-continue-bar]');
    if (!bar) return;
    const src = bar.getAttribute('data-paths-src');
    if (!src) return;
    fetch(src).then((res) => (res.ok ? res.json() : null)).then((manifest) => {
      if (!manifest) return;
      continueCatalog = manifest;
      apply(loadSlugs());
    }).catch(() => { /* offline or missing manifest */ });
  }

  function setGuideReadTogglesHidden(hidden) {
    document.querySelectorAll('.guide-study-actions .read-toggle').forEach((btn) => {
      btn.hidden = hidden;
    });
  }

  function renderPathStrip(manifest) {
    const strip = document.querySelector('[data-path-strip]');
    if (!strip || !manifest || !Array.isArray(manifest.paths)) {
      setGuideReadTogglesHidden(false);
      return;
    }
    const pathSlug = new URLSearchParams(window.location.search || '').get('path');
    if (!pathSlug) {
      setGuideReadTogglesHidden(false);
      return;
    }
    const path = manifest.paths.find((p) => p && p.slug === pathSlug);
    if (!path || !Array.isArray(path.steps) || !path.steps.length) {
      setGuideReadTogglesHidden(false);
      return;
    }
    const bookSlug = strip.getAttribute('data-reading-slug');
    const idx = path.steps.indexOf(bookSlug);
    if (idx < 0) {
      setGuideReadTogglesHidden(false);
      return;
    }
    const total = path.steps.length;
    const stepNo = padStep(idx + 1);
    const totalNo = padStep(total);
    const prevSlug = idx > 0 ? path.steps[idx - 1] : null;
    const nextSlug = idx < total - 1 ? path.steps[idx + 1] : null;
    const pathHref = `/paths/${encodeURIComponent(path.slug)}`;
    const prevHref = prevSlug
      ? `/readings/${prevSlug}?path=${encodeURIComponent(path.slug)}`
      : pathHref;
    const nextHref = nextSlug
      ? `/readings/${nextSlug}?path=${encodeURIComponent(path.slug)}`
      : pathHref;
    const prevLabel = prevSlug ? '← PREV IN PATH' : '← PATH OVERVIEW';
    const nextLabel = nextSlug ? 'NEXT IN PATH →' : 'COMPLETE PATH →';
    strip.innerHTML = `
      <a class="path-strip-label" href="${pathHref}">READING PATH // ${path.number} · STEP ${stepNo} OF ${totalNo}</a>
      <div class="path-strip-actions">
        <a class="btn ghost path-strip-btn" href="${prevHref}">${prevLabel}</a>
        <button type="button" class="read-toggle path-strip-toggle" data-reading-slug="${bookSlug}" aria-pressed="false">MARK READ</button>
        <a class="btn ghost path-strip-btn" href="${nextHref}">${nextLabel}</a>
      </div>`;
    strip.hidden = false;
    const guideNav = document.querySelector('.guide-nav');
    if (guideNav) guideNav.hidden = true;
    setGuideReadTogglesHidden(true);
    apply(loadSlugs());
  }

  function loadPathStrip() {
    const strip = document.querySelector('[data-path-strip]');
    if (!strip) return;
    const src = strip.getAttribute('data-paths-src');
    if (!src) return;
    const pathSlug = new URLSearchParams(window.location.search || '').get('path');
    if (pathSlug) setGuideReadTogglesHidden(true);
    fetch(src).then((res) => (res.ok ? res.json() : null)).then((manifest) => {
      if (manifest) renderPathStrip(manifest);
      else setGuideReadTogglesHidden(false);
    }).catch(() => { setGuideReadTogglesHidden(false); });
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.read-toggle');
    if (!btn) return;
    const slug = btn.getAttribute('data-reading-slug');
    if (!slug) return;
    saveLastSlug(slug);
    const slugs = loadSlugs();
    apply(setRead(slug, !slugs.includes(slug)));
  });

  const readingPage = document.querySelector('[data-reading-page]');
  if (readingPage) saveLastSlug(readingPage.getAttribute('data-reading-page'));
  else {
    const guideToggle = document.querySelector('.read-toggle[data-reading-slug]');
    if (guideToggle) saveLastSlug(guideToggle.getAttribute('data-reading-slug'));
  }

  apply(loadSlugs());
  loadPathStrip();
  loadContinue();
})();
