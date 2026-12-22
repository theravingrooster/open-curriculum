// Architectural bookshelf — hover/focus updates the track readout.
// On touch / coarse pointers, first tap previews; second tap opens the guide.
(function () {
  var root = document.querySelector('[data-spine-wall]');
  if (!root) return;
  var readout = root.querySelector('[data-spine-readout-text]');
  var openLink = root.querySelector('[data-spine-readout-open]');
  var books = Array.prototype.slice.call(root.querySelectorAll('[data-spine-book]'));
  var shelves = Array.prototype.slice.call(root.querySelectorAll('[data-bookcase-shelf]'));
  if (!readout || !books.length) return;

  var defaultText = readout.getAttribute('data-default') ||
    ('HOVER A SPINE // ' + books.length + ' BOOKS');
  var selected = null;
  var coarseQuery = window.matchMedia('(hover: none), (pointer: coarse), (max-width: 720px)');

  function isTouchMode() {
    return coarseQuery.matches;
  }

  function hideOpen() {
    if (!openLink) return;
    openLink.hidden = true;
    openLink.removeAttribute('href');
  }

  function show(book, withOpen) {
    var track = book.getAttribute('data-track') || '—';
    var title = book.getAttribute('data-title') || '';
    var author = book.getAttribute('data-author') || '';
    readout.textContent = track + ' // ' + title + ' — ' + author;
    if (withOpen && openLink) {
      var href = book.getAttribute('href') || '';
      if (href && href !== '/library') {
        openLink.href = href;
        openLink.hidden = false;
      } else {
        hideOpen();
      }
    } else {
      hideOpen();
    }
  }

  function clearSelection() {
    if (selected) selected.classList.remove('is-selected');
    selected = null;
  }

  function clear() {
    var focused = root.querySelector('[data-spine-book]:focus-visible');
    if (focused) show(focused, false);
    else if (selected && isTouchMode()) show(selected, true);
    else {
      readout.textContent = defaultText;
      hideOpen();
    }
  }

  function select(book) {
    if (selected && selected !== book) selected.classList.remove('is-selected');
    selected = book;
    book.classList.add('is-selected');
    show(book, true);
  }

  books.forEach(function (book) {
    book.addEventListener('mouseenter', function () {
      if (!isTouchMode()) show(book, false);
    });
    book.addEventListener('focus', function () { show(book, isTouchMode()); });
    book.addEventListener('mouseleave', clear);
    book.addEventListener('blur', clear);
    book.addEventListener('click', function (event) {
      if (!isTouchMode()) return;
      if (selected === book) return;
      event.preventDefault();
      select(book);
    });
  });

  document.addEventListener('click', function (event) {
    if (!isTouchMode() || !selected) return;
    if (root.contains(event.target)) return;
    clearSelection();
    readout.textContent = defaultText;
    hideOpen();
  });

  function updateShelfFade(shelf) {
    var row = shelf.querySelector('.arch-shelf-row') || shelf;
    var max = row.scrollWidth - row.clientWidth;
    var left = row.scrollLeft > 2;
    var right = max > 2 && row.scrollLeft < max - 2;
    shelf.classList.toggle('can-scroll-left', left);
    shelf.classList.toggle('can-scroll-right', right);
  }

  function bindShelf(shelf) {
    var row = shelf.querySelector('.arch-shelf-row') || shelf;
    var onScroll = function () { updateShelfFade(shelf); };
    row.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    updateShelfFade(shelf);
  }

  shelves.forEach(bindShelf);
  if (typeof coarseQuery.addEventListener === 'function') {
    coarseQuery.addEventListener('change', function () {
      if (!isTouchMode()) {
        clearSelection();
        hideOpen();
      }
    });
  }
})();
