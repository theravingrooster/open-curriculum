// Shrink each spine title and surname until the full wording fits the spine.
(function () {
  function overflows(el) {
    if (el.scrollHeight - el.clientHeight > 1 || el.scrollWidth - el.clientWidth > 1) return true;
    var lines = el.querySelectorAll('.spine-title-line');
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].scrollHeight - lines[i].clientHeight > 1 || lines[i].scrollWidth - lines[i].clientWidth > 1) {
        return true;
      }
    }
    return false;
  }

  function fitText(el) {
    var minPx = el.classList.contains('spine-surname') ? 4.4 : 5.5;
    el.style.fontSize = '';
    var size = parseFloat(window.getComputedStyle(el).fontSize) || 11;
    var guard = 0;
    while (guard < 64 && size > minPx && overflows(el)) {
      size -= 0.25;
      el.style.fontSize = size + 'px';
      guard += 1;
    }
    if (overflows(el) && size > minPx) {
      el.style.fontSize = minPx + 'px';
    }
  }

  function fitAll() {
    var nodes = document.querySelectorAll('.spine-title, .spine-surname');
    for (var i = 0; i < nodes.length; i++) fitText(nodes[i]);
  }

  function start() {
    fitAll();
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(fitAll);
    }
    window.addEventListener('resize', fitAll);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
