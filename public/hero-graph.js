// Homepage hero: faint 2D knowledge graph in the nine track cloth colors.
// Decorative only — no labels, hit-testing, or pointer capture.
(function () {
  var canvas = document.querySelector('[data-hero-graph]');
  if (!canvas) return;
  var hero = canvas.closest('.hero-home');
  if (!hero) return;
  var ctx = canvas.getContext('2d');
  if (!ctx) return;

  var TRACKS = [
    { fill: '#1f2f4d', border: '#385385' },
    { fill: '#1f3627', border: '#365e44' },
    { fill: '#32223b', border: '#563b66' },
    { fill: '#2b3620', border: '#4b5e38' },
    { fill: '#1d363b', border: '#325c64' },
    { fill: '#3f301c', border: '#6b5230' },
    { fill: '#422024', border: '#70363d' },
    { fill: '#3d2820', border: '#694538' },
    { fill: '#252642', border: '#404270' },
  ];

  var motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduceMotion = motionQuery.matches;
  var nodes = [];
  var edges = [];
  var cssW = 0;
  var cssH = 0;
  var dpr = 1;
  var raf = 0;
  var lastTs = 0;
  var visible = true;
  var pageVisible = document.visibilityState !== 'hidden';

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function nodeCount() {
    if (cssW < 520) return 36;
    if (cssW < 900) return 48;
    return 63;
  }

  function buildGraph() {
    var rand = mulberry32(0x0c0ffee ^ (cssW * 13 + cssH * 7));
    var count = nodeCount();
    var perTrack = Math.max(3, Math.round(count / TRACKS.length));
    nodes = [];
    edges = [];

    var cols = cssW < 640 ? 3 : 5;
    var rows = Math.ceil(TRACKS.length / cols);
    var padX = Math.max(18, cssW * 0.04);
    var padY = Math.max(16, cssH * 0.08);
    var cellW = (cssW - padX * 2) / cols;
    var cellH = (cssH - padY * 2) / rows;

    TRACKS.forEach(function (track, ti) {
      var col = ti % cols;
      var row = Math.floor(ti / cols);
      var cx = padX + cellW * (col + 0.5);
      var cy = padY + cellH * (row + 0.5);
      var cluster = [];
      for (var i = 0; i < perTrack; i++) {
        var angle = rand() * Math.PI * 2;
        var radius = (0.12 + rand() * 0.38) * Math.min(cellW, cellH);
        var node = {
          x: cx + Math.cos(angle) * radius * (0.7 + rand() * 0.6),
          y: cy + Math.sin(angle) * radius * (0.55 + rand() * 0.7),
          vx: (rand() - 0.5) * 10,
          vy: (rand() - 0.5) * 8,
          r: 1.35 + rand() * 0.85,
          track: track,
        };
        node.x = Math.min(cssW - 8, Math.max(8, node.x));
        node.y = Math.min(cssH - 8, Math.max(8, node.y));
        cluster.push(nodes.length);
        nodes.push(node);
      }
      for (var a = 0; a < cluster.length; a++) {
        var b = (a + 1) % cluster.length;
        edges.push([cluster[a], cluster[b]]);
        if (cluster.length > 3 && rand() > 0.45) {
          edges.push([cluster[a], cluster[(a + 2) % cluster.length]]);
        }
      }
    });

    for (var t = 0; t < TRACKS.length; t++) {
      var next = (t + 1) % TRACKS.length;
      var from = t * perTrack + Math.floor(rand() * perTrack);
      var to = next * perTrack + Math.floor(rand() * perTrack);
      if (nodes[from] && nodes[to]) edges.push([from, to]);
      if (t + cols < TRACKS.length) {
        var down = (t + cols) * perTrack + Math.floor(rand() * perTrack);
        var src = t * perTrack + Math.floor(rand() * perTrack);
        if (nodes[src] && nodes[down]) edges.push([src, down]);
      }
    }
  }

  function resize() {
    var rect = hero.getBoundingClientRect();
    var nextW = Math.max(1, Math.round(rect.width));
    var nextH = Math.max(1, Math.round(rect.height));
    var nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    if (nextW === cssW && nextH === cssH && nextDpr === dpr && nodes.length) {
      draw();
      return;
    }
    cssW = nextW;
    cssH = nextH;
    dpr = nextDpr;
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildGraph();
    draw();
  }

  function step(dt) {
    var pad = 6;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      n.x += n.vx * dt;
      n.y += n.vy * dt;
      if (n.x < pad) { n.x = pad; n.vx = Math.abs(n.vx); }
      else if (n.x > cssW - pad) { n.x = cssW - pad; n.vx = -Math.abs(n.vx); }
      if (n.y < pad) { n.y = pad; n.vy = Math.abs(n.vy); }
      else if (n.y > cssH - pad) { n.y = cssH - pad; n.vy = -Math.abs(n.vy); }
    }
  }

  function draw() {
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.lineWidth = 1;
    ctx.lineCap = 'butt';

    for (var e = 0; e < edges.length; e++) {
      var a = nodes[edges[e][0]];
      var b = nodes[edges[e][1]];
      if (!a || !b) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = a.track.border;
      ctx.globalAlpha = 0.16;
      ctx.stroke();
    }

    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var s = n.r;
      ctx.globalAlpha = 0.34;
      ctx.fillStyle = n.track.border;
      ctx.fillRect(n.x - s, n.y - s, s * 2, s * 2);
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = n.track.fill;
      ctx.fillRect(n.x - s + 0.6, n.y - s + 0.6, Math.max(0.8, s * 2 - 1.2), Math.max(0.8, s * 2 - 1.2));
    }
    ctx.globalAlpha = 1;
  }

  function shouldRun() {
    return !reduceMotion && visible && pageVisible;
  }

  function stop() {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    lastTs = 0;
  }

  function tick(ts) {
    raf = 0;
    if (!shouldRun()) return;
    if (!lastTs) lastTs = ts;
    var dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    step(dt);
    draw();
    raf = requestAnimationFrame(tick);
  }

  function start() {
    if (!shouldRun() || raf) return;
    lastTs = 0;
    raf = requestAnimationFrame(tick);
  }

  function syncMotion() {
    reduceMotion = motionQuery.matches;
    if (reduceMotion) {
      stop();
      draw();
    } else {
      start();
    }
  }

  resize();
  start();

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(function () { resize(); }).observe(hero);
  } else {
    window.addEventListener('resize', resize);
  }

  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver(function (entries) {
      visible = !!(entries[0] && entries[0].isIntersecting);
      if (visible) start();
      else stop();
    }, { threshold: 0 }).observe(hero);
  }

  document.addEventListener('visibilitychange', function () {
    pageVisible = document.visibilityState !== 'hidden';
    if (pageVisible) start();
    else stop();
  });

  if (typeof motionQuery.addEventListener === 'function') {
    motionQuery.addEventListener('change', syncMotion);
  } else if (typeof motionQuery.addListener === 'function') {
    motionQuery.addListener(syncMotion);
  }
})();
