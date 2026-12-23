// Library track filter and search.
// Chips and shelf spines filter by track id. Search matches title, author, track name, and topics
// (accent-insensitive). Both can be active. Search state syncs to ?q= / ?track= in the URL.
(function () {
  var chips = Array.prototype.slice.call(document.querySelectorAll('.filter-chip[data-track]'));
  var spines = Array.prototype.slice.call(document.querySelectorAll('.shelf-spine[data-track]'));
  var sections = Array.prototype.slice.call(document.querySelectorAll('.toc-track'));
  var search = document.getElementById('library-search');
  var filterBar = document.querySelector('[data-filter-bar]');
  var filterToggle = document.querySelector('[data-filter-toggle]');
  var countEl = document.querySelector('[data-library-count]');
  var emptyEl = document.querySelector('[data-library-empty]');
  var emptyMsg = document.querySelector('[data-empty-message]');
  var resetBtn = document.querySelector('[data-library-reset]');
  var pathsEl = document.getElementById('reading-paths');
  var filterStatus = document.querySelector('[data-library-filter-status]');
  var filterLabel = document.querySelector('[data-library-filter-label]');
  var filterClear = document.querySelector('[data-library-filter-clear]');
  if (!chips.length && !search && !spines.length) return;

  var currentTrack = 'all';
  var filtersForcedOpen = false;

  function sectionCount(section) {
    var list = section.querySelector('.toc-list');
    return list ? list.children.length : 0;
  }

  function trackPoolSize() {
    if (currentTrack === 'all') {
      return sections.reduce(function (n, section) { return n + sectionCount(section); }, 0);
    }
    var section = document.getElementById(currentTrack);
    return section ? sectionCount(section) : 0;
  }

  function normalize(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function itemText(li) {
    return normalize([
      li.getAttribute('data-title'),
      li.getAttribute('data-author'),
      li.getAttribute('data-track-names'),
      li.getAttribute('data-topics'),
      li.textContent
    ].join(' '));
  }

  function syncUrl() {
    if (!window.history || !history.replaceState) return;
    var params = new URLSearchParams();
    if (currentTrack !== 'all') params.set('track', currentTrack);
    var q = search && search.value.trim();
    if (q) params.set('q', q);
    var qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  }

  function updateFilterCollapse(q) {
    if (!filterBar) return;
    var searching = !!q;
    filterBar.classList.toggle('is-searching', searching);
    filterBar.classList.toggle('is-collapsed', searching && !filtersForcedOpen);
    if (filterToggle) {
      filterToggle.hidden = !searching;
      filterToggle.setAttribute('aria-expanded', searching && filtersForcedOpen ? 'true' : 'false');
      if (filtersForcedOpen) {
        filterToggle.textContent = 'Hide filters';
        filterToggle.classList.toggle('is-active', currentTrack !== 'all');
      } else if (currentTrack !== 'all') {
        var active = chips.find(function (c) { return c.getAttribute('data-track') === currentTrack; });
        filterToggle.textContent = active ? active.textContent.trim() : 'Filters';
        filterToggle.classList.add('is-active');
      } else {
        filterToggle.textContent = 'Filters';
        filterToggle.classList.remove('is-active');
      }
    }
  }

  function apply() {
    var rawQ = (search && search.value || '').trim();
    var q = normalize(rawQ);
    var visible = 0;
    var pool = trackPoolSize();

    sections.forEach(function (section) {
      var trackId = section.id;
      var trackVisible = currentTrack === 'all' || trackId === currentTrack;
      var list = section.querySelector('.toc-list');
      var items = list ? Array.prototype.slice.call(list.children) : [];
      var anyMatch = false;
      items.forEach(function (li) {
        var match = !q || itemText(li).indexOf(q) !== -1;
        li.hidden = !match;
        if (match) {
          anyMatch = true;
          if (trackVisible) visible++;
        }
      });
      section.hidden = !trackVisible || (q && !anyMatch);
    });

    updateFilterCollapse(rawQ);

    if (countEl) {
      // Track filters already report the count in the status line under the spines.
      var hideCount = currentTrack !== 'all';
      countEl.hidden = hideCount;
      if (hideCount) {
        countEl.textContent = '';
      } else if (!rawQ) {
        countEl.textContent = visible + ' readings';
      } else if (visible === pool) {
        countEl.textContent = visible + ' results';
      } else {
        countEl.textContent = 'Showing ' + visible + ' of ' + pool;
      }
    }

    if (emptyEl && emptyMsg) {
      var empty = visible === 0;
      emptyEl.hidden = !empty;
      if (empty) {
        var parts = [];
        if (rawQ) parts.push('"' + rawQ + '"');
        if (currentTrack !== 'all') {
          var section = document.getElementById(currentTrack);
          var label = section ? section.getAttribute('data-track-label') : currentTrack;
          parts.push('in ' + (label || currentTrack));
        }
        emptyMsg.textContent = parts.length
          ? 'No readings match ' + parts.join(' ') + ' — try clearing the search or filter.'
          : 'No readings match — try clearing the search or filter.';
      } else {
        emptyMsg.textContent = '';
      }
    }

    updateBrowseLayout(rawQ, visible);
  }

  function trackShortName(id) {
    var section = document.getElementById(id);
    if (!section) return id;
    return section.getAttribute('data-track-short') || section.getAttribute('data-track-label') || id;
  }

  function updateBrowseLayout(rawQ, visible) {
    var filtering = currentTrack !== 'all' || !!rawQ;
    if (pathsEl) pathsEl.hidden = filtering;
    document.body.classList.toggle('library-is-filtered', filtering);

    if (!filterStatus || !filterLabel) return;
    var showStatus = currentTrack !== 'all';
    filterStatus.hidden = !showStatus;
    if (!showStatus) {
      filterLabel.textContent = '';
      return;
    }
    var n = visible;
    var unit = n === 1 ? 'BOOK' : 'BOOKS';
    filterLabel.textContent = trackShortName(currentTrack).toUpperCase() + ' · ' + n + ' ' + unit;
  }

  function show(id, updateUrl) {
    var known = id === 'all' || sections.some(function (s) { return s.id === id; });
    if (!known) id = 'all';
    currentTrack = id;
    chips.forEach(function (b) {
      var on = b.getAttribute('data-track') === id;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    spines.forEach(function (b) {
      var on = b.getAttribute('data-track') === id;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    apply();
    var chipRow = document.querySelector('.library-track-chips');
    if (chipRow && getComputedStyle(chipRow).display !== 'none') {
      var activeChip = chipRow.querySelector('.filter-chip.is-active');
      if (activeChip && activeChip.scrollIntoView) {
        activeChip.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      }
    }
    if (updateUrl) syncUrl();
  }

  chips.forEach(function (b) {
    b.addEventListener('click', function () { show(b.getAttribute('data-track'), true); });
  });

  spines.forEach(function (b) {
    b.addEventListener('click', function () {
      var id = b.getAttribute('data-track');
      show(currentTrack === id ? 'all' : id, true);
    });
  });

  if (filterToggle) {
    filterToggle.addEventListener('click', function () {
      filtersForcedOpen = !filtersForcedOpen;
      apply();
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      if (search) search.value = '';
      filtersForcedOpen = false;
      show('all', true);
      if (search) search.focus();
    });
  }

  if (filterClear) {
    filterClear.addEventListener('click', function () {
      show('all', true);
    });
  }

  var params = new URLSearchParams(window.location.search || '');

  if (search) {
    search.addEventListener('input', function () {
      filtersForcedOpen = false;
      apply();
      syncUrl();
    });
    var fromQ = params.get('q');
    if (fromQ) search.value = fromQ;
  }

  // Former track ids, from before the tracks were renamed.
  var renamed = {
    judgment: 'thinking',
    mind: 'thinking',
    universe: 'thinking',
    capital: 'investing',
    market: 'investing',
    firm: 'companies',
    state: 'power',
    past: 'history',
    imagination: 'literature',
    character: 'self'
  };
  var fromQuery = params.get('track');
  var fromHash = location.hash.replace('#', '');
  if (fromHash === 'reading-paths') fromHash = '';
  var id = fromQuery || fromHash || 'all';
  show(renamed[id] || id, renamed[id] !== undefined);
})();
