// Interactive 100-book knowledge graph — Canvas 2D, HiDPI, zero WebGL.
(function () {
  var root = document.querySelector('[data-knowledge-graph]');
  if (!root) return;
  var canvas = root.querySelector('[data-graph-canvas]');
  var dossier = root.querySelector('[data-graph-dossier]');
  var search = root.querySelector('[data-graph-search]');
  var chips = Array.prototype.slice.call(root.querySelectorAll('[data-graph-filter]'));
  var zoomInBtn = root.querySelector('[data-graph-zoom-in]');
  var zoomOutBtn = root.querySelector('[data-graph-zoom-out]');
  var resetBtn = root.querySelector('[data-graph-reset]');
  var dataEl = document.getElementById('graph-data');
  if (!canvas || !dataEl) return;

  var data;
  try { data = JSON.parse(dataEl.textContent || '{}'); } catch (e) { data = {}; }
  var nodes = data.nodes || [];
  var edges = data.edges || [];
  if (!nodes.length) return;

  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var nodeById = Object.create(null);
  nodes.forEach(function (n) { nodeById[n.id] = n; });

  var adj = Object.create(null);
  nodes.forEach(function (n) { adj[n.id] = []; });
  edges.forEach(function (e) {
    if (!nodeById[e.source] || !nodeById[e.target]) return;
    adj[e.source].push(e.target);
    adj[e.target].push(e.source);
  });

  var dpr = 1;
  var cssW = 0;
  var cssH = 0;
  var view = { x: 0, y: 0, scale: 1 };
  var hover = null;
  var locked = null;
  var filterCode = 'ALL';
  var query = '';
  var matchIds = null;
  var pulseT = 0;
  var dragging = false;
  var lastPtr = null;
  var pointerDownPos = null;
  var moved = false;
  var activePointerType = 'mouse';
  var raf = 0;

  function matchesFilter(n) {
    if (filterCode === 'ALL') return true;
    return n.code === filterCode;
  }

  function matchesQuery(n) {
    if (!query) return true;
    var hay = (n.title + ' ' + n.author + ' ' + (n.callNo || '') + ' ' + (n.code || '')).toLowerCase();
    return hay.indexOf(query) !== -1;
  }

  function recomputeMatches() {
    matchIds = Object.create(null);
    var any = false;
    nodes.forEach(function (n) {
      if (matchesFilter(n) && matchesQuery(n)) {
        matchIds[n.id] = true;
        any = true;
      }
    });
    if (!any && (filterCode !== 'ALL' || query)) matchIds = Object.create(null);
    else if (filterCode === 'ALL' && !query) matchIds = null;
  }

  function resize() {
    var stage = root.querySelector('.graph-stage') || root;
    var rect = stage.getBoundingClientRect();
    cssW = Math.max(280, Math.floor(rect.width));
    cssH = Math.max(320, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!view._fitted) fitView();
  }

  function fitView() {
    // Fit + center on the actual node bounding box (not labels / empty canvas chrome).
    var xs = nodes.map(function (n) { return n.x; });
    var ys = nodes.map(function (n) { return n.y; });
    var minX = Math.min.apply(null, xs);
    var maxX = Math.max.apply(null, xs);
    var minY = Math.min.apply(null, ys);
    var maxY = Math.max.apply(null, ys);
    var pad = cssW < 520 ? 28 : 48;
    var bw = Math.max(1, maxX - minX);
    var bh = Math.max(1, maxY - minY);
    var sx = (cssW - pad * 2) / bw;
    var sy = (cssH - pad * 2) / bh;
    var maxScale = cssW < 520 ? 2.4 : 1.35;
    view.scale = Math.min(sx, sy, maxScale);
    var midX = (minX + maxX) / 2;
    var midY = (minY + maxY) / 2;
    view.x = cssW / 2 - midX * view.scale;
    view.y = cssH / 2 - midY * view.scale;
    view._fitted = true;
  }

  function worldFromEvent(e) {
    var r = canvas.getBoundingClientRect();
    var cx = (e.clientX !== undefined ? e.clientX : e.touches[0].clientX) - r.left;
    var cy = (e.clientY !== undefined ? e.clientY : e.touches[0].clientY) - r.top;
    return {
      x: (cx - view.x) / view.scale,
      y: (cy - view.y) / view.scale,
      cx: cx,
      cy: cy,
    };
  }

  function hitTest(wx, wy, isTouch) {
    var best = null;
    var bestD = Infinity;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (matchIds && !matchIds[n.id]) continue;
      var dx = n.x - wx;
      var dy = n.y - wy;
      var d = Math.sqrt(dx * dx + dy * dy);
      var r = Math.max(n.hub ? 10 : 5.5, (isTouch ? 24 : 12) / view.scale);
      if (d <= r && d < bestD) { best = n; bestD = d; }
    }
    return best;
  }

  function neighborSet(id) {
    var set = Object.create(null);
    set[id] = true;
    (adj[id] || []).forEach(function (oid) { set[oid] = true; });
    return set;
  }

  function selected() {
    return locked || hover;
  }

  function closeDossier() {
    locked = null;
    hover = null;
    renderDossier(null);
    if (reduceMotion) draw();
  }

  function revealDossier() {
    if (!dossier) return;
    if (window.innerWidth <= 900) {
      dossier.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function selectNode(hit, reveal) {
    locked = hit;
    hover = hit;
    renderDossier(hit);
    if (reveal) revealDossier();
    if (reduceMotion) draw();
  }

  function bookBlurb(n) {
    return n.blurb || n.thesis || n.description || '';
  }

  function renderDossier(n) {
    if (!dossier) return;
    if (!n) {
      dossier.innerHTML = '<p class="graph-dossier-empty">Tap or click a node to open its dossier.</p>';
      dossier.setAttribute('aria-hidden', 'true');
      dossier.classList.remove('is-open');
      return;
    }
    dossier.setAttribute('aria-hidden', 'false');
    dossier.classList.add('is-open');
    var connected = (adj[n.id] || [])
      .map(function (id) { return nodeById[id]; })
      .filter(Boolean)
      .slice(0, 12);
    var links = connected.map(function (c) {
      return '<button type="button" class="graph-conn" data-goto="' + escapeAttr(c.id) + '">' +
        escapeHtml(c.title) + '</button>';
    }).join('');
    var blurb = bookBlurb(n);
    var thesis = blurb ? '<p class="graph-dossier-thesis">' + escapeHtml(blurb) + '</p>' : '';
    var open = n.href
      ? '<a class="btn graph-open" href="' + escapeAttr(n.href) + '">OPEN GUIDE →</a>'
      : '';
    var fill = n.fill || '#272624';
    var border = n.border || '#3f3d3a';
    dossier.innerHTML =
      '<div class="graph-dossier-head">' +
        '<div class="graph-dossier-meta">' +
          '<span class="graph-dossier-key">CALL NO.</span> ' + escapeHtml(n.callNo || '—') +
        '</div>' +
        '<button type="button" class="graph-dossier-close" aria-label="Close dossier">×</button>' +
      '</div>' +
      '<h2 class="graph-dossier-title">' + escapeHtml(n.title) + '</h2>' +
      '<p class="graph-dossier-author">' + escapeHtml(n.author || '') + '</p>' +
      '<p class="graph-dossier-shelf">' +
        '<span class="graph-dossier-swatch" style="background:' + escapeAttr(fill) + ';border-color:' + escapeAttr(border) + '" aria-hidden="true"></span>' +
        escapeHtml(n.shelf || '') +
      '</p>' +
      thesis +
      open +
      (links ? '<div class="graph-dossier-conns"><span class="graph-dossier-key">CONNECTED</span>' + links + '</div>' : '');

    var closeBtn = dossier.querySelector('.graph-dossier-close');
    if (closeBtn) closeBtn.addEventListener('click', closeDossier);

    Array.prototype.forEach.call(dossier.querySelectorAll('[data-goto]'), function (btn) {
      btn.addEventListener('click', function () {
        var target = nodeById[btn.getAttribute('data-goto')];
        if (!target) return;
        selectNode(target, true);
      });
    });
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function escapeAttr(s) { return escapeHtml(s); }

  function draw(now) {
    pulseT = (now || performance.now()) / 1000;
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = '#060606';
    ctx.fillRect(0, 0, cssW, cssH);

    ctx.save();
    ctx.translate(view.x, view.y);
    ctx.scale(view.scale, view.scale);

    var sel = selected();
    var neigh = sel ? neighborSet(sel.id) : null;

    // Cluster labels
    var labels = data.labels || [];
    labels.forEach(function (lab) {
      if (filterCode !== 'ALL' && lab.code !== filterCode) return;
      ctx.font = '500 11px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#3a3a38';
      ctx.textAlign = 'center';
      ctx.fillText(lab.text, lab.x, lab.y);
    });

    // Edges
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      var a = nodeById[e.source];
      var b = nodeById[e.target];
      if (!a || !b) continue;
      if (matchIds && (!matchIds[a.id] || !matchIds[b.id])) continue;
      var hot = neigh && neigh[a.id] && neigh[b.id] && (neigh[sel.id]);
      var cross = e.kind === 'ref' && a.code !== b.code;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      if (hot) {
        ctx.strokeStyle = '#E63B2E';
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 1.25 / view.scale;
      } else if (cross) {
        ctx.strokeStyle = '#262624';
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = 1 / view.scale;
      } else {
        ctx.strokeStyle = '#262624';
        ctx.globalAlpha = e.kind === 'seq' ? 0.35 : 0.55;
        ctx.lineWidth = 1 / view.scale;
      }
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Subtle vermilion pulse on cross-track reference edges
      if (cross && !reduceMotion && (!neigh || hot)) {
        var u = (pulseT * 0.22 + (e._seed || 0)) % 1;
        var px = a.x + (b.x - a.x) * u;
        var py = a.y + (b.y - a.y) * u;
        ctx.beginPath();
        ctx.arc(px, py, 2.2 / view.scale, 0, Math.PI * 2);
        ctx.fillStyle = hot ? '#E63B2E' : 'rgba(230,59,46,0.55)';
        ctx.fill();
      }
    }

    // Nodes
    for (var j = 0; j < nodes.length; j++) {
      var n = nodes[j];
      if (matchIds && !matchIds[n.id]) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, (n.hub ? 7 : 3.2), 0, Math.PI * 2);
        ctx.fillStyle = '#141412';
        ctx.fill();
        continue;
      }
      var isSel = sel && n.id === sel.id;
      var isN = neigh && neigh[n.id];
      var r = n.hub ? 9 : (isSel ? 6.5 : 4.6);
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      if (isSel) {
        ctx.fillStyle = '#E63B2E';
      } else if (isN) {
        ctx.fillStyle = n.border || '#f4f4f2';
      } else {
        ctx.fillStyle = n.fill || '#f4f4f2';
      }
      ctx.fill();
      ctx.strokeStyle = isSel ? '#E63B2E' : (n.border || '#3f3d3a');
      ctx.lineWidth = (isSel ? 2 : 1.15) / view.scale;
      ctx.stroke();
    }

    ctx.restore();

    var labeled = selected();
    if (labeled && (!matchIds || matchIds[labeled.id])) drawNodeTitle(labeled);
  }

  function drawNodeTitle(n) {
    var sx = n.x * view.scale + view.x;
    var sy = n.y * view.scale + view.y;
    var title = String(n.title || '');
    ctx.font = '600 12px Archivo, "Helvetica Neue", Helvetica, Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    var maxText = Math.min(260, Math.max(80, cssW - 28));
    var shown = title;
    if (ctx.measureText(shown).width > maxText) {
      while (shown.length > 1 && ctx.measureText(shown + '…').width > maxText) {
        shown = shown.slice(0, -1);
      }
      shown += '…';
    }
    var padX = 7;
    var tw = ctx.measureText(shown).width;
    var boxW = Math.ceil(tw + padX * 2);
    var boxH = 22;
    var lx = Math.round(sx + 12);
    var ly = Math.round(sy - boxH - 10);
    if (lx + boxW > cssW - 6) lx = Math.round(sx - boxW - 12);
    if (lx < 6) lx = 6;
    if (ly < 6) ly = Math.round(sy + 12);
    if (ly + boxH > cssH - 6) ly = cssH - boxH - 6;
    ctx.fillStyle = '#0c0c0c';
    ctx.fillRect(lx, ly, boxW, boxH);
    ctx.strokeStyle = '#E63B2E';
    ctx.lineWidth = 1;
    ctx.strokeRect(lx + 0.5, ly + 0.5, boxW - 1, boxH - 1);
    ctx.fillStyle = '#f4f4f2';
    ctx.fillText(shown, lx + padX, ly + boxH / 2);
  }

  function frame(now) {
    draw(now);
    if (!reduceMotion) raf = requestAnimationFrame(frame);
  }

  function onPointerDown(e) {
    var w = worldFromEvent(e);
    activePointerType = e.pointerType || 'mouse';
    pointerDownPos = { x: w.cx, y: w.cy };
    moved = false;
    dragging = true;
    lastPtr = { x: w.cx, y: w.cy };
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e) {
    var w = worldFromEvent(e);
    if (dragging && lastPtr) {
      var dx = w.cx - lastPtr.x;
      var dy = w.cy - lastPtr.y;
      lastPtr = { x: w.cx, y: w.cy };
      if (pointerDownPos && Math.hypot(w.cx - pointerDownPos.x, w.cy - pointerDownPos.y) > 6) {
        moved = true;
      }
      if (moved) {
        view.x += dx;
        view.y += dy;
        canvas.style.cursor = 'grabbing';
        if (reduceMotion) draw();
      }
      return;
    }
    if (e.pointerType === 'touch') return;
    var hit = hitTest(w.x, w.y, false);
    if (hit !== hover) {
      hover = hit;
      if (!locked) renderDossier(hit);
      canvas.style.cursor = hit ? 'pointer' : 'grab';
      if (reduceMotion) draw();
    }
  }

  function onPointerUp(e) {
    var isTouch = (e && e.pointerType === 'touch') || activePointerType === 'touch';
    if (!moved && e) {
      var w = worldFromEvent(e);
      var hit = hitTest(w.x, w.y, isTouch);
      if (hit) selectNode(hit, true);
      else closeDossier();
    }
    dragging = false;
    lastPtr = null;
    pointerDownPos = null;
    moved = false;
    canvas.style.cursor = hover ? 'pointer' : 'grab';
  }

  function onPointerCancel() {
    dragging = false;
    lastPtr = null;
    pointerDownPos = null;
    moved = false;
    canvas.style.cursor = hover ? 'pointer' : 'grab';
  }

  function zoom(factor, cx, cy) {
    cx = cx === undefined ? cssW / 2 : cx;
    cy = cy === undefined ? cssH / 2 : cy;
    var beforeX = (cx - view.x) / view.scale;
    var beforeY = (cy - view.y) / view.scale;
    view.scale = Math.max(0.35, Math.min(3.2, view.scale * factor));
    view.x = cx - beforeX * view.scale;
    view.y = cy - beforeY * view.scale;
    if (reduceMotion) draw();
  }

  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', function () {
    if (!dragging) {
      hover = null;
      if (!locked && reduceMotion) draw();
    }
  });
  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    var r = canvas.getBoundingClientRect();
    zoom(e.deltaY < 0 ? 1.1 : 0.9, e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  chips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      filterCode = chip.getAttribute('data-graph-filter') || 'ALL';
      chips.forEach(function (c) {
        var on = c === chip;
        c.classList.toggle('is-active', on);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      recomputeMatches();
      if (reduceMotion) draw();
    });
  });

  if (search) {
    search.addEventListener('input', function () {
      query = String(search.value || '').trim().toLowerCase();
      recomputeMatches();
      if (reduceMotion) draw();
    });
  }
  if (zoomInBtn) zoomInBtn.addEventListener('click', function () { zoom(1.15); });
  if (zoomOutBtn) zoomOutBtn.addEventListener('click', function () { zoom(1 / 1.15); });
  if (resetBtn) resetBtn.addEventListener('click', function () {
    view._fitted = false;
    fitView();
    locked = null;
    hover = null;
    renderDossier(null);
    if (reduceMotion) draw();
  });

  // Seed pulse offsets
  edges.forEach(function (e, i) { e._seed = (i * 0.137) % 1; });

  var ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(function () {
    view._fitted = false;
    resize();
    draw();
  }) : null;
  if (ro) ro.observe(root.querySelector('.graph-stage') || root);
  else window.addEventListener('resize', function () { view._fitted = false; resize(); draw(); });

  recomputeMatches();
  resize();
  renderDossier(null);
  if (reduceMotion) draw();
  else raf = requestAnimationFrame(frame);
})();
