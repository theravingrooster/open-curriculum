// Shrink each front-cover title and author until the full wording fits the cover.
(function () {
  var MIN_PX = 5.5;

  function overflows(el) {
    return el.scrollHeight - el.clientHeight > 1 || el.scrollWidth - el.clientWidth > 1;
  }

  function fitText(el) {
    el.style.fontSize = '';
    var size = parseFloat(window.getComputedStyle(el).fontSize) || 15.5;
    var guard = 0;
    while (guard < 48 && size > MIN_PX && overflows(el)) {
      size -= 0.35;
      el.style.fontSize = size + 'px';
      guard += 1;
    }
  }

  function fitAll() {
    var nodes = document.querySelectorAll('.book-cover-title, .book-cover-author');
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
