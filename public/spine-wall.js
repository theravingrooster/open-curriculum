// Kinetic Architectural Spine Wall — Canvas 2D, zero WebGL.
(function () {
  var root = document.querySelector('[data-spine-wall]');
  if (!root) return;
  var canvas = root.querySelector('.spine-wall-canvas');
  var readout = root.querySelector('[data-spine-readout-text]');
  var dataEl = document.getElementById('spine-wall-data');
  if (!canvas || !dataEl) return;

  var books;
  try { books = JSON.parse(dataEl.textContent || '[]'); } catch (e) { books = []; }
  if (!books.length) return;

  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var dpr = 1;
  var width = 0;
  var height = 0;
  var spines = [];
  var active = -1;
  var locked = -1;
  var raf = 0;
  var t0 = performance.now();

  function hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function layout() {
    var rect = root.getBoundingClientRect();
    width = Math.max(280, Math.floor(rect.width));
    height = Math.max(220, Math.floor(rect.height - (readout ? 36 : 0)));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var n = books.length;
    var gap = Math.max(1, Math.min(3, Math.floor(width / (n * 4))));
    var usable = width - gap * (n + 1);
    var spineW = Math.max(2, Math.floor(usable / n));
    var total = n * spineW + (n + 1) * gap;
    var x0 = Math.floor((width - total) / 2) + gap;
    var baseH = height * 0.62;
    spines = books.map(function (b, i) {
      var h = hash(b.slug);
      var vary = 0.72 + ((h % 1000) / 1000) * 0.46;
      var sh = Math.floor(baseH * vary);
      return {
        book: b,
        x: x0 + i * (spineW + gap),
        w: spineW,
        h: sh,
        y: height - 18 - sh,
        phase: (h % 628) / 100,
      };
    });
  }

  function setReadout(i) {
    if (!readout || i < 0 || !spines[i]) return;
    var b = spines[i].book;
    readout.textContent = (b.callNo || '—') + ' // ' + String(b.title).toUpperCase() + ' — ' + String(b.author).toUpperCase();
  }

  function nearest(x) {
    if (!spines.length) return -1;
    var best = 0;
    var bestD = Infinity;
    for (var i = 0; i < spines.length; i++) {
      var s = spines[i];
      var cx = s.x + s.w / 2;
      var d = Math.abs(cx - x);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function draw(now) {
    var t = (now - t0) / 1000;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#060606';
    ctx.fillRect(0, 0, width, height);

    // Baseline rule
    ctx.strokeStyle = '#1f1f1f';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height - 17.5);
    ctx.lineTo(width, height - 17.5);
    ctx.stroke();

    for (var i = 0; i < spines.length; i++) {
      var s = spines[i];
      var isHot = i === active || i === locked;
      var breath = reduceMotion ? 0 : Math.sin(t * 0.7 + s.phase) * 3;
      var pull = isHot ? 10 : 0;
      var y = s.y - pull - breath;
      var h = s.h + pull + breath;

      ctx.fillStyle = isHot ? '#121212' : '#0c0c0c';
      ctx.strokeStyle = isHot ? '#E63B2E' : '#f4f4f2';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.rect(s.x + 0.5, y + 0.5, s.w - 1, h - 1);
      ctx.fill();
      ctx.stroke();

      if (isHot) {
        ctx.fillStyle = '#E63B2E';
        ctx.fillRect(s.x, y, 2, h);
      }
    }
  }

  function frame(now) {
    draw(now);
    if (!reduceMotion) raf = requestAnimationFrame(frame);
  }

  function pointerX(e) {
    var r = canvas.getBoundingClientRect();
    var clientX = e.clientX;
    if (e.touches && e.touches[0]) clientX = e.touches[0].clientX;
    return clientX - r.left;
  }

  function onMove(e) {
    var i = nearest(pointerX(e));
    if (i !== active) {
      active = i;
      if (locked < 0) setReadout(i);
      if (reduceMotion) draw(performance.now());
    }
  }

  function onLeave() {
    active = -1;
    if (locked >= 0) setReadout(locked);
    else if (readout) readout.textContent = 'SWEEP A SPINE // ' + books.length + ' BOOKS';
    if (reduceMotion) draw(performance.now());
  }

  function onClick(e) {
    var i = nearest(pointerX(e));
    if (i < 0) return;
    locked = i;
    active = i;
    setReadout(i);
    var b = spines[i].book;
    if (b && b.href) window.location.href = b.href;
  }

  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('click', onClick);
  canvas.addEventListener('touchstart', function (e) {
    onMove(e);
  }, { passive: true });

  var ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(function () {
    layout();
    draw(performance.now());
  }) : null;
  if (ro) ro.observe(root);
  else window.addEventListener('resize', function () { layout(); draw(performance.now()); });

  layout();
  if (reduceMotion) draw(performance.now());
  else raf = requestAnimationFrame(frame);
})();
