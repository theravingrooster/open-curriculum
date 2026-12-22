// Two-pillar /science tabs, hash routing, keyboard switching, and biology route filters.
(function () {
  var root = document.querySelector('[data-science-page]');
  if (!root) return;

  var tablist = root.querySelector('[data-science-tabs]');
  var tabs = Array.prototype.slice.call(root.querySelectorAll('[data-science-tab]'));
  var panels = ['panel-physics', 'panel-biology'].map(function (id) {
    return document.getElementById(id);
  }).filter(Boolean);
  if (!tablist || !tabs.length || panels.length !== 2) return;

  var PHYSICS_HASHES = {
    physics: true,
    core: true,
    routes: true,
    'vol-i': true,
    'vol-ii': true,
    'vol-iii': true
  };
  var BIOLOGY_HASHES = {
    biology: true,
    'bio-core': true,
    'bio-routes': true,
    'unit-1': true,
    'unit-2': true,
    'unit-3': true,
    'unit-4': true,
    'unit-5': true,
    'unit-6': true,
    'unit-7': true,
    'unit-8': true
  };

  function hashId() {
    return (location.hash || '').replace(/^#/, '');
  }

  function pillarFromHash(id) {
    if (BIOLOGY_HASHES[id]) return 'biology';
    return 'physics';
  }

  function setPillar(pillar, opts) {
    var options = opts || {};
    tabs.forEach(function (tab) {
      var on = tab.getAttribute('data-science-tab') === pillar;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
    });
    panels.forEach(function (panel) {
      var on = panel.getAttribute('data-science-pillar') === pillar;
      panel.hidden = !on;
    });
    if (options.focusTab) {
      var active = tabs.filter(function (tab) {
        return tab.getAttribute('data-science-tab') === pillar;
      })[0];
      if (active) active.focus();
    }
  }

  function applyHash(scroll) {
    var id = hashId();
    var pillar = pillarFromHash(id);
    setPillar(pillar);
    if (!scroll || !id) return;
    if (id === 'physics' || id === 'biology') return;
    var target = document.getElementById(id);
    if (target) target.scrollIntoView();
  }

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function (event) {
      var pillar = tab.getAttribute('data-science-tab');
      var nextHash = '#' + pillar;
      if (location.hash !== nextHash) {
        event.preventDefault();
        history.pushState(null, '', nextHash);
      }
      setPillar(pillar);
    });
  });

  tablist.addEventListener('keydown', function (event) {
    var key = event.key;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
    event.preventDefault();
    var current = tabs.findIndex(function (tab) {
      return tab.getAttribute('aria-selected') === 'true';
    });
    if (current < 0) current = 0;
    var next = current;
    if (key === 'ArrowRight') next = (current + 1) % tabs.length;
    if (key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
    if (key === 'Home') next = 0;
    if (key === 'End') next = tabs.length - 1;
    var pillar = tabs[next].getAttribute('data-science-tab');
    history.pushState(null, '', '#' + pillar);
    setPillar(pillar, { focusTab: true });
  });

  window.addEventListener('hashchange', function () { applyHash(true); });
  window.addEventListener('popstate', function () { applyHash(true); });

  applyHash(true);

  var bioRoot = root.querySelector('[data-biology-routes]');
  if (!bioRoot) return;
  var pills = Array.prototype.slice.call(bioRoot.querySelectorAll('[data-bio-route]'));
  var chapters = Array.prototype.slice.call(root.querySelectorAll('[data-bio-chapter]'));
  var units = Array.prototype.slice.call(root.querySelectorAll('[data-bio-unit]'));
  if (!pills.length || !chapters.length) return;

  function setRoute(routeId) {
    pills.forEach(function (pill) {
      var on = pill.getAttribute('data-bio-route') === routeId;
      pill.classList.toggle('is-active', on);
      pill.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    chapters.forEach(function (row) {
      var routes = (row.getAttribute('data-bio-routes') || '').split(/\s+/).filter(Boolean);
      var match = routeId === 'all' || routes.indexOf(routeId) !== -1;
      row.classList.toggle('is-match', match && routeId !== 'all');
      row.classList.toggle('is-dim', routeId !== 'all' && !match);
      row.hidden = routeId !== 'all' && !match;
    });
    units.forEach(function (unit) {
      var visible = Array.prototype.some.call(unit.querySelectorAll('[data-bio-chapter]'), function (row) {
        return !row.hidden;
      });
      unit.hidden = !visible;
    });
  }

  pills.forEach(function (pill) {
    pill.addEventListener('click', function () {
      setRoute(pill.getAttribute('data-bio-route') || 'all');
    });
  });
})();
