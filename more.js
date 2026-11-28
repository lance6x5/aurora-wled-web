/* R²z Aurora WLED · © 2026 Silverlight DevTech. All rights reserved. */
/* Extra screens built on app.js (window.Aurora): pixel sync.
 * Plain ES5 like app.js, so old tablets keep working. */
(function () {
  'use strict';
  var A = window.Aurora;
  if (!A) return;
  var $ = A.$, el = A.el, each = A.each, api = A.api, toast = A.toast;

  // ======================================================================== pixel sync
  // What each kind of light can show of a synced effect.
  var CAN = {
    wled: 'every LED', pixels: 'every LED', twinkly: 'every LED', nanoleaf: 'every panel', lifx: 'every zone (strips) or one colour',
    hue: 'gradient points or one colour', pixelblaze: null
  };
  var SH = { status: null, targets: null, layout: 'each', timer: null, shownIds: '' };

  function hex(rgb) { return '#' + rgb.map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join(''); }
  function rgbOf(h) { return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)]; }

  function showBody() {
    return {
      effect: $('showFx').value, layout: SH.layout, targets: SH.targets || [],
      colors: [$('showC1').value, $('showC2').value, $('showC3').value].map(rgbOf),
      speed: A.sliders.showSpeed.value, intensity: A.sliders.showIx.value, bri: A.sliders.showBri.value
    };
  }

  function renderShowStatus() {
    var st = SH.status, box = $('showStatus'), go = $('showGo');
    if (!st) return;
    if (st.running) {
      var notes = st.notes || {}, errs = st.errors || {}, n = st.lights.length;
      box.textContent = '● Running ' + st.show.effect + ' on ' + A.plural(n, 'light');
      box.className = 'show-status on';
      go.textContent = 'Update';
      var lines = [];
      each(keys(notes), function (id) { lines.push(nameOf(id) + ': ' + notes[id]); });
      each(keys(errs), function (id) { if (id !== 'show') lines.push(nameOf(id) + ': ' + errs[id]); });
      $('showNotes').textContent = lines.join(' · ');
    } else {
      box.textContent = 'Stopped';
      box.className = 'show-status';
      go.textContent = 'Start';
      $('showNotes').textContent = '';
    }
  }
  function keys(o) { return Object.keys(o || {}); }
  function nameOf(id) { var d = A.S.byId[id]; return d ? d.name : id; }

  function renderShowTargets() {
    var box = $('showTargets'), devs = A.S.devices;
    if (!SH.targets) {   // first time: the lights selected on the Control tab
      SH.targets = devs.filter(function (d) { return A.S.sel[d.id] && CAN[d.kind || 'wled'] !== null; }).map(function (d) { return d.id; });
    }
    A.clear(box);
    each(devs, function (d) {
      var kind = d.kind || 'wled', can = kind in CAN ? CAN[kind] : 'one colour';
      var lbl = el('label', 'show-target' + (can ? '' : ' cant')), cb = el('input');
      cb.type = 'checkbox';
      cb.disabled = !can;
      cb.checked = can && SH.targets.indexOf(d.id) >= 0;
      cb.onchange = function () {
        var i = SH.targets.indexOf(d.id);
        if (cb.checked && i < 0) SH.targets.push(d.id);
        if (!cb.checked && i >= 0) SH.targets.splice(i, 1);
      };
      lbl.appendChild(cb);
      lbl.appendChild(document.createTextNode(' ' + d.name + ' '));
      var leds = d.info && d.info.leds ? ' · ' + d.info.leds + ' LEDs' : '';
      lbl.appendChild(el('small', null, can ? can + leds : 'can\'t: its patterns are programs on the device'));
      box.appendChild(lbl);
    });
    SH.shownIds = devs.map(function (d) { return d.id; }).join(',');
  }

  function loadShow(done) {
    api('GET', '/api/show', null, function (r) {
      if (r.error) return;
      SH.status = r;
      var sel = $('showFx');
      if (!sel.options.length) {
        each(r.effects || [], function (n) { var o = el('option', null, n); o.value = n; sel.appendChild(o); });
        sel.value = 'Rainbow';
      }
      if (r.running) {
        var s = r.show;
        sel.value = s.effect;
        SH.targets = s.targets.slice(0);
        setLayout(s.layout);
        $('showC1').value = hex(s.colors[0] || [255, 0, 0]);
        $('showC2').value = hex(s.colors[1] || [0, 0, 255]);
        $('showC3').value = hex(s.colors[2] || [0, 255, 0]);
        A.sliders.showSpeed.set(s.speed);
        A.sliders.showIx.set(s.intensity);
        A.sliders.showBri.set(s.bri);
      }
      renderShowStatus();
      if (done) done();
    });
  }

  function setLayout(v) {
    SH.layout = v;
    each(document.querySelectorAll('#showLayout button'), function (b) { b.className = b.getAttribute('data-v') === v ? 'active' : ''; });
  }

  function startShow(quiet) {
    var body = showBody();
    if (!body.targets.length) return toast('Tick the lights to sync', true);
    $('showGo').disabled = true;
    api('POST', '/api/show', body, function (r) {
      $('showGo').disabled = false;
      if (r.error) return toast(r.error, true);
      SH.status = r;
      renderShowStatus();
      if (!quiet) toast('Pixel sync running on ' + A.plural(r.lights.length, 'light'));
    });
  }
  function liveUpdate() {   // while running, changes apply straight away
    if (!SH.status || !SH.status.running) return;
    clearTimeout(SH.timer);
    SH.timer = setTimeout(function () { startShow(true); }, 250);
  }

  function initShow() {
    if (!$('showPanel') || A.STANDALONE) return;
    A.makeSlider('showSpeed', liveUpdate, liveUpdate).set(128);
    A.makeSlider('showIx', liveUpdate, liveUpdate).set(128);
    A.makeSlider('showBri', liveUpdate, liveUpdate).set(200);
    each(document.querySelectorAll('#showLayout button'), function (b) {
      b.onclick = function () { setLayout(b.getAttribute('data-v')); liveUpdate(); };
    });
    each(['showFx', 'showC1', 'showC2', 'showC3'], function (id) { $(id).addEventListener('change', liveUpdate, false); });
    $('showGo').onclick = function () { startShow(false); };
    $('showStop').onclick = function () {
      api('POST', '/api/show/stop', {}, function (r) {
        if (r.error) return toast(r.error, true);
        SH.status = r;
        renderShowStatus();
        toast('Pixel sync stopped; lights go back to what they were showing');
      });
    };
    loadShow();
    setInterval(function () {   // keep the list and status fresh while the panel is on screen
      if (!$('showPanel').offsetParent) return;
      var ids = A.S.devices.map(function (d) { return d.id; }).join(',');
      if (ids !== SH.shownIds) renderShowTargets();
      loadShow();
    }, 3000);
    document.addEventListener('click', function (e) {
      var t = e.target && e.target.closest && e.target.closest('[data-tab="sync"]');
      if (t) setTimeout(function () { renderShowTargets(); loadShow(); }, 50);
    }, false);
  }

  initShow();
})();
