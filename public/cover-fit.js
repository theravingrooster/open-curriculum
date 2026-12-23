// Shrink each front-cover title until the full wording fits the cover.
(function () {
  var MIN_PX = 5.5;

  function fitTitle(title) {
    title.style.fontSize = '';
    var size = parseFloat(window.getComputedStyle(title).fontSize) || 15.5;
    var guard = 0;
    while (guard < 48 && size > MIN_PX) {
      var overflowY = title.scrollHeight - title.clientHeight > 1;
      var overflowX = title.scrollWidth - title.clientWidth > 1;
      if (!overflowY && !overflowX) break;
      size -= 0.35;
      title.style.fontSize = size + 'px';
      guard += 1;
    }
  }

  function fitAll() {
    var titles = document.querySelectorAll('.book-cover-title');
    for (var i = 0; i < titles.length; i++) fitTitle(titles[i]);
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
