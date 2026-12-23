// Instant full-text concept search. Cmd/Ctrl+K toggles the modal site-wide.
// The hashed search index is fetched only on first open, then kept in memory.
(function () {
  var btn = document.querySelector('.nav-search-btn');
  if (!btn) return;

  var indexUrl = btn.getAttribute('data-search-index') || '';
  var CONCEPTS = ['incentives', 'leverage', 'survivorship bias', 'entropy', 'natural selection'];
  var MAX_RESULTS = 25;
  var SNIPPET_LEN = 135;

  var index = null;
  var indexPromise = null;
  var open = false;
  var lastFocus = null;
  var active = 0;
  var results = [];
  var root = null;
  var input = null;
  var countEl = null;
  var emptyEl = null;
  var listEl = null;
  var statusEl = null;

  function isMac() {
    var p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    return /mac|iphone|ipad|ipod/i.test(p);
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function tokenize(q) {
    return String(q || '')
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  }

  function haystack(item) {
    return (item.title + ' ' + item.author + ' ' + item.track + ' ' + item.text).toLowerCase();
  }

  function countFreq(hay, token) {
    if (!token) return 0;
    var n = 0;
    var i = 0;
    while ((i = hay.indexOf(token, i)) !== -1) {
      n += 1;
      i += token.length;
    }
    return n;
  }

  function scoreItem(item, phrase, tokens) {
    var title = String(item.title || '').toLowerCase();
    var author = String(item.author || '').toLowerCase();
    var text = String(item.text || '').toLowerCase();
    var hay = haystack(item);
    for (var i = 0; i < tokens.length; i++) {
      if (hay.indexOf(tokens[i]) === -1) return -1;
    }
    var score = 0;
    if (phrase && title.indexOf(phrase) !== -1) score += 100000;
    var titleAuthorHits = 0;
    for (var t = 0; t < tokens.length; t++) {
      if (title.indexOf(tokens[t]) !== -1 || author.indexOf(tokens[t]) !== -1) titleAuthorHits += 1;
    }
    score += titleAuthorHits * 1000;
    if (phrase && text.indexOf(phrase) !== -1) score += 100;
    var freq = 0;
    for (var f = 0; f < tokens.length; f++) freq += countFreq(text, tokens[f]);
    score += freq;
    return score;
  }

  function searchIndex(query) {
    var phrase = String(query || '').toLowerCase().trim();
    var tokens = tokenize(phrase);
    if (!tokens.length || !index) return [];
    var scored = [];
    for (var i = 0; i < index.length; i++) {
      var s = scoreItem(index[i], phrase, tokens);
      if (s < 0) continue;
      scored.push({ item: index[i], score: s, order: i });
    }
    scored.sort(function (a, b) {
      return b.score - a.score || a.order - b.order;
    });
    return scored.slice(0, MAX_RESULTS).map(function (row) { return row.item; });
  }

  function firstMatchIndex(text, phrase, tokens) {
    var lower = String(text || '').toLowerCase();
    if (phrase) {
      var p = lower.indexOf(phrase);
      if (p !== -1) return p;
    }
    var best = -1;
    for (var i = 0; i < tokens.length; i++) {
      var at = lower.indexOf(tokens[i]);
      if (at !== -1 && (best === -1 || at < best)) best = at;
    }
    return best;
  }

  function highlight(text, tokens) {
    var src = String(text || '');
    if (!tokens.length) return escapeHtml(src);
    var parts = tokens.slice().sort(function (a, b) { return b.length - a.length; }).map(escapeRegExp);
    var re = new RegExp('(' + parts.join('|') + ')', 'gi');
    var out = '';
    var last = 0;
    var m;
    while ((m = re.exec(src))) {
      out += escapeHtml(src.slice(last, m.index));
      out += '<mark class="search-hl">' + escapeHtml(m[0]) + '</mark>';
      last = m.index + m[0].length;
      if (!m[0].length) re.lastIndex += 1;
    }
    out += escapeHtml(src.slice(last));
    return out;
  }

  function snippetLen() {
    return window.matchMedia('(max-width: 768px)').matches ? 68 : SNIPPET_LEN;
  }

  function snippetHtml(item, phrase, tokens) {
    var text = String(item.text || '');
    var idx = firstMatchIndex(text, phrase, tokens);
    var limit = snippetLen();
    var start = 0;
    var end = Math.min(text.length, limit);
    if (idx >= 0) {
      start = Math.max(0, idx - Math.floor((limit - Math.min(phrase.length || tokens[0].length, 40)) / 2));
      end = Math.min(text.length, start + limit);
      if (end - start < limit) start = Math.max(0, end - limit);
      if (start > 0) {
        var space = text.indexOf(' ', start);
        if (space !== -1 && space < idx) start = space + 1;
      }
      if (end < text.length) {
        var cut = text.lastIndexOf(' ', end);
        if (cut > idx) end = cut;
      }
    }
    var piece = text.slice(start, end);
    return (start > 0 ? '…' : '') + highlight(piece, tokens) + (end < text.length ? '…' : '');
  }

  function typingTarget(el) {
    if (!el || el === document.body) return false;
    var tag = (el.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    return !!el.isContentEditable;
  }

  function ensureModal() {
    if (root) return;
    root = document.createElement('div');
    root.className = 'search-modal-root';
    root.hidden = true;
    root.innerHTML =
      '<div class="search-backdrop" data-search-backdrop></div>' +
      '<div class="search-sheet" role="dialog" aria-modal="true" aria-labelledby="search-dialog-title">' +
        '<h2 id="search-dialog-title" class="sr-only">Search curriculum</h2>' +
        '<div class="search-header">' +
          '<label class="sr-only" for="curriculum-search-input">Search concepts, books, authors, science resources</label>' +
          '<input id="curriculum-search-input" class="search-input" type="search" placeholder="Search concepts, books, authors, science resources..." autocomplete="off" spellcheck="false" />' +
          '<span class="search-count" data-search-count aria-live="polite"></span>' +
          '<button type="button" class="search-close" data-search-close aria-label="Close search">' +
            '<span class="search-close-esc">ESC</span><span class="search-close-x" aria-hidden="true">×</span>' +
          '</button>' +
        '</div>' +
        '<div class="search-empty" data-search-empty>' +
          '<p class="search-try-label">TRY A CONCEPT</p>' +
          '<div class="search-chips">' +
            CONCEPTS.map(function (c) {
              return '<button type="button" class="search-chip" data-search-chip="' + escapeHtml(c) + '">' + escapeHtml(c) + '</button>';
            }).join('') +
          '</div>' +
        '</div>' +
        '<p class="search-status" data-search-status hidden></p>' +
        '<div class="search-results" data-search-results role="listbox" aria-label="Search results"></div>' +
      '</div>';
    document.body.appendChild(root);
    input = root.querySelector('.search-input');
    countEl = root.querySelector('[data-search-count]');
    emptyEl = root.querySelector('[data-search-empty]');
    listEl = root.querySelector('[data-search-results]');
    statusEl = root.querySelector('[data-search-status]');

    root.querySelector('[data-search-backdrop]').addEventListener('click', closeModal);
    root.querySelector('[data-search-close]').addEventListener('click', closeModal);
    input.addEventListener('input', function () { render(); });
    emptyEl.addEventListener('click', function (e) {
      var chip = e.target.closest('[data-search-chip]');
      if (!chip) return;
      input.value = chip.getAttribute('data-search-chip') || '';
      render();
      input.focus();
    });
    listEl.addEventListener('mousemove', function (e) {
      var row = e.target.closest('[data-search-row]');
      if (!row) return;
      var i = parseInt(row.getAttribute('data-search-row'), 10);
      if (!isNaN(i) && i !== active) setActive(i, false);
    });
  }

  function loadIndex() {
    if (index) return Promise.resolve(index);
    if (indexPromise) return indexPromise;
    if (!indexUrl) return Promise.reject(new Error('missing search index'));
    indexPromise = fetch(indexUrl).then(function (res) {
      if (!res.ok) throw new Error('search index ' + res.status);
      return res.json();
    }).then(function (data) {
      index = Array.isArray(data) ? data : (data.items || []);
      return index;
    }).catch(function (err) {
      indexPromise = null;
      throw err;
    });
    return indexPromise;
  }

  function setStatus(msg) {
    if (!statusEl) return;
    if (!msg) {
      statusEl.hidden = true;
      statusEl.textContent = '';
      return;
    }
    statusEl.hidden = false;
    statusEl.textContent = msg;
  }

  function setActive(i, scroll) {
    var rows = listEl.querySelectorAll('[data-search-row]');
    if (!rows.length) {
      active = 0;
      return;
    }
    active = Math.max(0, Math.min(i, rows.length - 1));
    for (var n = 0; n < rows.length; n++) {
      var on = n === active;
      rows[n].classList.toggle('is-active', on);
      rows[n].setAttribute('aria-selected', on ? 'true' : 'false');
    }
    if (scroll !== false) rows[active].scrollIntoView({ block: 'nearest' });
  }

  function render() {
    var q = input.value;
    var phrase = q.toLowerCase().trim();
    var tokens = tokenize(phrase);
    if (!tokens.length) {
      results = [];
      emptyEl.hidden = false;
      listEl.innerHTML = '';
      countEl.textContent = '';
      setStatus(index ? '' : 'Loading index…');
      return;
    }
    emptyEl.hidden = true;
    if (!index) {
      results = [];
      listEl.innerHTML = '';
      countEl.textContent = '';
      setStatus('Loading index…');
      return;
    }
    results = searchIndex(q);
    countEl.textContent = results.length ? (results.length + (results.length === 1 ? ' RESULT' : ' RESULTS')) : '0 RESULTS';
    if (!results.length) {
      listEl.innerHTML = '';
      setStatus('No matches.');
      return;
    }
    setStatus('');
    listEl.innerHTML = results.map(function (item, i) {
      var fill = escapeHtml(item.fill || '#272624');
      var border = escapeHtml(item.border || '#3f3d3a');
      return (
        '<a class="search-row' + (i === 0 ? ' is-active' : '') + '" href="' + escapeHtml(item.href) + '" role="option" data-search-row="' + i + '" aria-selected="' + (i === 0 ? 'true' : 'false') + '">' +
          '<span class="search-row-main">' +
            '<span class="search-swatch" style="background:' + fill + ';border-color:' + border + '" aria-hidden="true"></span>' +
            '<span class="search-kind">' + escapeHtml(item.kind || '') + '</span>' +
            '<span class="search-title">' + escapeHtml(item.title || '') + '</span>' +
            '<span class="search-author">' + escapeHtml(item.author || '') + '</span>' +
          '</span>' +
          '<span class="search-snippet">' + snippetHtml(item, phrase, tokens) + '</span>' +
        '</a>'
      );
    }).join('');
    active = 0;
    setActive(0, false);
  }

  function openModal() {
    ensureModal();
    if (open) {
      input.focus();
      return;
    }
    lastFocus = document.activeElement;
    open = true;
    root.hidden = false;
    document.body.classList.add('search-open');
    btn.setAttribute('aria-expanded', 'true');
    render();
    input.focus();
    input.select();
    loadIndex().then(function () {
      if (open) render();
    }).catch(function () {
      if (open) setStatus('Search index failed to load.');
    });
  }

  function closeModal() {
    if (!open) return;
    open = false;
    if (root) root.hidden = true;
    document.body.classList.remove('search-open');
    btn.setAttribute('aria-expanded', 'false');
    var restore = lastFocus && typeof lastFocus.focus === 'function' ? lastFocus : btn;
    restore.focus();
  }

  function toggleModal() {
    if (open) closeModal();
    else openModal();
  }

  var kbd = btn.querySelector('.nav-search-kbd');
  if (kbd && !isMac()) kbd.textContent = 'CTRL K';

  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.addEventListener('click', function (e) {
    e.preventDefault();
    toggleModal();
  });

  document.addEventListener('keydown', function (e) {
    var key = e.key;
    var metaK = (e.metaKey || e.ctrlKey) && !e.altKey && (key === 'k' || key === 'K');
    if (metaK) {
      e.preventDefault();
      toggleModal();
      return;
    }
    if (!open) {
      if (key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !typingTarget(e.target)) {
        e.preventDefault();
        openModal();
      }
      return;
    }
    if (key === 'Escape') {
      e.preventDefault();
      closeModal();
      return;
    }
    if (key === 'ArrowDown') {
      e.preventDefault();
      setActive(active + 1, true);
      return;
    }
    if (key === 'ArrowUp') {
      e.preventDefault();
      setActive(active - 1, true);
      return;
    }
    if (key === 'Enter' && results.length) {
      var row = listEl.querySelector('[data-search-row="' + active + '"]');
      if (row && row.href) {
        e.preventDefault();
        window.location.href = row.href;
      }
    }
  });
})();
