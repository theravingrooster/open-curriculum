// Study progress: marks reading guides read in localStorage (key oc-read-slugs).
(function () {
  const KEY = 'oc-read-slugs';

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
  }

  function renderPathStrip(manifest) {
    const strip = document.querySelector('[data-path-strip]');
    if (!strip || !manifest || !Array.isArray(manifest.paths)) return;
    const pathSlug = new URLSearchParams(window.location.search || '').get('path');
    if (!pathSlug) return;
    const path = manifest.paths.find((p) => p && p.slug === pathSlug);
    if (!path || !Array.isArray(path.steps) || !path.steps.length) return;
    const bookSlug = strip.getAttribute('data-reading-slug');
    const idx = path.steps.indexOf(bookSlug);
    if (idx < 0) return;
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
    apply(loadSlugs());
  }

  function loadPathStrip() {
    const strip = document.querySelector('[data-path-strip]');
    if (!strip) return;
    const src = strip.getAttribute('data-paths-src');
    if (!src) return;
    fetch(src).then((res) => (res.ok ? res.json() : null)).then((manifest) => {
      if (manifest) renderPathStrip(manifest);
    }).catch(() => { /* offline or missing manifest */ });
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.read-toggle');
    if (!btn) return;
    const slug = btn.getAttribute('data-reading-slug');
    if (!slug) return;
    const slugs = loadSlugs();
    apply(setRead(slug, !slugs.includes(slug)));
  });

  apply(loadSlugs());
  loadPathStrip();
})();
