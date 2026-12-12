/* Aurora · © 2026 Silverlight DevTech. All rights reserved. */
/* Design: Classic | New. The classic design is the app at the top folder, the new design is the same app in new/.
 * Both share the hub (or, in the web edition, this browser's storage), so switching keeps every light, room and scene.
 * The choice is remembered on this device under localStorage "aurora.design" ("classic" or "new"); anything else,
 * including a first visit, means classic. Loaded in <head> of both pages, so a page opened in the wrong design
 * moves to the right one before it is drawn. location.replace keeps the switch out of the Back button's history. */
(function () {
  var KEY = 'aurora.design';
  var here = document.documentElement.getAttribute('data-design') === 'new' ? 'new' : 'classic';

  function chosen() {
    try { return localStorage.getItem(KEY) === 'new' ? 'new' : 'classic'; } catch (e) { return here; }
  }
  function go(design) {
    // classic is ./, new is ./new/; links keep their ?wall=1, ?do=... or room part
    location.replace((here === 'new' ? '../' : '') + (design === 'new' ? 'new/' : '') + location.search + location.hash);
  }
  function check() { var c = chosen(); if (c !== here) go(c); }
  check();
  // A page brought back by the Back button can be the old design: check again.
  window.addEventListener('pageshow', function (e) { if (e.persisted) check(); });

  function choose(design) {
    try { localStorage.setItem(KEY, design); } catch (e) {}
    if (design !== here) go(design);
  }
  // Every [data-design] button in the page (header and This screen) switches; aria-pressed marks the current one.
  function wire(root) {
    var btns = (root || document).querySelectorAll('button[data-design]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i], d = b.getAttribute('data-design');
      b.setAttribute('aria-pressed', d === here ? 'true' : 'false');
      if (d === here && !/(^| )on( |$)/.test(b.className)) b.className += ' on';
      b.onclick = (function (d) { return function () { choose(d); }; })(d);
    }
  }
  window.AuroraDesign = { here: here, choose: choose, wire: wire };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { wire(); });
  else wire();
})();
