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

  function updateToggle(btn, read) {
    btn.setAttribute('aria-pressed', read ? 'true' : 'false');
    btn.textContent = read ? '✓ Read' : 'Mark read';
    btn.classList.toggle('is-read', read);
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
})();