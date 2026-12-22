// Architectural bookshelf — hover/focus updates the call-number readout.
(function () {
  var root = document.querySelector('[data-spine-wall]');
  if (!root) return;
  var readout = root.querySelector('[data-spine-readout-text]');
  var books = Array.prototype.slice.call(root.querySelectorAll('[data-spine-book]'));
  if (!readout || !books.length) return;

  var defaultText = readout.getAttribute('data-default') ||
    ('HOVER A SPINE // ' + books.length + ' BOOKS');

  function show(book) {
    var callNo = book.getAttribute('data-call') || '—';
    var title = book.getAttribute('data-title') || '';
    var author = book.getAttribute('data-author') || '';
    readout.textContent = callNo + ' // ' + title + ' — ' + author;
  }

  function clear() {
    var focused = root.querySelector('[data-spine-book]:focus-visible');
    if (focused) show(focused);
    else readout.textContent = defaultText;
  }

  books.forEach(function (book) {
    book.addEventListener('mouseenter', function () { show(book); });
    book.addEventListener('focus', function () { show(book); });
    book.addEventListener('mouseleave', clear);
    book.addEventListener('blur', clear);
  });
})();
