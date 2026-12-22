// Curriculum schematic map — node hover updates the fixed readout strip.
(function () {
  var map = document.querySelector('[data-curriculum-map]');
  if (!map) return;
  var readout = map.querySelector('[data-schematic-readout]');
  var nodes = Array.prototype.slice.call(map.querySelectorAll('[data-schematic-node]'));
  if (!readout || !nodes.length) return;

  var defaultText = readout.getAttribute('data-default') || 'HOVER A NODE // START WITH A LEVEL-1 BOOK';

  function show(node) {
    var starter = node.getAttribute('data-starter') || '';
    var label = node.getAttribute('data-label') || '';
    readout.textContent = starter
      ? 'START WITH: ' + starter.toUpperCase()
      : (label ? label.toUpperCase() : defaultText);
  }

  function clear() {
    var focused = map.querySelector('[data-schematic-node]:focus-visible');
    if (focused) show(focused);
    else readout.textContent = defaultText;
  }

  nodes.forEach(function (node) {
    node.addEventListener('mouseenter', function () { show(node); });
    node.addEventListener('focus', function () { show(node); });
    node.addEventListener('mouseleave', clear);
    node.addEventListener('blur', clear);
  });
})();
