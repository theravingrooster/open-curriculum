// Study page: REVIEW pulls Test Yourself questions from books marked read
// (localStorage oc-read-slugs). NOTES lists margin notes (localStorage oc-notes).
(function () {
  const READ_KEY = 'oc-read-slugs';
  const NOTES_KEY = 'oc-notes';
  const root = document.querySelector('[data-study-page]');
  if (!root) return;

  const reviewPanel = root.querySelector('[data-study-review]');
  const notesPanel = root.querySelector('[data-study-notes]');
  const tabs = Array.prototype.slice.call(root.querySelectorAll('[role="tab"]'));
  let catalog = { books: {} };

  function loadRead() {
    try {
      const raw = localStorage.getItem(READ_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((s) => typeof s === 'string') : [];
    } catch (e) {
      return [];
    }
  }

  function loadNotes() {
    try {
      const raw = localStorage.getItem(NOTES_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const out = {};
      Object.keys(parsed).forEach((slug) => {
        if (typeof parsed[slug] === 'string' && parsed[slug].trim()) out[slug] = parsed[slug];
      });
      return out;
    } catch (e) {
      return {};
    }
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function bookInfo(slug) {
    return (catalog.books && catalog.books[slug]) || null;
  }

  function questionHtml(slug, item, index) {
    const qid = `review-q-${slug}-${index + 1}`;
    const aid = `review-a-${slug}-${index + 1}`;
    return `<div class="test-yourself-item">
        <button type="button" class="test-yourself-q" id="${qid}" aria-expanded="false" aria-controls="${aid}"><span class="test-yourself-q-text">${escapeHtml(item.question)}</span><span class="test-yourself-hint">SHOW ANSWER</span></button>
        <p class="test-yourself-a" id="${aid}" hidden>${escapeHtml(item.answer)}</p>
      </div>`;
  }

  function emptyHtml(message, href, label) {
    return `<div class="study-empty">
        <p>${escapeHtml(message)}</p>
        <p class="study-empty-link"><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></p>
      </div>`;
  }

  function renderReview() {
    if (!reviewPanel) return;
    const slugs = loadRead();
    if (!slugs.length) {
      reviewPanel.innerHTML = emptyHtml(
        'Nothing marked read yet. Mark a guide read, then come back to review its questions.',
        '/library',
        'Open the library →'
      );
      return;
    }
    const blocks = slugs.map((slug) => {
      const book = bookInfo(slug);
      const questions = book && Array.isArray(book.questions) ? book.questions : [];
      if (!book || !questions.length) return '';
      const rows = questions.map((item, i) => questionHtml(slug, item, i)).join('\n');
      return `<article class="study-book">
        <p class="study-book-kicker">TEST YOURSELF</p>
        <h2 class="study-book-title"><a href="${escapeHtml(book.href)}" data-reading-slug="${escapeHtml(slug)}">${escapeHtml(book.title)}</a></h2>
        <p class="study-book-who">${escapeHtml(book.author)}</p>
        <div class="test-yourself study-review-block">
          <div class="test-yourself-list">
${rows}
          </div>
        </div>
      </article>`;
    }).filter(Boolean);
    if (!blocks.length) {
      reviewPanel.innerHTML = emptyHtml(
        'Nothing marked read yet. Mark a guide read, then come back to review its questions.',
        '/library',
        'Open the library →'
      );
      return;
    }
    reviewPanel.innerHTML = blocks.join('\n');
  }

  function noteOrder(notes, readSlugs) {
    const seen = new Set();
    const ordered = [];
    readSlugs.forEach((slug) => {
      if (notes[slug] && !seen.has(slug)) {
        seen.add(slug);
        ordered.push(slug);
      }
    });
    Object.keys(notes).sort((a, b) => {
      const ta = (bookInfo(a) && bookInfo(a).title) || a;
      const tb = (bookInfo(b) && bookInfo(b).title) || b;
      return ta.localeCompare(tb);
    }).forEach((slug) => {
      if (!seen.has(slug)) {
        seen.add(slug);
        ordered.push(slug);
      }
    });
    return ordered;
  }

  function renderNotes() {
    if (!notesPanel) return;
    const notes = loadNotes();
    const slugs = noteOrder(notes, loadRead());
    if (!slugs.length) {
      notesPanel.innerHTML = emptyHtml(
        'No notes yet. Add a note on a guide, then reread it here.',
        '/library',
        'Open the library →'
      );
      return;
    }
    notesPanel.innerHTML = slugs.map((slug) => {
      const book = bookInfo(slug);
      const title = book ? book.title : slug;
      const href = book ? book.href : `/readings/${slug}`;
      const who = book && book.author ? `<p class="study-book-who">${escapeHtml(book.author)}</p>` : '';
      return `<article class="study-book study-note">
        <p class="study-book-kicker">NOTE</p>
        <h2 class="study-book-title"><a href="${escapeHtml(href)}" data-reading-slug="${escapeHtml(slug)}">${escapeHtml(title)}</a></h2>
        ${who}
        <p class="study-note-body">${escapeHtml(notes[slug])}</p>
      </article>`;
    }).join('\n');
  }

  function currentTab() {
    const hash = (location.hash || '').replace('#', '').toLowerCase();
    return hash === 'notes' ? 'notes' : 'review';
  }

  function showTab(id, updateHash) {
    const next = id === 'notes' ? 'notes' : 'review';
    tabs.forEach((tab) => {
      const on = tab.getAttribute('aria-controls') === `study-panel-${next}`;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
    });
    if (reviewPanel) reviewPanel.hidden = next !== 'review';
    if (notesPanel) notesPanel.hidden = next !== 'notes';
    if (updateHash && window.history && history.replaceState) {
      const hash = next === 'notes' ? '#notes' : '';
      history.replaceState(null, '', location.pathname + location.search + hash);
    }
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const id = tab.id === 'study-tab-notes' ? 'notes' : 'review';
      showTab(id, true);
    });
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      const i = tabs.indexOf(tab);
      let next = i;
      if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
      if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
      if (e.key === 'Home') next = 0;
      if (e.key === 'End') next = tabs.length - 1;
      tabs[next].focus();
      showTab(tabs[next].id === 'study-tab-notes' ? 'notes' : 'review', true);
    });
  });

  window.addEventListener('hashchange', () => showTab(currentTab(), false));

  function render() {
    renderReview();
    renderNotes();
    showTab(currentTab(), false);
  }

  const src = root.getAttribute('data-study-src');
  if (!src) {
    render();
    return;
  }
  fetch(src).then((res) => (res.ok ? res.json() : null)).then((data) => {
    if (data && data.books) catalog = data;
    render();
  }).catch(() => { render(); });
})();
