/* Aurora · © 2026 Silverlight DevTech. All rights reserved. */
/* Aurora front-end: the lighting console for WLED.
 * Deliberately plain ES5 + XMLHttpRequest (no fetch, arrow functions, let/const, Promise)
 * so it keeps working on old Android / iPad browsers. */
(function () {
  'use strict';

  var POLL_MS = 3000;
  // Shared UI choices kept on the hub (so every tablet and phone sees the same favourites and order).
  var PREFS = {};
  function loadPrefs(done) {
    api('GET', '/api/prefs', null, function (r) {
      if (!r.error) PREFS = r.prefs || {};
      if (done) done();
    });
  }
  function savePref(key, value) {
    PREFS[key] = value;
    var body = {};
    body[key] = value;
    api('POST', '/api/prefs', { prefs: body }, function () {});
  }
  function prefList(key) { return PREFS[key] || []; }
  function isFav(kind, name) { return prefList(kind).indexOf(name) >= 0; }
  function toggleFav(kind, name) {
    var list = prefList(kind).slice(0), i = list.indexOf(name);
    if (i >= 0) list.splice(i, 1); else list.push(name);
    savePref(kind, list);
  }

  // The gel book: named colours, like the swatch book a lighting designer keeps in a pocket.
  var GELS = [
    ['Primary Red', [255, 0, 0]], ['Fire', [255, 56, 0]], ['Deep Amber', [255, 110, 0]], ['Medium Amber', [255, 160, 40]],
    ['Straw', [255, 214, 90]], ['Lemon', [255, 238, 0]], ['Lime', [140, 255, 0]], ['Primary Green', [0, 255, 40]],
    ['Jade', [0, 255, 160]], ['Sky Blue', [0, 190, 255]], ['Steel Blue', [110, 160, 255]], ['Deep Blue', [0, 60, 255]],
    ['Congo Blue', [40, 0, 255]], ['Violet', [150, 0, 255]], ['Magenta', [255, 0, 200]], ['Rose Pink', [255, 0, 100]],
    ['Bastard Amber', [255, 176, 120]], ['Warm White', [255, 197, 143]], ['Open White', [255, 255, 255]], ['Cool White', [201, 226, 255]]
  ];
  var SWATCHES = GELS.map(function (g) { return g[1]; });
  function gelName(c) {
    for (var i = 0; i < GELS.length; i++) { var g = GELS[i][1]; if (c && g[0] === c[0] && g[1] === c[1] && g[2] === c[2]) return GELS[i][0]; }
    return '';
  }

  var S = {
    devices: [], byId: {}, groups: [],
    sel: {}, selMode: 'all',
    tab: 'control', listTab: 'fx',
    meta: null, metaKey: null, metaLoading: null,
    presetList: null, presetKey: null,
    slot: 0, rgb: [255, 160, 0], white: 0, hsv: { h: 0.1, s: 1 },
    curFx: -1, curPal: -1,
    busyUntil: 0, polling: false, pollAgain: false, pollTimer: null,
    fwFiles: [], fwChoice: {}, fwChecked: {}, fwPass: {}, releases: null, jobId: null
  };

  // ======================================================================== helpers
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  // Line icons on a 24px grid, drawn as inline SVG so they follow the text colour (one stroke weight everywhere).
  var ICONS = {
    star: '<path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>',
    grip: '<path d="M5 8h14M5 12h14M5 16h14"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    film: '<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4"/>',
    party: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
    zones: '<rect x="2.5" y="9" width="19" height="6" rx="1"/><path d="M9 9v6M15 9v6"/>',
    photo: '<rect x="3" y="4.5" width="18" height="15" rx="1.5"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8.5"/>',
    share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'
  };
  function icon(name, label) {
    var d = document.createElement('div');
    d.innerHTML = '<svg class="ico" viewBox="0 0 24 24" ' + (label ? 'role="img" aria-label="' + label.replace(/"/g, '') + '"' : 'aria-hidden="true"') + '>' + ICONS[name] + '</svg>';
    return d.firstChild;
  }
  function now() { return new Date().getTime(); }
  function each(arr, fn) { for (var i = 0; i < arr.length; i++) fn(arr[i], i); }
  function keys(o) { return Object.keys(o); }
  function closest(node, cls) {
    while (node && node !== document) {
      if (node.classList && node.classList.contains(cls)) return node;
      node = node.parentNode;
    }
    return null;
  }
  function on(id, ev, fn) { $(id).addEventListener(ev, fn, false); }
  function pct(v) { return Math.round((v || 0) / 2.55) + '%'; }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function cssColor(c) { return (c && c.length >= 3) ? 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')' : '#333'; }
  function store(k, v) { try { localStorage.setItem('wledhub.' + k, JSON.stringify(v)); } catch (e) {} }
  function load(k, d) { try { var v = localStorage.getItem('wledhub.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }

  // On GitHub Pages there is no hub: pages/standalone.js answers the same /api calls from this browser.
  var STANDALONE = !!window.AuroraLocal;
  function api(method, path, body, cb, rawBody, onProgress) {
    if (STANDALONE) return window.AuroraLocal.api(method, path, body, cb, rawBody, onProgress);
    var x = new XMLHttpRequest();
    x.open(method, path, true);
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      var data;
      try { data = JSON.parse(x.responseText); } catch (e) { data = {}; }
      if (x.status === 0) data = { error: 'Cannot reach the hub' };
      else if (x.status >= 400 && !data.error) data.error = 'HTTP ' + x.status;
      if (cb) cb(data);
    };
    if (onProgress && x.upload) x.upload.onprogress = onProgress;
    if (rawBody) { x.setRequestHeader('Content-Type', 'application/octet-stream'); x.send(rawBody); }
    else if (body) { x.setRequestHeader('Content-Type', 'application/json'); x.send(JSON.stringify(body)); }
    else x.send(null);
  }

  var toastTimer = null;
  function toast(msg, bad, action) {
    var t = $('toast');
    clear(t);
    t.appendChild(el('span', null, msg));
    each(action ? [].concat(action).filter(Boolean) : [], function (act) {   // one action or a list, e.g. [Undo, Report]
      var b = el('button', 'toast-act', act.label);
      b.onclick = function () { t.className = ''; act.fn(); };
      t.appendChild(b);
    });
    t.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = bad ? 'bad' : ''; }, action ? 8000 : bad ? 6000 : 2500);
  }

  // ---- tap guard: a touch that moved, or one that lands right after a scroll (a finger stopping a fling),
  // is a scroll gesture, not a tap. Its click is swallowed before any button, card or list item sees it.
  var TG = { x: 0, y: 0, moved: false, flingStop: false, lastScroll: 0 };
  function installTapGuard() {
    document.addEventListener('touchstart', function (e) {
      var t = e.touches[0];
      TG.x = t.clientX; TG.y = t.clientY; TG.moved = false;
      TG.flingStop = now() - TG.lastScroll < 350;
    }, true);
    document.addEventListener('touchmove', function (e) {
      var t = e.touches[0];
      if (Math.abs(t.clientX - TG.x) > 10 || Math.abs(t.clientY - TG.y) > 10) TG.moved = true;
    }, true);
    document.addEventListener('scroll', function () { TG.lastScroll = now(); }, true);   // capture sees inner scrollers too
    document.addEventListener('mousedown', function () { TG.moved = false; TG.flingStop = false; }, true);
    document.addEventListener('click', function (e) {
      if (!TG.moved && !TG.flingStop) return;
      TG.moved = TG.flingStop = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);
  }

  // ---- touch-safe slider (replaces <input type=range>, which jumps the moment a scrolling finger lands on it).
  // The value only changes on a deliberate sideways drag or a still tap; a vertical swipe scrolls the page.
  // Vertical faders (class "v", the fader bank) move only when you grab the cap, relative to where you grabbed it, so the
  // value never jumps under your finger; a still tap on the slot jumps there; swipes anywhere else scroll the page.
  // Every fader is also a keyboard slider: arrows step 1 %, Page Up / Down 10 %, Home / End the ends.
  var sliders = {};
  function makeSlider(id, onInput, onChange) {
    var root = $(id), min = +root.getAttribute('data-min'), max = +root.getAttribute('data-max');
    var vert = /(^|\s)v(\s|$)/.test(root.className);
    var track = el('div', 'rs-track'), fill = el('div', 'rs-fill'), thumb = el('div', 'rs-thumb');
    var s = { value: min }, drag = null, mouse = null, start = min, keyTimer = null;
    track.appendChild(fill);
    track.appendChild(thumb);
    root.appendChild(track);
    root.setAttribute('role', 'slider');
    root.setAttribute('tabindex', '0');
    root.setAttribute('aria-valuemin', min);
    root.setAttribute('aria-valuemax', max);
    root.setAttribute('aria-orientation', vert ? 'vertical' : 'horizontal');
    function valueText(v) { return max === 255 ? pct(v) : max > 1000 ? v + ' K' : String(v); }
    function render() {
      var p = (s.value - min) / (max - min) * 100;
      if (vert) { fill.style.height = p + '%'; thumb.style.bottom = p + '%'; }
      else { fill.style.width = p + '%'; thumb.style.left = p + '%'; }
      root.setAttribute('aria-valuenow', s.value);
      root.setAttribute('aria-valuetext', valueText(s.value));
    }
    function setVal(v) {
      v = Math.max(min, Math.min(max, Math.round(v)));
      if (v !== s.value) { s.value = v; render(); onInput(v); }
    }
    function fromPos(x, y) {
      var r = track.getBoundingClientRect(), p = vert ? (r.bottom - y) / r.height : (x - r.left) / r.width;
      setVal(min + Math.max(0, Math.min(1, p)) * (max - min));
    }
    function fromGrab(dy) { setVal(start - dy / track.getBoundingClientRect().height * (max - min)); }
    function finish() {
      root.className = root.className.replace(' active', '');
      if (s.value !== start) onChange(s.value);
    }
    s.set = function (v) {
      if (drag || mouse || keyTimer || v === undefined || v === null) return;   // never fight the user's finger
      s.value = Math.max(min, Math.min(max, Math.round(v)));
      render();
    };
    s.relabel = function () {
      var from = root.getAttribute('data-label-from'), text = from && $(from) ? $(from).textContent : root.getAttribute('data-label');
      if (text) root.setAttribute('aria-label', text);
    };
    s.disable = function (off) { root.setAttribute('aria-disabled', off ? 'true' : 'false'); };
    root.addEventListener('touchstart', function (e) {
      if (TG.flingStop) { drag = null; return; }
      var t = e.touches[0];
      drag = { x: t.clientX, y: t.clientY, mode: null };
      start = s.value;
      if (vert && closest(e.target, 'rs-thumb')) { drag.mode = 'grab'; root.className += ' active'; }   // grabbed the cap
    }, false);
    root.addEventListener('touchmove', function (e) {
      if (!drag) return;
      var t = e.touches[0], dx = t.clientX - drag.x, dy = t.clientY - drag.y;
      if (!drag.mode) {
        if (vert) { if (Math.abs(dx) > 8 || Math.abs(dy) > 8) drag = null; return; }   // a swipe on the slot scrolls the page
        if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) { drag = null; return; }   // vertical: let the page scroll
        if (Math.abs(dx) < 8) return;
        drag.mode = 'drag';
        root.className += ' active';
      }
      e.preventDefault();
      if (drag.mode === 'grab') fromGrab(dy); else fromPos(t.clientX, t.clientY);
    }, { passive: false });
    root.addEventListener('touchend', function () {
      if (!drag) return;
      var tap = !drag.mode && !TG.moved, x = drag.x, y = drag.y;
      drag = null;
      if (tap) fromPos(x, y);
      finish();
    }, false);
    root.addEventListener('touchcancel', function () { drag = null; finish(); }, false);
    root.addEventListener('mousedown', function (e) {
      mouse = { grab: vert && !!closest(e.target, 'rs-thumb'), y: e.clientY };
      start = s.value;
      root.className += ' active';
      if (!mouse.grab) fromPos(e.clientX, e.clientY);
      e.preventDefault();
      if (root.focus) root.focus();
    }, false);
    window.addEventListener('mousemove', function (e) {
      if (!mouse) return;
      if (mouse.grab) fromGrab(e.clientY - mouse.y); else fromPos(e.clientX, e.clientY);
    }, false);
    window.addEventListener('mouseup', function () { if (mouse) { mouse = null; finish(); } }, false);
    root.addEventListener('keydown', function (e) {
      var k = e.keyCode, step = Math.max(1, Math.round((max - min) / 100)), big = Math.max(step, Math.round((max - min) / 10)), v = s.value;
      if (k === 37 || k === 40) v -= step;
      else if (k === 39 || k === 38) v += step;
      else if (k === 34) v -= big;
      else if (k === 33) v += big;
      else if (k === 36) v = min;
      else if (k === 35) v = max;
      else return;
      e.preventDefault();
      if (!keyTimer) start = s.value;
      setVal(v);
      clearTimeout(keyTimer);
      keyTimer = setTimeout(function () { keyTimer = null; if (s.value !== start) onChange(s.value); }, 400);
    }, false);
    s.relabel();
    render();
    sliders[id] = s;
    return s;
  }

  function devName(id) { var d = S.byId[id]; return d ? d.name : id; }

  // Summarise a {results:{id:{ok,error}}} response. Silent on full success unless a label is given.
  // A Report button for error messages: opens the feedback form with the error already filled in.
  function reportAction(msg) {
    return { label: 'Report', fn: function () {
      openReportForm('bug', { title: String(msg).slice(0, 100), details: 'This message appeared: ' + msg + '\n\nWhat I was doing: ' });
    } };
  }
  function report(r, label) {
    notePinErrors(r.results);
    if (r.error) { toast(r.error, true, /reach|HTTP 5|timeout|failed|error/i.test(r.error) ? reportAction(r.error) : null); return; }
    var res = r.results || {}, ok = 0, bad = [];
    for (var id in res) {
      if (res[id].ok) ok++; else bad.push(devName(id) + ': ' + res[id].error);
    }
    var undo = label && r.undo && ok ? { label: 'Undo', fn: function () { undoLast(r.undo); } } : null;
    if (bad.length) {
      var msg = (label ? label + ': ' : '') + ok + ' ok, ' + bad.length + ' failed (' + bad.join('; ') + ')';
      return toast(msg, true, [undo, reportAction(msg)]);
    }
    else if (label) toast(label + ': ' + plural(ok, 'device'), false, undo);
  }
  // Puts every light touched by the last change back the way it was.
  function undoLast(id) {
    api('POST', '/api/undo', { id: id }, function (r) {
      if (r.error) return toast(r.error, true);
      applyStates(r);
      refreshSoon();
      toast('Undone: lights are back as they were');
    });
  }

  function applyStates(r) {
    var states = r.states || {};
    for (var id in states) {
      if (S.byId[id] && states[id] && states[id].seg) S.byId[id].state = states[id];
    }
    renderGrid();
  }

  function mainSeg(state) {
    if (!state || !state.seg || !state.seg.length) return null;
    var m = state.mainseg || 0;
    for (var i = 0; i < state.seg.length; i++) if (state.seg[i].id === m) return state.seg[i];
    return state.seg[0];
  }

  // ======================================================================== color math
  function hsv2rgb(h, s, v) {
    var i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s), r, g, b;
    switch (i % 6) {
      case 0: r = v; g = t; b = p; break;
      case 1: r = q; g = v; b = p; break;
      case 2: r = p; g = v; b = t; break;
      case 3: r = p; g = q; b = v; break;
      case 4: r = t; g = p; b = v; break;
      default: r = v; g = p; b = q;
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
  }
  function rgb2hs(c) {
    var r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d) % 6; else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
      h = (h / 6 + 1) % 1;
    }
    return { h: h, s: max ? d / max : 0 };
  }

  // ======================================================================== selection
  function selectedIds() {
    var out = [];
    each(S.devices, function (d) { if (S.sel[d.id]) out.push(d.id); });
    return out;
  }
  function targets() {
    var out = [];
    each(S.devices, function (d) { if (S.sel[d.id] && d.online) out.push(d.id); });
    return out;
  }
  var KIOSK = null;   // a shared room link: All on / All off only reach that room's lights
  function onlineIds() {
    var out = [];
    each(S.devices, function (d) { if (d.online && (!KIOSK || KIOSK.indexOf(d.id) >= 0)) out.push(d.id); });
    return out;
  }
  // Effects, palettes and presets come from a selected WLED light; other brands only have one colour.
  function isWled(d) { return !d.kind || d.kind === 'wled'; }
  function wledDevices() { return S.devices.filter(isWled); }
  function refDevice() {
    var other = null;
    for (var i = 0; i < S.devices.length; i++) {
      var d = S.devices[i];
      if (S.sel[d.id] && d.online) { if (isWled(d)) return d; other = other || d; }
    }
    return other;
  }
  function findGroup(id) {
    for (var i = 0; i < S.groups.length; i++) if (S.groups[i].id === id) return S.groups[i];
    return null;
  }

  function computeSelection() {
    if (S.selMode === 'all') {
      S.sel = {};
      each(S.devices, function (d) { S.sel[d.id] = true; });
    } else if (S.selMode.indexOf('group:') === 0) {
      var g = findGroup(S.selMode.slice(6));
      if (!g) { S.selMode = 'all'; return computeSelection(); }
      S.sel = {};
      each(g.members, function (id) { S.sel[id] = true; });
    } else {
      var keep = {};
      each(S.devices, function (d) { if (S.sel[d.id]) keep[d.id] = true; });
      S.sel = keep;
    }
  }

  function setSelMode(mode) {
    S.selMode = mode;
    if (mode === 'none') { S.selMode = 'custom'; S.sel = {}; }
    computeSelection();
    selectionChanged();
  }

  function toggleDevice(id) {
    S.selMode = 'custom';
    if (S.sel[id]) delete S.sel[id]; else S.sel[id] = true;
    selectionChanged();
  }

  function selectionChanged() {
    store('selMode', S.selMode);
    store('sel', S.sel);
    renderTargetBar();
    renderGrid();
    renderSelInfo();
    ensureMeta();
    if (S.listTab === 'presets') loadPresets(); else S.presetKey = null;
    syncControls(true);
  }

  // ======================================================================== sending
  function mergeState(a, b) {
    var o = {}, k, j;
    for (k in a) o[k] = a[k];
    for (k in b) {
      if (k === 'seg' && o.seg && !(o.seg instanceof Array) && !(b.seg instanceof Array)) {
        var s = {};
        for (j in o.seg) s[j] = o.seg[j];
        for (j in b.seg) s[j] = b.seg[j];
        o.seg = s;
      } else o[k] = b[k];
    }
    return o;
  }

  // Latest-wins sender for sliders / colour wheel: at most one request in flight, changes coalesced.
  var live = (function () {
    var inflight = false, queued = null;
    function go(state) {
      S.busyUntil = now() + 2500;
      if (inflight) { queued = queued ? mergeState(queued, state) : state; return; }
      var ids = targets();
      if (!ids.length) { toast('Select at least one online device', true); return; }
      inflight = true;
      api('POST', '/api/state', { targets: ids, state: state }, function (r) {
        inflight = false;
        report(r);
        applyStates(r);
        if (queued) { var q = queued; queued = null; go(q); }
      });
    }
    return go;
  })();

  function send(state, label, ids) {
    ids = ids || targets();
    if (!ids.length) { toast('Select at least one online device', true); return; }
    S.busyUntil = now() + 2500;
    api('POST', '/api/state', { targets: ids, state: state }, function (r) {
      report(r, label);
      applyStates(r);
      refreshSoon();
    });
  }

  function post(path, body, label, done) {
    api('POST', path, body, function (r) {
      report(r, label);
      if (r.states) applyStates(r);
      refreshSoon();
      if (done) done(r);
    });
  }

  function requireTargets() {
    var ids = targets();
    if (!ids.length) toast('Select at least one online device on the Control tab', true);
    return ids;
  }

  // ======================================================================== polling
  function poll() {
    if (S.polling) { S.pollAgain = true; return; }
    clearTimeout(S.pollTimer);
    S.polling = true;
    api('GET', '/api/devices', null, function (r) {
      S.polling = false;
      $('conn').className = 'dot ' + (r.error ? 'bad' : 'ok');
      if (!r.error) {
        S.devices = r.devices || [];
        S.groups = r.groups || [];
        S.byId = {};
        each(S.devices, function (d) { S.byId[d.id] = d; });
        computeSelection();
        renderTargetBar();
        renderGrid();
        renderSelInfo();
        ensureMeta();
        syncControls(false);
        if (S.tab === 'devices') renderDevicesTab();
        if (WALL.on) renderWall();
        updateBadges();
        checkBlackout();
        maybeOfferSetup();
        // The Update list is rendered once (it holds your choices); redo it only when the set of devices changes.
        if (S.tab === 'update' && S.devices.length !== S.fwDevCount) { renderFwDevices(); loadOtaLocks(); }
        if (S.tab === 'sync' || S.tab === 'settings') fillDevSelects();
        if (S.tab === 'settings') {
          if (CFG.edit) cfgChanged();
          else if (setSub === 'device' && !CFG.dev && $('cfgDevice').value) loadCfg($('cfgDevice').value);
          if (setSub === 'network' && !NET.loaded && !NET.loading) loadNetInfo();
        }
      }
      S.pollTimer = setTimeout(poll, S.pollAgain ? 300 : POLL_MS);
      S.pollAgain = false;
    });
  }
  function refreshSoon() { clearTimeout(S.pollTimer); S.pollTimer = setTimeout(poll, 500); }

  // ======================================================================== control tab
  function renderTargetBar() {
    var bar = $('targetbar');
    clear(bar);
    function chip(label, mode, active) {
      var b = el('button', 'chip' + (active ? ' active' : ''), label);
      b.setAttribute('data-mode', mode);
      bar.appendChild(b);
    }
    chip('All (' + S.devices.length + ')', 'all', S.selMode === 'all');
    each(S.groups, function (g) { chip(g.name, 'group:' + g.id, S.selMode === 'group:' + g.id); });
    chip('None', 'none', false);
  }

  // ---- your order for lights and scenes (shared on the hub); new ones go at the end
  function byPref(list, key) {
    var pos = {};
    each(prefList(key), function (id, i) { pos[id] = i; });
    return list.map(function (x, i) { return [x, pos[x.id] === undefined ? 1e6 + i : pos[x.id]]; })
      .sort(function (a, b) { return a[1] - b[1]; }).map(function (p) { return p[0]; });
  }
  function orderedDevices() { return byPref(S.devices, 'deviceOrder'); }
  // Control tab rooms: each group in turn, then the lights that aren't in a group.
  function controlRooms() {
    var devs = orderedDevices(), rooms = [], placed = {};
    each(S.groups, function (g) {
      var ids = devs.filter(function (d) { return g.members.indexOf(d.id) >= 0 && !placed[d.id]; }).map(function (d) { return d.id; });
      if (!ids.length) return;
      each(ids, function (id) { placed[id] = true; });
      rooms.push({ key: 'g:' + g.id, group: g.id, name: g.name, ids: ids });
    });
    var rest = devs.filter(function (d) { return !placed[d.id]; }).map(function (d) { return d.id; });
    if (rest.length) rooms.push({ key: 'rest', name: rooms.length ? 'Other lights' : '', ids: rest });
    return rooms;
  }
  var roomHeads = {};
  function buildRoomHead(key) {
    var h = { root: el('div', 'room-head') };
    h.root.setAttribute('data-room-head', key);
    h.name = el('span', 'rname');
    h.count = el('span', 'rcount');
    h.power = el('button', 'rpower', 'OFF');
    h.root.appendChild(h.name);
    h.root.appendChild(h.count);
    h.root.appendChild(h.power);
    return h;
  }
  function updateRoomHead(h, room) {
    var online = [], lit = 0;
    each(room.ids, function (id) { var d = S.byId[id]; if (d && d.online) { online.push(id); if (d.state && d.state.on) lit++; } });
    h.room = room;
    h.name.textContent = room.name;
    var grp = room.group ? findGroup(room.group) : null;
    h.count.textContent = (!online.length ? 'offline' : lit ? lit + ' of ' + online.length + ' on' : 'off') +
      (grp && grp.leader ? ' · ⇄ follows ' + devName(grp.leader) : '');
    h.power.textContent = lit ? 'ON' : 'OFF';
    h.power.className = 'rpower' + (lit ? ' on' : '');
    h.power.disabled = !online.length;
    h.online = online;
    h.lit = lit;
  }

  // ---- drag to arrange: hold the handle and move it; works with touch and mouse, in rows or grids
  function sortable(container, itemCls, sameAttr, onDone) {
    var drag = null;
    function start(e, x, y) {
      if (!closest(e.target, 'handle')) return;
      var it = closest(e.target, itemCls);
      if (!it) return;
      e.preventDefault();
      drag = { el: it };
      it.className += ' dragging';
    }
    function move(e, x, y) {
      e.preventDefault();
      var n = document.elementFromPoint(x, y), over = n && closest(n, itemCls);
      if (!over || over === drag.el || over.parentNode !== drag.el.parentNode) return;
      if (sameAttr && over.getAttribute(sameAttr) !== drag.el.getAttribute(sameAttr)) return;   // stay within the room
      var kids = [].slice.call(container.children), a = kids.indexOf(drag.el), b = kids.indexOf(over);
      container.insertBefore(drag.el, a < b ? over.nextSibling : over);
    }
    function end() {
      if (!drag) return;
      drag.el.className = drag.el.className.replace(' dragging', '');
      drag = null;
      onDone([].map.call(container.querySelectorAll('.' + itemCls), function (n) { return n.getAttribute('data-id'); }));
    }
    container.addEventListener('touchstart', function (e) { var t = e.touches[0]; start(e, t.clientX, t.clientY); }, { passive: false });
    container.addEventListener('touchmove', function (e) { if (drag) { var t = e.touches[0]; move(e, t.clientX, t.clientY); } }, { passive: false });
    container.addEventListener('touchend', end, false);
    container.addEventListener('touchcancel', end, false);
    container.addEventListener('mousedown', function (e) { start(e, e.clientX, e.clientY); }, false);
    window.addEventListener('mousemove', function (e) { if (drag) move(e, e.clientX, e.clientY); }, false);
    window.addEventListener('mouseup', end, false);
    return function () { return !!drag; };
  }
  var ARR = { on: false, dragging: function () { return false; } };
  function setArrange(on) {
    ARR.on = on;
    setBodyClass('arranging', on);
    $('arrangeBtn').textContent = on ? 'Done' : 'Arrange';
    if (on) toast('Drag the handles to change the order, then tap Done');
  }

  // ---- press and hold: quick controls for one light or a room
  var LP = { timer: null, fired: false };
  function longPress(container, find, fn) {
    var sx = 0, sy = 0;
    function cancel() { clearTimeout(LP.timer); LP.timer = null; }
    function begin(target, x, y) {
      sx = x;
      sy = y;
      cancel();
      LP.timer = setTimeout(function () { LP.timer = null; LP.fired = true; fn(target); }, 550);
    }
    function moved(x, y) { if (LP.timer && Math.abs(x - sx) + Math.abs(y - sy) > 10) cancel(); }
    function release() {
      cancel();
      if (LP.fired) setTimeout(function () { LP.fired = false; }, 450);   // the click that may follow is swallowed below
    }
    container.addEventListener('touchstart', function (e) {
      var t = e.touches[0], target = !ARR.on && !WALL.swallow && find(e.target);
      if (target) begin(target, t.clientX, t.clientY);
    }, false);
    container.addEventListener('touchmove', function (e) { var t = e.touches[0]; moved(t.clientX, t.clientY); }, false);
    container.addEventListener('touchend', release, false);
    container.addEventListener('touchcancel', release, false);
    container.addEventListener('mousedown', function (e) {
      var target = !e.button && !ARR.on && find(e.target);
      if (target) begin(target, e.clientX, e.clientY);
    }, false);
    container.addEventListener('mousemove', function (e) { moved(e.clientX, e.clientY); }, false);
    container.addEventListener('mouseup', release, false);
    container.addEventListener('contextmenu', function (e) {
      var target = !ARR.on && find(e.target);
      if (!target) return;
      e.preventDefault();
      if (LP.fired) return;
      cancel();
      fn(target);
    }, false);
  }
  function quickSender(ids) {
    var busy = false, next = null;
    function go(state) {
      next = state;
      if (busy) return;
      busy = true;
      var st = next;
      next = null;
      S.busyUntil = now() + 2500;
      api('POST', '/api/state', { targets: ids, state: st }, function (r) {
        applyStates(r);
        busy = false;
        if (next) go(next); else refreshSoon();
      });
    }
    return go;
  }
  function openQuick(ids, title) {
    var on = ids.filter(function (id) { return S.byId[id] && S.byId[id].online; });
    if (!on.length) return toast(title + ' is offline', true);
    var push = quickSender(on), first = S.byId[on[0]], lk = deviceLook(first), box = $('modalBox'), lit = 0, bri = 0;
    each(on, function (id) { var st = S.byId[id].state || {}; if (st.on) { lit++; bri += st.bri || 0; } });
    clear(box);
    var head = el('div', 'qs-head'), t = el('div', 't'), close = el('button', null, 'Done');
    t.appendChild(el('h3', null, title));
    t.appendChild(el('div', 'qs-sub', on.length > 1 ? plural(on.length, 'light') + (lit ? ' · ' + lit + ' on' : ' · off') : (lookText(lk) || (lit ? 'on' : 'off'))));
    head.appendChild(t);
    close.onclick = closeModal;
    head.appendChild(close);
    box.appendChild(head);
    var pw = el('div', 'row qs-power'), bOn = el('button', 'on', 'On'), bOff = el('button', 'off', 'Off');
    bOn.onclick = function () { push({ on: true }); };
    bOff.onclick = function () { push({ on: false }); };
    pw.appendChild(bOn);
    pw.appendChild(bOff);
    box.appendChild(pw);
    box.appendChild(el('div', 'qs-label', 'Brightness'));
    var sl = el('div', 'rs bri');
    sl.id = 'qsBri';
    sl.setAttribute('data-min', '1');
    sl.setAttribute('data-max', '255');
    sl.setAttribute('data-label', 'Brightness');
    box.appendChild(sl);
    box.appendChild(el('div', 'qs-label', 'Colour'));
    var cols = el('div', 'swatches qs-colors'), seen = {};
    each(prefList('recentColors').concat(SWATCHES), function (c) {
      var k = c.join(',');
      if (seen[k] || cols.children.length >= 16) return;
      seen[k] = true;
      var b = el('button', 'sw');
      b.style.background = cssColor(c);
      b.setAttribute('aria-label', gelName(c) || 'Recent colour');
      b.title = gelName(c) || 'Recent colour';
      b.onclick = function () { push({ on: true, seg: { col: [[c[0], c[1], c[2]]] } }); };
      cols.appendChild(b);
    });
    box.appendChild(cols);
    // Favourite effects and palettes, matched by name on each light's own firmware
    function chips(label, key, attr, names) {
      if (!names.length) return;
      box.appendChild(el('div', 'qs-label', label));
      var row = el('div', 'chips qs-chips');
      each(names, function (name) {
        var b = el('button', 'chip', name);
        b.onclick = function () {
          var per = {};
          each(on, function (id) {
            var d = S.byId[id], m = LOOK.meta[(d.info && d.info.ver) || '?'] || S.meta, i = m ? m[key].indexOf(name) : -1, seg = {};
            if (i < 0) return;
            seg[attr] = i;
            per[id] = { on: true, seg: seg };
          });
          if (!Object.keys(per).length) return toast(name + " isn't on these lights", true);
          api('POST', '/api/state', { perDevice: per }, function (r) { report(r); applyStates(r); refreshSoon(); });
        };
        row.appendChild(b);
      });
      box.appendChild(row);
    }
    chips('Favourite effects', 'eff', 'fx', ['Solid'].concat(prefList('favFx').filter(function (n) { return n !== 'Solid'; })));
    chips('Favourite palettes', 'pal', 'pal', prefList('favPal'));
    if (!prefList('favFx').length && !prefList('favPal').length)
      box.appendChild(el('div', 'hint', 'Star effects and palettes on the Control tab to see them here.'));
    $('modal').className = 'modal sheet';
    makeSlider('qsBri', function (v) { push({ on: true, bri: v }); }, function (v) { push({ on: true, bri: v }); });
    sliders.qsBri.set(lit ? Math.round(bri / lit) : 128);
  }

  var cards = {};
  function buildCard(id) {
    var c = { root: el('div', 'card') };
    c.root.setAttribute('data-id', id);
    c.check = el('button', 'check');   // the patch number: a key that selects the fixture
    c.check.setAttribute('aria-pressed', 'false');
    c.swatch = el('div', 'swatch');
    c.name = el('div', 'name');
    c.sub = el('div', 'sub');
    c.dots = el('span', 'dots');
    c.subText = el('span');
    c.sub.appendChild(c.dots);
    c.sub.appendChild(c.subText);
    c.mini = el('canvas', 'mini');
    c.power = el('button', 'power', 'OFF');
    var grip = el('span', 'handle');
    grip.appendChild(icon('grip'));
    grip.title = 'Drag to move';
    c.root.appendChild(grip);
    c.root.appendChild(c.check);
    c.root.appendChild(c.swatch);
    c.root.appendChild(c.name);
    c.root.appendChild(c.sub);
    c.root.appendChild(c.mini);
    c.root.appendChild(c.power);
    return c;
  }
  function updateCard(c, d, n) {
    var st = d.state || {}, seg = mainSeg(st) || {}, col = seg.col && seg.col[0];
    var cls = 'card';
    if (S.sel[d.id]) cls += ' sel';
    if (!d.online) cls += ' offline';
    else if (!st.on) cls += ' off';
    if (KIOSK && KIOSK.indexOf(d.id) < 0) cls += ' kiosk-hide';   // a shared room link shows only that room
    if (c.root.className !== cls) c.root.className = cls;
    c.name.textContent = d.name;
    var num = (n < 10 ? '0' : '') + n;
    if (c.check.textContent !== num) c.check.textContent = num;
    c.check.setAttribute('aria-pressed', S.sel[d.id] ? 'true' : 'false');
    c.check.setAttribute('aria-label', d.name + ', fixture ' + n);
    c.check.title = S.sel[d.id] ? 'Selected: tap to leave it out' : 'Tap to select';
    var sub, lk = c.look = d.online ? deviceLook(d) : null, look = lookText(lk);
    if (!d.online) sub = 'offline' + (d.error ? ' (' + d.error + ')' : '');
    else {
      sub = (st.on ? pct(st.bri) : 'off') + (look ? ' · ' + look : '');
      if (st.on && st.udpn && st.udpn.send) sub += ' · sync';
      if (d.info && typeof d.info.signal === 'number' && d.info.signal < 30) sub += ' · weak Wi-Fi (' + d.info.signal + '%)';
    }
    c.subText.textContent = sub;
    c.sub.title = sub;
    lookDots(c.dots, d.online ? seg.col : null);
    var bg = col && (col[0] || col[1] || col[2]) ? cssColor(col) : (col && col[3] ? '#fff1d6' : '#333');
    c.swatch.style.background = bg;
    c.power.textContent = st.on ? 'ON' : 'OFF';
    c.power.className = 'power' + (st.on && d.online ? ' on' : '');
    c.power.setAttribute('aria-label', d.name + ' power');
    c.power.setAttribute('aria-pressed', st.on && d.online ? 'true' : 'false');
    c.power.disabled = !d.online;
  }
  function renderGrid() {
    var grid = $('devgrid'), seen = {}, heads = {}, want = [], patch = 0;
    each(controlRooms(), function (room) {
      if (room.name) {
        var h = roomHeads[room.key] || (roomHeads[room.key] = buildRoomHead(room.key));
        heads[room.key] = true;
        updateRoomHead(h, room);
        want.push(h.root);
      }
      each(room.ids, function (id) {
        var c = cards[id] || (cards[id] = buildCard(id));
        seen[id] = true;
        updateCard(c, S.byId[id], ++patch);
        c.root.setAttribute('data-room', room.key);
        want.push(c.root);
      });
    });
    if (!ARR.dragging()) each(want, function (node, i) { if (grid.children[i] !== node) grid.insertBefore(node, grid.children[i] || null); });
    for (var id in cards) {
      if (!seen[id]) { grid.removeChild(cards[id].root); delete cards[id]; }
    }
    for (var k in roomHeads) {
      if (!heads[k]) { grid.removeChild(roomHeads[k].root); delete roomHeads[k]; }
    }
    renderEmptyDevices();
  }

  function renderEmptyDevices() {
    var box = $('emptyMsg');
    if (S.devices.length) { box.className = 'hidden'; return; }
    if (box.className === 'strip-empty') return;
    box.className = 'strip-empty';
    clear(box);
    box.appendChild(el('b', null, 'Find your lights'));
    box.appendChild(document.createTextNode('Scan the network this ' + (STANDALONE ? 'phone or tablet' : 'hub') + ' is on for lights, or add one by its address.'));
    var go = el('button', 'primary', 'Find devices'), msg = el('p', 'hint'), manual = el('div', 'row hidden'), links = el('div', 'row');
    go.style.display = 'block';
    var host = el('input'), add = el('button', null, 'Add');
    host.type = 'text';
    host.placeholder = 'IP address, e.g. 192.168.1.50, or a range like 192.168.1.0/24';
    manual.appendChild(host);
    manual.appendChild(add);
    var typeIt = el('button', 'linkish', 'Type an address instead'), more = el('button', 'linkish', 'More options');
    typeIt.onclick = function () { manual.className = 'row'; host.focus(); };
    more.onclick = function () { showTab('devices'); };
    links.appendChild(typeIt);
    links.appendChild(more);
    function found(r, what) {
      go.disabled = false;
      go.textContent = 'Scan again';
      if (r.error && /already running/.test(r.error)) {   // the hub's own start-up scan: wait for it, then look again
        go.disabled = true;
        go.textContent = 'Scanning…';
        msg.textContent = 'Already looking for lights… they appear here as they are found.';
        refreshSoon();
        return setTimeout(function () { if (!S.devices.length) api('POST', '/api/discover', { subnets: [] }, function (res) { found(res, (res.subnets || []).join(', ') || what); }); }, 4000);
      }
      if (r.error) { msg.textContent = r.error; manual.className = 'row'; return; }
      refreshSoon();
      var n = r.found ? r.found.length : 1;
      if (n) { var said = r.found ? 'Found ' + plural(n, 'light') : 'Light added'; toast(said); msg.textContent = said + '.'; }
      else {
        msg.textContent = 'No lights found on ' + what + '. Check they are switched on and on the same Wi-Fi, or type an address or range below.';
        manual.className = 'row';
      }
    }
    // Scan straight away: the networks this device is connected to (worked out by the hub, or by the browser).
    go.onclick = function () {
      go.disabled = true;
      go.textContent = 'Scanning…';
      api('GET', '/api/subnets', null, function (r) {
        var nets = (r.subnets || []).filter(function (n) { return /^\d/.test(n); });
        var what = nets.length ? nets.join(', ') : 'your home network';
        msg.textContent = 'Looking for lights on ' + what + ' (up to a minute)…';
        api('POST', '/api/discover', { subnets: [] }, function (res) { found(res, (res.subnets || []).join(', ') || what); });
      });
    };
    add.onclick = function () {
      var v = host.value.trim();
      if (!v) return host.focus();
      add.disabled = true;
      msg.textContent = /\//.test(v) ? 'Scanning ' + v + '…' : 'Adding ' + v + '…';
      function done(r) { add.disabled = false; found(r, v); }
      if (/\//.test(v)) api('POST', '/api/discover', { subnets: v.split(/[\s,]+/) }, done);
      else api('POST', '/api/devices/add', { host: v }, done);
    };
    host.onkeydown = function (e) { if (e.keyCode === 13) add.onclick(); };
    box.appendChild(go);
    box.appendChild(msg);
    box.appendChild(manual);
    box.appendChild(links);
  }

  function renderSelInfo() {
    var sel = selectedIds().length, t = targets().length;
    $('selInfo').textContent = sel ? (plural(sel, 'device') + ' selected' + (t < sel ? ' (' + t + ' online)' : '')) : 'Nothing selected';
    each(document.querySelectorAll('.selCount'), function (n) { n.textContent = t; });
  }

  function setLabel(id, v) {
    var lbl = $(id + 'Val');
    if (lbl) lbl.textContent = (id === 'bri' || id === 'sx' || id === 'ix' || id === 'white') ? pct(v) : v;
  }
  function setSlider(id, v) {
    if (v === undefined || v === null || !sliders[id]) return;
    sliders[id].set(v);
    setLabel(id, sliders[id].value);
  }

  function syncControls(force) {
    if (!force && now() < S.busyUntil) return;
    var d = refDevice();
    if (!d) return;
    var st = d.state || {}, seg = mainSeg(st) || {};
    setSlider('bri', st.bri);
    setSlider('sx', seg.sx);
    setSlider('ix', seg.ix);
    var c = seg.col && seg.col[S.slot];
    if (c && c.length >= 3) {
      S.rgb = [c[0], c[1], c[2]];
      S.white = c[3] || 0;
      S.hsv = rgb2hs(S.rgb);
      setSlider('white', S.white);
      placeMarker();
    }
    if (S.curFx !== seg.fx || S.curPal !== seg.pal) {
      S.curFx = seg.fx;
      S.curPal = seg.pal;
      markActiveItems();
      updatePreviewUi();
    }
  }

  // ---- color wheel
  function initWheel() {
    var cv = $('wheel'), css = 240, dpr = window.devicePixelRatio || 1, px = Math.round(css * Math.min(dpr, 2));
    cv.width = px; cv.height = px;
    var ctx = cv.getContext('2d'), img = ctx.createImageData(px, px), d = img.data, r = px / 2;
    for (var y = 0; y < px; y++) {
      for (var x = 0; x < px; x++) {
        var dx = x + 0.5 - r, dy = y + 0.5 - r, dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > r) continue;
        var c = hsv2rgb((Math.atan2(dy, dx) / (2 * Math.PI) + 1) % 1, dist / r, 1), o = (y * px + x) * 4;
        d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2];
        d[o + 3] = dist > r - 1.5 ? Math.max(0, Math.round((r - dist) / 1.5 * 255)) : 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    var dragging = false, touchActive = false;
    function pick(cx, cy) {
      var rect = cv.getBoundingClientRect(), rr = rect.width / 2;
      var dx = cx - rect.left - rr, dy = cy - rect.top - rr;
      S.hsv = { h: (Math.atan2(dy, dx) / (2 * Math.PI) + 1) % 1, s: Math.min(1, Math.sqrt(dx * dx + dy * dy) / rr) };
      S.rgb = hsv2rgb(S.hsv.h, S.hsv.s, 1);
      placeMarker();
      sendColor();
    }
    function touch(e) {
      e.preventDefault();
      if (e.type === 'touchstart') touchActive = !TG.flingStop;   // a finger stopping a fling doesn't pick a color
      if (!touchActive) return;
      var t = e.touches[0];
      pick(t.clientX, t.clientY);
    }
    cv.addEventListener('touchstart', touch, false);
    cv.addEventListener('touchmove', touch, false);
    cv.addEventListener('mousedown', function (e) { dragging = true; pick(e.clientX, e.clientY); }, false);
    window.addEventListener('mousemove', function (e) { if (dragging) pick(e.clientX, e.clientY); }, false);
    window.addEventListener('mouseup', function () { dragging = false; }, false);
  }
  function placeMarker() {
    var r = 120, a = S.hsv.h * 2 * Math.PI, dist = S.hsv.s * r, m = $('marker');
    m.style.left = (r + Math.cos(a) * dist) + 'px';
    m.style.top = (r + Math.sin(a) * dist) + 'px';
    m.style.background = cssColor(S.rgb);
    $('colorPreview').style.background = cssColor(S.rgb);
    var key = S.rgb[0] + ',' + S.rgb[1] + ',' + S.rgb[2], name = gelName(S.rgb);
    $('colorPreview').setAttribute('aria-label', 'Current colour: ' + (name || 'rgb ' + key));
    each($('swatches').children, function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-c') === key ? 'true' : 'false'); });
  }
  // Colours you pick are remembered (once you settle on one) in a shared "Recent" row.
  var recentTimer = null;
  function rememberColor() {
    clearTimeout(recentTimer);
    recentTimer = setTimeout(function () {
      var c = [S.rgb[0], S.rgb[1], S.rgb[2]], list = [c];
      each(prefList('recentColors'), function (x) {
        if (list.length < 8 && Math.abs(x[0] - c[0]) + Math.abs(x[1] - c[1]) + Math.abs(x[2] - c[2]) > 24) list.push(x);
      });
      savePref('recentColors', list);
      renderRecentColors();
    }, 1500);
  }
  function renderRecentColors() {
    var box = $('recentColors'), list = prefList('recentColors');
    $('recentWrap').className = 'recent' + (list.length ? '' : ' hidden');
    clear(box);
    each(list, function (c) {
      var b = el('button', 'sw');
      b.style.background = cssColor(c);
      b.setAttribute('data-c', c.join(','));
      b.setAttribute('aria-label', gelName(c) || 'Recent colour ' + c.join(', '));
      b.title = gelName(c) || 'Recent colour';
      box.appendChild(b);
    });
  }
  // Colour temperature in kelvin -> RGB (Tanner Helland's approximation), for the warm-cool white slider.
  function kelvinRgb(k) {
    var t = k / 100, r, g, b;
    if (t <= 66) {
      r = 255;
      g = 99.4708025861 * Math.log(t) - 161.1195681661;
      b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
    } else {
      r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
      g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
      b = 255;
    }
    return [r, g, b].map(function (v) { return Math.max(0, Math.min(255, Math.round(v))); });
  }
  function sendColor() {
    rememberColor();
    var c = [S.rgb[0], S.rgb[1], S.rgb[2]];
    if (S.white) c.push(S.white);
    var cols = [];
    for (var i = 0; i < S.slot; i++) cols.push([]);   // empty arrays leave other colour slots untouched
    cols.push(c);
    live({ on: true, seg: { col: cols } });
  }
  function initSwatches() {
    var box = $('swatches');
    each(GELS, function (g) {
      var b = el('button', 'sw'), chip = el('span', 'gel');
      chip.style.background = cssColor(g[1]);
      b.appendChild(chip);
      b.appendChild(el('span', 'gname', g[0]));
      b.setAttribute('data-c', g[1].join(','));
      b.setAttribute('aria-pressed', 'false');
      box.appendChild(b);
    });
    function pickSwatch(e) {
      var b = closest(e.target, 'sw');
      if (!b) return;
      var p = b.getAttribute('data-c').split(',');
      S.rgb = [+p[0], +p[1], +p[2]];
      S.hsv = rgb2hs(S.rgb);
      placeMarker();
      sendColor();
    }
    box.addEventListener('click', pickSwatch, false);
    $('recentColors').addEventListener('click', pickSwatch, false);
    makeSlider('cct', function (k) {
      $('cctVal').textContent = k + ' K';
      S.rgb = kelvinRgb(k);
      S.hsv = rgb2hs(S.rgb);
      placeMarker();
      sendColor();
    }, function () {});
    sliders.cct.set(4000);
  }

  // ---- effects / palettes / presets
  function ensureMeta() {
    var d = refDevice();
    if (!d) return;
    var key = d.id + '|' + (d.info && d.info.ver);
    if (S.metaKey === key || S.metaLoading === key) return;
    S.metaLoading = key;
    api('GET', '/api/meta?id=' + encodeURIComponent(d.id), null, function (r) {
      S.metaLoading = null;
      if (r.error) return;
      S.metaKey = key;
      S.meta = r;
      loadPalx(d.id);
      renderList();
      renderGrid();
    });
  }

  function loadPresets(force) {
    var ids = targets(), key = ids.join(',');
    if (!force && S.presetKey === key && S.presetList) return renderList();
    S.presetKey = key;
    S.presetList = null;
    renderList();
    if (!ids.length) return;
    api('GET', '/api/presets?ids=' + encodeURIComponent(key), null, function (r) {
      if (S.presetKey !== key) return;
      S.presetList = r.presets || [];
      renderList();
    });
  }

  // ---- effect metadata from WLED's /json/fxdata: "<sliders>;<colors>;<palette>;<flags>;<defaults>"
  // e.g. "!,Duty cycle;!,!;!;01" -> Speed labelled "Speed" ("!" = default), Intensity labelled "Duty cycle".
  function fxInfo(id, meta) {
    var m = meta || S.meta, raw = m && m.fxdata && m.fxdata[id];
    var out = { sx: 'Speed', ix: 'Intensity', d2: false, audio: false, pal: true };
    // Solid (0) only ever shows colour 1; WLED sends it with no metadata at all, which must not read as "uses a palette".
    if (+id === 0 || raw === '') out.pal = false;
    if (typeof raw !== 'string' || !raw) return out;
    var parts = raw.split(';'), sl = (parts[0] || '').split(','), flags = parts[3] || '';
    function lab(v, def) { return v === undefined || v === '' ? null : (v === '!' ? def : v); }
    out.sx = lab(sl[0], 'Speed');
    out.ix = lab(sl[1], 'Intensity');
    out.d2 = flags.indexOf('2') >= 0;
    out.audio = /[vf]/.test(flags);
    out.pal = parts.length < 3 || parts[2] !== '';   // empty palette section = effect ignores palettes
    return out;
  }
  function fxName(id, meta) { var m = meta || S.meta; return (m && m.eff && m.eff[id]) || ''; }
  function palName(id, meta) { var m = meta || S.meta; return (m && m.pal && m.pal[id]) || ''; }
  function fxTags(box, info) {
    if (info.d2) box.appendChild(el('span', 'tag d2', '2D'));
    if (info.audio) box.appendChild(el('span', 'tag audio', 'sound'));
  }

  // ---- palette colours from WLED's /json/palx: [[pos, r, g, b], ...], or "c1"/"c2"/"c3" (the segment's
  // own colours) and "r" (random) for colour-dependent palettes.
  var BLACK = [0, 0, 0];
  function toRgb(v, def) {
    if (typeof v === 'string' && /^[0-9a-f]{6}/i.test(v)) v = [parseInt(v.substr(0, 2), 16), parseInt(v.substr(2, 2), 16), parseInt(v.substr(4, 2), 16)];
    return v && v.length >= 3 && (v[0] || v[1] || v[2]) ? [v[0], v[1], v[2]] : def;
  }
  function devColors(col) {
    col = col || [];
    var w = col[0] && col[0].length > 3 && col[0][3] ? [255, 241, 214] : [255, 160, 0];   // white channel only: warm white
    return { c1: toRgb(col[0], w), c2: toRgb(col[1], BLACK), c3: toRgb(col[2], BLACK) };
  }
  function palStops(id, cols, palx) {
    var px = palx || S.palx, raw = px && px[id];
    if (!id || !raw || !raw.length) return null;
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var e = raw[i], pos = raw.length > 1 ? i / (raw.length - 1) : 0, c;
      if (e instanceof Array) { pos = e[0] / 255; c = [e[1], e[2], e[3]]; }
      else c = e === 'c1' ? cols.c1 : e === 'c2' ? cols.c2 : e === 'c3' ? cols.c3 : hue(hash(id, i));
      out.push([pos, c]);
    }
    return out;
  }
  function palSample(stops, x) {
    x = ((x % 1) + 1) % 1;
    for (var i = 1; i < stops.length; i++) {
      if (x <= stops[i][0]) {
        var a = stops[i - 1], b = stops[i];
        return mixc(a[1], b[1], (x - a[0]) / ((b[0] - a[0]) || 1));
      }
    }
    return stops[stops.length - 1][1];
  }
  function palGradient(id) {
    if (!id) return 'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)';   // "Default": rainbow-ish
    var d = refDevice(), stops = palStops(id, devColors(d ? (mainSeg(d.state) || {}).col : null));
    if (!stops) return '#2a2f3c';
    return 'linear-gradient(to right, ' + stops.map(function (s) {
      return 'rgb(' + Math.round(s[1][0]) + ',' + Math.round(s[1][1]) + ',' + Math.round(s[1][2]) + ') ' + Math.round(s[0] * 100) + '%';
    }).join(', ') + ')';
  }
  function loadPalx(devId) {
    api('GET', '/api/palx?id=' + encodeURIComponent(devId), null, function (r) {
      if (r.error) return;
      S.palx = r.palx || {};
      if (S.listTab === 'pal') renderList();
    });
  }

  // ---- approximate effect preview: each WLED effect is matched by name to one of these animation styles.
  // p.ca(x) is the effect's colour at position x (palette if one is chosen and the effect uses it, else colour 1);
  // p.pc(x) is the same for rainbow-style effects, falling back to a colour wheel. With the "Default" palette
  // WLED draws most effects in colour 1, so everything except Rainbow / Colorloop uses p.ca.
  var FX_KINDS = [
    ['solid', /^solid$/], ['fire', /fire|flame|candle|lava/], ['police', /police|siren/],
    ['strobe', /strobe|blink|lightning|flash/], ['heartbeat', /heart/], ['breathe', /breath|^fade|pulse|glow/],
    ['meteor', /meteor|comet|shooting|drip|rain(?!bow)|rocket/], ['scan', /scan|larson|knight|sinelon|lighthouse|radar|spot/],
    ['bounce', /bounc|juggle|popcorn|balls|ping|pong|bpm/],
    ['chase', /chase|theater|running|marquee|tricolor|railway|stripe|train|android|dual/],
    ['wipe', /wipe|sweep|loading|percent/],
    ['twinkle', /twinkl|sparkl|glitter|star|fairy|firework|dissolve|random|confetti|snow|ice|halloween|fill noise/],
    ['colorloop', /colorloop|color loop|cycle/], ['rainbow', /rainbow|pride/]
  ];
  function fxKind(name) {
    var n = (name || '').toLowerCase();
    for (var i = 0; i < FX_KINDS.length; i++) if (FX_KINDS[i][1].test(n)) return FX_KINDS[i][0];
    return 'flow';
  }
  function hash(a, b) { var x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); }
  function mixc(a, b, f) { return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; }
  function scalec(c, f) { return [c[0] * f, c[1] * f, c[2] * f]; }
  function hue(x) { return hsv2rgb(((x % 1) + 1) % 1, 1, 1); }
  var FX_RENDER = {
    solid: function (i, n, t, p) { return p.ca(i / n); },
    strobe: function (i, n, t, p) { return (t * p.rate * 2) % 1 < 0.2 + p.k * 0.5 ? p.ca(i / n) : p.c2; },
    breathe: function (i, n, t, p) { return mixc(p.c2, p.ca(i / n), 0.5 - 0.5 * Math.cos(t * p.rate * 2.5)); },
    heartbeat: function (i, n, t, p) {
      var ph = (t * p.rate * 0.7) % 1, f = Math.max(Math.exp(-Math.pow((ph - 0.1) / 0.05, 2)), 0.7 * Math.exp(-Math.pow((ph - 0.3) / 0.05, 2)));
      return scalec(p.ca(i / n), 0.12 + 0.88 * f);
    },
    wipe: function (i, n, t, p) {
      var ph = (t * p.rate * 0.4) % 2, on = i / n < (ph % 1);
      return ph < 1 ? (on ? p.ca(i / n) : p.c2) : (on ? p.c2 : p.ca(i / n));
    },
    scan: function (i, n, t, p) {
      var pos = (0.5 - 0.5 * Math.cos(t * p.rate * 1.6)) * (n - 1), w = 1.5 + p.k * 4;
      return mixc(p.c2, p.ca(pos / n), Math.max(0, 1 - Math.abs(i - pos) / w));
    },
    bounce: function (i, n, t, p) {
      var c = BLACK;
      for (var b = 0; b < 3; b++) {
        var pos = Math.abs(Math.sin(t * p.rate * (0.6 + 0.25 * b) + b * 1.3)) * (n - 1), f = Math.max(0, 1 - Math.abs(i - pos) / 1.6);
        if (f > 0) c = mixc(c, p.ca(b / 3 + t * 0.05), f);
      }
      return c;
    },
    twinkle: function (i, n, t, p) {
      var ph = t * p.rate * 1.5 + hash(i, 1) * 7, slot = Math.floor(ph);
      if (hash(i, slot) > 0.15 + p.k * 0.55) return scalec(p.c2, 0.3);
      return scalec(p.ca(hash(i, slot + 3)), Math.sin((ph - slot) * Math.PI));
    },
    chase: function (i, n, t, p) {
      var w = 2 + Math.round((1 - p.k) * 4), pos = Math.floor(i - t * p.rate * 8);
      return ((pos % (w * 2)) + w * 2) % (w * 2) < w ? p.ca(i / n) : p.c2;
    },
    meteor: function (i, n, t, p) {
      var head = ((t * p.rate * 0.5) % 1.4) * n, d = head - i, len = n * (0.25 + p.k * 0.35);
      if (d < 0 || d > len) return BLACK;
      return scalec(p.ca(i / n), Math.pow(1 - d / len, 2) * (0.65 + 0.35 * hash(i, Math.floor(t * 15))));
    },
    fire: function (i, n, t, p) {
      var x = i / n, fl = 0.55 + 0.45 * hash(i, Math.floor(t * (6 + p.rate * 10)));
      var heat = Math.max(0, Math.min(1, (1.15 - x * (1.3 - p.k * 0.5)) * fl));
      if (p.palOn) return scalec(palSample(p.stops, heat * 0.94), Math.min(1, heat * 1.6));   // fire mapped onto the palette
      return heat < 0.5 ? [heat * 2 * 255, 0, 0] : [255, (heat - 0.5) * 2 * 210, (heat > 0.85 ? (heat - 0.85) * 6 * 120 : 0)];
    },
    police: function (i, n, t, p) {
      var on = Math.floor(t * p.rate * 4) % 2;
      return (i < n / 2) === !!on ? [255, 0, 0] : [0, 40, 255];
    },
    rainbow: function (i, n, t, p) { return p.pc(i / n * (0.4 + p.k) + t * p.rate * 0.2); },
    colorloop: function (i, n, t, p) { return p.pc(t * p.rate * 0.15); },
    flow: function (i, n, t, p) {
      var a = 0.5 + 0.5 * Math.sin(i * 0.23 + t * p.rate * 1.4), b = 0.5 + 0.5 * Math.sin(i * 0.11 - t * p.rate * 0.9 + 2);
      return scalec(p.ca(a * 0.8 + t * 0.03), 0.35 + 0.65 * b);
    }
  };

  // ---- pending choices: tapping an effect, palette or preset previews it; Apply (or a second tap) sends it.
  // Effect and palette can be picked together and applied in one go. A preset replaces both.
  var PV = { fx: null, pal: null, preset: null, last: 0 };
  function pendingAny() { return PV.fx !== null || PV.pal !== null || PV.preset !== null; }
  function clearPending() { PV.fx = PV.pal = PV.preset = null; }
  function findPreset(name) {
    for (var i = 0; S.presetList && i < S.presetList.length; i++) if (S.presetList[i].name === name) return S.presetList[i];
    return null;
  }
  // What the preview shows: the running look with any pending changes on top.
  function previewLook() {
    var d = refDevice(), seg = d ? mainSeg(d.state) || {} : {};
    var look = { fx: S.curFx, pal: S.curPal, col: seg.col, sx: sliders.sx ? sliders.sx.value : 128, ix: sliders.ix ? sliders.ix.value : 128 };
    var pr = PV.preset !== null ? findPreset(PV.preset) : null;
    if (pr && pr.look) {
      for (var k in pr.look) if (k !== 'col' || (pr.look.col && pr.look.col.length)) look[k] = pr.look[k];
    } else {
      if (PV.fx !== null) look.fx = PV.fx;
      if (PV.pal !== null) look.pal = PV.pal;
    }
    return look;
  }
  function previewParams(look, meta, palx) {
    var p = devColors(look.col), info = fxInfo(look.fx, meta), stops = palStops(look.pal, p, palx);
    p.rate = 0.25 + (look.sx === undefined ? 128 : look.sx) / 255 * 2.5;
    p.k = (look.ix === undefined ? 128 : look.ix) / 255;
    p.palOn = !!stops && info.pal;
    p.stops = stops;
    p.ca = function (x) { return p.palOn ? palSample(stops, x) : p.c1; };
    p.pc = function (x) { return p.palOn ? palSample(stops, x) : hue(x); };
    return p;
  }
  // Draws an effect as a row of LEDs. o: meta/palx (that device's firmware), t (time, s), scale (brightness), px (LED pitch).
  function drawLeds(cv, look, h, o) {
    var w = cv.offsetWidth;
    if (!w) return;
    o = o || {};
    var dpr = Math.min(window.devicePixelRatio || 1, 2), W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    var p = previewParams(look, o.meta, o.palx), fn = FX_RENDER[fxKind(fxName(look.fx, o.meta))] || FX_RENDER.flow;
    var ctx = cv.getContext('2d'), n = Math.max(12, Math.min(48, Math.round(w / (o.px || 12)))), cw = W / n;
    var t = o.t !== undefined ? o.t : now() / 1000, k = o.scale || 1;
    ctx.fillStyle = '#07090d';
    ctx.fillRect(0, 0, W, H);
    for (var i = 0; i < n; i++) {
      var c = fn(i, n, t, p), r = Math.round(c[0] * k), g = Math.round(c[1] * k), b = Math.round(c[2] * k);
      ctx.fillStyle = 'rgba(' + r + ',' + g + ',' + b + ',0.25)';      // soft glow
      ctx.fillRect(i * cw, 0, cw, H);
      ctx.fillStyle = 'rgb(' + r + ',' + g + ',' + b + ')';             // the LED itself
      ctx.fillRect(i * cw + cw * 0.18, H * 0.25, cw * 0.64, H * 0.5);
    }
  }
  function drawPreview() { drawLeds($('fxCanvas'), previewLook(), 34); }

  // ---- what each light is running: names and palette colours per firmware version (devices may differ)
  var LOOK = { meta: {}, palx: {}, tried: {} };
  function lookMeta(d) {
    var ver = (d.info && d.info.ver) || '?';
    if (LOOK.meta[ver]) return LOOK.meta[ver];
    if (d.online && now() - (LOOK.tried[ver] || 0) > 30000) {
      LOOK.tried[ver] = now();
      api('GET', '/api/meta?id=' + encodeURIComponent(d.id), null, function (r) {
        if (r.error) return;
        LOOK.meta[ver] = r;
        renderGrid();
        if (WALL.on) renderWall();
        api('GET', '/api/palx?id=' + encodeURIComponent(d.id), null, function (p) { if (!p.error) LOOK.palx[ver] = p.palx || {}; });
      });
    }
    return null;
  }
  function deviceLook(d) {
    var st = d.state || {}, seg = mainSeg(st) || {}, ver = (d.info && d.info.ver) || '?';
    return { fx: seg.fx, pal: seg.pal, col: seg.col, sx: seg.sx, ix: seg.ix, meta: lookMeta(d), palx: LOOK.palx[ver],
      segs: (st.seg || []).length, on: !!(st.on && d.online), bri: st.bri, brand: isWled(d) ? null : (d.info && d.info.release) || d.kind };
  }
  // "Rainbow · Party" (the palette only when the effect uses one), plus a segment count when there are several.
  function lookText(lk) {
    if (lk && lk.brand) return lk.brand;
    if (!lk || !lk.meta || lk.fx === undefined) return '';
    var out = fxName(lk.fx, lk.meta) || 'Effect ' + lk.fx;
    if (fxInfo(lk.fx, lk.meta).pal && lk.pal !== undefined) out += ' · ' + (palName(lk.pal, lk.meta) || 'Default');
    if (lk.segs > 1) out += ' · ' + lk.segs + ' segments';
    return out;
  }
  function sameLook(a, b) { return a.fx === b.fx && a.pal === b.pal && JSON.stringify(a.col) === JSON.stringify(b.col); }
  // Up to three dots for colours 1-3 (black slots skipped; a white-only colour shows warm white).
  function lookDots(box, col) {
    var sig = JSON.stringify(col || null);
    if (box._sig === sig) return;
    box._sig = sig;
    clear(box);
    for (var i = 0; i < 3; i++) {
      var c = col && col[i], rgb = toRgb(c, null);
      if (!rgb && !(c && c[3])) continue;
      var dot = el('i');
      dot.style.background = rgb ? cssColor(rgb) : '#fff1d6';
      box.appendChild(dot);
    }
  }
  // Live strips on device cards and wall tiles: one shared loop that slows itself down on slow tablets.
  var MINI = { last: 0, gap: 66 };
  function drawMini(cv, lk, t, h) {
    if (!cv || !lk || lk.fx === undefined) return;
    // A light that is off shows its look as a dim still picture, drawn only when something changes.
    var still = !lk.on || DISP.calm;
    var sig = still ? [lk.on, lk.bri, lk.fx, lk.pal, JSON.stringify(lk.col), !!lk.meta, !!lk.palx, cv.offsetWidth].join('|') : null;
    if (sig && cv._sig === sig) return;
    cv._sig = sig;
    drawLeds(cv, lk, h, { meta: lk.meta, palx: lk.palx, t: still ? 0 : t, px: 8,
      scale: lk.on ? 0.55 + 0.45 * (lk.bri || 0) / 255 : 0.2 });
  }
  function drawMinis() {
    var start = now(), t = start / 1000;
    if (WALL.on) {
      if (WALL.dim) return;
      each(document.querySelectorAll('#wall canvas.leds'), function (cv) { drawMini(cv, cv._look, t, 10); });
    } else if (S.tab === 'control') {
      for (var id in cards) drawMini(cards[id].mini, cards[id].look, t, 10);
    } else return;
    MINI.gap = Math.max(66, Math.min(300, (now() - start) * 6));   // ~15 fps, fewer frames if drawing is slow
  }
  function previewLoop() {
    var raf = window.requestAnimationFrame || window.webkitRequestAnimationFrame || function (f) { return setTimeout(f, 33); };
    (function frame() {
      // Animate only while the Control tab is on screen, at ~30 fps to spare old tablets.
      if (S.tab === 'control' && !WALL.on && now() - PV.last > 30) { PV.last = now(); drawPreview(); }
      if (now() - MINI.last > MINI.gap) { MINI.last = now(); drawMinis(); }
      raf(frame);
    })();
  }

  function updatePreviewUi() {
    var look = previewLook(), pr = PV.preset !== null ? findPreset(PV.preset) : null, info = fxInfo(look.fx), notes = [];
    if (pr) {
      $('fxName').textContent = 'Preset: ' + pr.name;
      if (pr.look) notes.push(fxName(look.fx) + (look.pal ? ' · ' + palName(look.pal) : ''));
      else notes.push(pr.pl ? 'playlist, cycles through presets' : 'no effect saved in this preset');
    } else {
      $('fxName').textContent = fxName(look.fx) || '—';
      notes.push('Palette: ' + (palName(look.pal) || 'Default'));
      if (!info.pal && look.pal) notes.push('this effect ignores palettes');
    }
    notes.push(pendingAny() ? 'preview only, not applied yet' : 'running now');
    $('fxNote').textContent = notes.join(' · ');
    var tags = $('fxTags');
    clear(tags);
    fxTags(tags, info);
    var btn = $('fxApply'), n = targets().length;
    btn.disabled = !pendingAny() || !n;
    btn.textContent = pendingAny() ? 'Apply to ' + plural(n, 'device') : 'Applied';
    $('fxDiscard').style.display = pendingAny() ? '' : 'none';
    // The speed and intensity faders keep driving the running effect. They never move or vanish (a console's faders
    // don't); one the effect doesn't use is dimmed and says so.
    var sl = fxInfo(PV.fx !== null ? PV.fx : S.curFx);
    each([['sx', 'Speed'], ['ix', 'Intensity']], function (f) {
      var used = !!sl[f[0]];
      $(f[0] + 'Row').className = 'strip' + (used ? '' : ' na');
      $(f[0] + 'Row').title = used ? '' : 'Not used by this effect';
      $(f[0] + 'Name').textContent = sl[f[0]] || f[1];
      if (sliders[f[0]]) { sliders[f[0]].relabel(); sliders[f[0]].disable(!used); }
    });
  }

  function applyPresetByName(name) {
    var p = findPreset(name), per = {}, count = 0;
    if (!p) return;
    each(targets(), function (id) { if (p.ids[id] !== undefined) { per[id] = { ps: p.ids[id] }; count++; } });
    if (!count) return toast('None of the selected devices has that preset', true);
    post('/api/state', { perDevice: per }, name);
  }
  function applyPending() {
    if (PV.preset !== null) {
      var name = PV.preset;
      clearPending();
      applyPresetByName(name);
    } else {
      var seg = {};
      if (PV.fx !== null) { seg.fx = PV.fx; S.curFx = PV.fx; if (S.meta && S.meta.eff) seg.fxname = S.meta.eff[PV.fx]; }   // other brands pick effects by name
      if (PV.pal !== null) { seg.pal = PV.pal; S.curPal = PV.pal; }
      clearPending();
      if (keys(seg).length) live({ on: true, seg: seg });
    }
    markActiveItems();
    updatePreviewUi();
  }

  function renderList() {
    var box = $('list'), q = $('search').value.toLowerCase();
    clear(box);
    if (S.listTab === 'presets') {
      var n = targets().length;
      if (!n) return box.appendChild(el('div', 'hint', 'Select devices to see their presets.'));
      if (!S.presetList) return box.appendChild(el('div', 'hint', 'Loading presets…'));
      if (!S.presetList.length) return emptyState(box, 'No presets on these devices', 'Save presets in the WLED app and they show up here, matched by name across devices.');
      var plist = S.presetList.slice(0).sort(function (a, b) { return (isFav('favPresets', b.name) ? 1 : 0) - (isFav('favPresets', a.name) ? 1 : 0); });
      each(plist, function (p) {
        if (q && p.name.toLowerCase().indexOf(q) < 0) return;
        var have = 0;
        for (var k in p.ids) have++;
        var b = el('button', 'item', p.name);
        if (p.pl) b.appendChild(el('small', null, 'playlist'));
        if (have < n) b.appendChild(el('small', null, have + '/' + n));
        b.setAttribute('data-name', p.name);
        addStar(b, 'favPresets', p.name);
        box.appendChild(b);
      });
      markActiveItems();
      return updatePreviewUi();
    }
    if (!S.meta) return box.appendChild(el('div', 'hint', refDevice() ? 'Loading…' : 'Select an online device.'));
    var names = S.listTab === 'fx' ? S.meta.eff : S.meta.pal, items = [];
    for (var i = 0; i < names.length; i++) {
      var nm = names[i];
      if (!nm || nm === 'RSVD' || nm === '-') continue;
      if (q && nm.toLowerCase().indexOf(q) < 0) continue;
      items.push({ id: i, name: nm });
    }
    var favKey = S.listTab === 'fx' ? 'favFx' : 'favPal';
    items.sort(function (a, b) {
      var fa = isFav(favKey, a.name), fb = isFav(favKey, b.name);
      if (fa !== fb) return fa ? -1 : 1;
      if (a.id === 0) return -1;
      if (b.id === 0) return 1;
      return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1;
    });
    var favCount = items.filter(function (it) { return isFav(favKey, it.name); }).length;
    if (favCount && !q) box.appendChild(el('div', 'list-sep', 'Favourites'));
    each(items, function (it, n) {
      if (favCount && !q && n === favCount) box.appendChild(el('div', 'list-sep', 'All ' + (S.listTab === 'fx' ? 'effects' : 'palettes')));
      var b = el('button', 'item', it.name);
      b.setAttribute('data-id', it.id);
      addStar(b, favKey, it.name);
      if (S.listTab === 'fx') fxTags(b, fxInfo(it.id));
      else { var bar = el('span', 'pal-bar'); bar.style.background = palGradient(it.id); b.appendChild(bar); }
      box.appendChild(b);
    });
    markActiveItems();
    updatePreviewUi();
  }

  // A star on every list item: tap it to keep that effect, palette or preset at the top (shared on the hub).
  function addStar(b, kind, name) {
    var on = isFav(kind, name), s = el('span', 'star' + (on ? ' on' : ''));
    s.appendChild(icon('star', on ? 'Favourite' : 'Not a favourite'));
    s.setAttribute('data-fav', kind);
    s.title = on ? 'Remove from favourites' : 'Add to favourites';
    b.insertBefore(s, b.firstChild);
    b.setAttribute('data-fav-name', name);
    if (on) b.setAttribute('data-is-fav', '1');
  }

  function markActiveItems() {
    var tab = S.listTab;
    each($('list').children, function (b) {
      if (tab === 'presets') {
        var nm = b.getAttribute('data-name');
        if (nm !== null) b.className = 'item' + (nm === PV.preset ? ' previewing' : '') + (b.getAttribute('data-is-fav') ? ' fav' : '');
        return;
      }
      var id = b.getAttribute('data-id');
      if (id === null) return;
      var cur = tab === 'fx' ? S.curFx : S.curPal, pend = PV.preset === null ? PV[tab] : null;
      b.className = 'item' + (+id === cur ? ' active' : '') + (pend !== null && +id === pend ? ' previewing' : '') + (b.getAttribute('data-is-fav') ? ' fav' : '');
    });
  }

  function onListClick(e) {
    var b = closest(e.target, 'item');
    if (!b) return;
    var star = closest(e.target, 'star');
    if (star) {   // the star: favourite, don't preview
      toggleFav(star.getAttribute('data-fav'), b.getAttribute('data-fav-name'));
      return renderList();
    }
    if (S.listTab === 'presets') {
      var name = b.getAttribute('data-name');
      if (S.fxInstant || PV.preset === name) { clearPending(); PV.preset = name; return applyPending(); }
      clearPending();
      PV.preset = name;
    } else {
      var attr = S.listTab, id = +b.getAttribute('data-id'), cur = attr === 'fx' ? S.curFx : S.curPal;
      PV.preset = null;
      if (S.fxInstant) { PV[attr] = id; return applyPending(); }
      if (PV[attr] === id) return applyPending();        // a second tap on the previewed item applies it
      PV[attr] = id === cur ? null : id;                 // tapping what's already running cancels that change
    }
    markActiveItems();
    updatePreviewUi();
  }

  function initControlTab() {
    on('arrangeBtn', 'click', function () { setArrange(!ARR.on); });
    ARR.dragging = sortable($('devgrid'), 'card', 'data-room', function (order) {
      var rest = prefList('deviceOrder').filter(function (id) { return order.indexOf(id) < 0; });
      savePref('deviceOrder', order.concat(rest));
      renderGrid();
      if (WALL.on) renderWall();
    });
    longPress($('devgrid'), function (t) { return closest(t, 'card') || closest(t, 'room-head'); }, function (n) {
      if (n.className.indexOf('room-head') >= 0) {
        var h = roomHeads[n.getAttribute('data-room-head')];
        return openQuick(h.room.ids, h.room.name);
      }
      var id = n.getAttribute('data-id');
      openQuick([id], devName(id));
    });
    // Swallow the click that follows a press-and-hold, so it doesn't also select or toggle.
    document.addEventListener('click', function (e) {
      if (!LP.fired) return;
      LP.fired = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);
    $('targetbar').addEventListener('click', function (e) {
      var b = closest(e.target, 'chip');
      if (b) setSelMode(b.getAttribute('data-mode'));
    }, false);

    $('devgrid').addEventListener('click', function (e) {
      if (ARR.on) return;
      var head = closest(e.target, 'room-head');
      if (head) {
        var h = roomHeads[head.getAttribute('data-room-head')];
        if (closest(e.target, 'rpower')) return send({ on: !h.lit }, null, h.online);
        if (h.room.group) return setSelMode('group:' + h.room.group);   // tap a room name to select that room
        return;
      }
      var card = closest(e.target, 'card');
      if (!card) return;
      var id = card.getAttribute('data-id');
      if (closest(e.target, 'power')) {
        var d = S.byId[id];
        if (d) send({ on: !(d.state && d.state.on) }, null, [id]);
        return;
      }
      toggleDevice(id);
    }, false);

    on('selOn', 'click', function () { send({ on: true }); });
    on('selOff', 'click', function () { send({ on: false }); });

    function slider(id, build) {
      makeSlider(id, function (v) { setLabel(id, v); live(build(v)); }, function (v) { live(build(v)); });
    }
    slider('bri', function (v) { return { on: true, bri: v }; });
    slider('sx', function (v) { return { seg: { sx: v } }; });
    slider('ix', function (v) { return { seg: { ix: v } }; });
    slider('white', function (v) { S.white = v; return { on: true, seg: { col: colWithWhite() } }; });
    function colWithWhite() {
      var cols = [];
      for (var i = 0; i < S.slot; i++) cols.push([]);
      cols.push([S.rgb[0], S.rgb[1], S.rgb[2], S.white]);
      return cols;
    }

    $('slots').addEventListener('click', function (e) {
      var b = e.target.getAttribute && e.target.getAttribute('data-slot');
      if (b === null || b === undefined) return;
      S.slot = +b;
      each($('slots').children, function (x) { x.className = x.getAttribute('data-slot') === b ? 'active' : ''; });
      syncControls(true);
    }, false);

    $('ctlTabs').addEventListener('click', function (e) {
      var p = e.target.getAttribute && e.target.getAttribute('data-pane');
      if (p) setPane(p);
    }, false);
    setPane(load('pane', 'color'));
    on('search', 'input', renderList);
    on('list', 'click', onListClick);
    on('fxApply', 'click', applyPending);
    on('fxDiscard', 'click', function () { clearPending(); markActiveItems(); updatePreviewUi(); });
    S.fxInstant = load('fxInstant', false);
    $('fxInstant').checked = S.fxInstant;
    on('fxInstant', 'change', function () { S.fxInstant = $('fxInstant').checked; store('fxInstant', S.fxInstant); });
    previewLoop();

    initWheel();
    initSwatches();
    placeMarker();
  }

  // ======================================================================== control panes + scene strip
  // One pane at a time under the pinned brightness bar: Color, or one of the lists (effects / palettes / presets).
  function setPane(p) {
    if (['color', 'fx', 'pal', 'presets'].indexOf(p) < 0) p = 'color';
    S.pane = p;
    store('pane', p);
    each($('ctlTabs').children, function (b) { b.className = b.getAttribute('data-pane') === p ? 'active' : ''; });
    $('colorPane').style.display = p === 'color' ? '' : 'none';
    $('listPane').style.display = p === 'color' ? 'none' : '';
    if (p === 'color') return;
    if (S.listTab !== p) $('search').value = '';
    S.listTab = p;
    if (p === 'presets') loadPresets(true); else renderList();
  }

  S.scenes = [];
  function loadScenes() {
    api('GET', '/api/scenes', null, function (r) {
      if (r.error) return;
      S.scenes = byPref(r.scenes || [], 'sceneOrder');
      renderSceneStrip();
      if (WALL.on) renderWall();
    });
  }
  // Scene memories: numbered keys with an LED. The last one recalled stays lit; it blinks while the lights catch up.
  // Keys 1 to 9 recall the first nine (see initKeys).
  S.liveScene = load('liveScene', null);
  S.sceneBusy = null;
  function fireScene(s) {
    S.liveScene = s.id;
    S.sceneBusy = s.id;
    store('liveScene', s.id);
    setBlackout(null);
    renderSceneStrip();
    post('/api/scenes/apply', { id: s.id }, s.name, function () { S.sceneBusy = null; renderSceneStrip(); });
  }
  function renderSceneStrip() {
    var box = $('sceneStrip');
    clear(box);
    $('scenesEdit').style.display = S.scenes.length ? '' : 'none';
    if (!S.scenes.length) {
      var empty = el('div', 'strip-empty');
      empty.appendChild(el('b', null, 'Save your first scene'));
      empty.appendChild(document.createTextNode('Set the fixtures the way you like, then tap Save scene. Recall it later with one tap, or with key 1.'));
      box.appendChild(empty);
    }
    each(S.scenes, function (s, i) {
      var live = s.id === S.liveScene, b = el('button', 'scene-btn' + (live ? ' live' : '') + (s.id === S.sceneBusy ? ' busy' : ''));
      b.appendChild(el('span', 'mem', i < 9 ? String(i + 1) : '·'));
      b.appendChild(el('span', 'led'));
      b.appendChild(el('span', 'sname', s.name));
      b.title = plural(s.devices.length, 'device') + (i < 9 ? ' · key ' + (i + 1) : '');
      b.setAttribute('aria-label', 'Scene ' + (i + 1) + ': ' + s.name + (live ? ', last recalled' : ''));
      b.onclick = function () { fireScene(s); };
      box.appendChild(b);
    });
    var add = el('button', 'scene-btn add');
    add.appendChild(icon('plus'));
    add.appendChild(document.createTextNode('Save scene'));
    add.onclick = saveScene;
    box.appendChild(add);
  }
  function saveScene() {
    var ids = requireTargets();
    if (!ids.length) return;
    var name = prompt('Name this scene (saves what the ' + plural(ids.length, 'selected device') + ' are doing now):', '');
    if (name === null) return;
    post('/api/scenes/save', { name: name, targets: ids }, 'Scene saved', loadScenes);
  }
  function editScenes() {
    var box = $('modalBox');
    clear(box);
    box.appendChild(el('h3', null, 'Scenes'));
    var list = el('div', 'members');
    each(S.scenes, function (s) {
      var row = el('div', 'scene-row'), main = el('div', 'main'), names = [];
      row.setAttribute('data-id', s.id);
      var grip = el('span', 'handle');
      grip.appendChild(icon('grip'));
      row.appendChild(grip);
      each(s.devices, function (id) { names.push(devName(id)); });
      main.appendChild(el('div', 'title', s.name));
      main.appendChild(el('div', 'meta', plural(s.devices.length, 'device') + ': ' + names.join(', ')));
      var del = el('button', 'danger', 'Delete');
      del.onclick = function () {
        if (!confirm('Delete scene "' + s.name + '"?')) return;
        post('/api/scenes/delete', { id: s.id }, null, function () { loadScenes(); closeModal(); });
      };
      row.appendChild(main);
      row.appendChild(del);
      list.appendChild(row);
    });
    box.appendChild(list);
    if (S.scenes.length > 1) box.insertBefore(el('div', 'hint', 'Drag a handle to change the order. The first nine scenes answer to keys 1 to 9.'), list);
    sortable(list, 'scene-row', null, function (order) {
      savePref('sceneOrder', order);
      S.scenes = byPref(S.scenes, 'sceneOrder');
      renderSceneStrip();
      if (WALL.on) { WALL.sig = ''; renderWall(); }
    });
    var done = el('button', 'primary', 'Done');
    done.onclick = closeModal;
    box.appendChild(done);
    $('modal').className = 'modal';
  }
  function initScenesTab() {
    on('scenesEdit', 'click', editScenes);
    loadScenes();
  }

  // ======================================================================== sync tab
  function fillDevSelects() {
    each(document.querySelectorAll('.devSelect'), function (sel) {
      var cur = sel.value, sig = '', list = sel.getAttribute('data-wled') ? wledDevices() : S.devices;
      each(list, function (d) { if (d.online) sig += d.id + d.name; });
      if (sel.getAttribute('data-sig') === sig) return;
      sel.setAttribute('data-sig', sig);
      clear(sel);
      each(list, function (d) {
        if (!d.online) return;
        var o = el('option', null, d.name);
        o.value = d.id;
        sel.appendChild(o);
      });
      if (cur) sel.value = cur;
      if (!sel.value) { var ref = refDevice(); if (ref) sel.value = ref.id; }
    });
  }

  function initSyncTab() {
    function copy(mode) {
      var src = $('copySource').value, ids = requireTargets();
      if (!ids.length || !src) return;
      post('/api/copy', { source: src, targets: ids, mode: mode }, 'Copied from ' + devName(src));
    }
    on('copyLook', 'click', function () { copy('look'); });
    on('copyFull', 'click', function () { copy('full'); });

    on('copyPresets', 'click', function () {
      var src = $('presetSource').value, ids = requireTargets(), n = 0;
      each(ids, function (id) { if (id !== src) n++; });
      if (!src || !n) return toast('Select target devices other than the source', true);
      if (!confirm('Replace ALL presets and playlists on ' + plural(n, 'device') + ' with the ones from ' + devName(src) + '?')) return;
      post('/api/copy-presets', { source: src, targets: ids, reboot: $('presetReboot').checked }, 'Presets copied');
    });

    function udp(send, recv) {
      var mask = 1 << (+$('syncGroup').value - 1), u = { send: send, recv: recv };
      if (send || recv) { u.sgrp = mask; u.rgrp = mask; }
      var ids = requireTargets();
      if (ids.length) post('/api/state', { targets: ids, state: { udpn: u } }, 'Sync updated');
    }
    on('syncBoth', 'click', function () { udp(true, true); });
    on('syncRecv', 'click', function () { udp(false, true); });
    on('syncOff', 'click', function () { udp(false, false); });

    on('rawSend', 'click', function () {
      var ids = requireTargets(), obj, kind = document.querySelector('input[name=rawTarget]:checked').value;
      if (!ids.length) return;
      try { obj = JSON.parse($('rawJson').value); } catch (e) { return toast('Invalid JSON: ' + e.message, true); }
      if (!obj || typeof obj !== 'object' || obj instanceof Array) return toast('JSON must be an object {...}', true);
      if (!confirm('Send this to /json/' + kind + ' on ' + plural(ids.length, 'device') + '?')) return;
      if (kind === 'cfg') post('/api/cfg', withPins({ targets: ids, cfg: obj }), 'Settings sent');
      else post('/api/state', { targets: ids, state: obj }, 'Command sent');
    });

    on('rebootSel', 'click', function () {
      var ids = requireTargets();
      if (ids.length && confirm('Reboot ' + plural(ids.length, 'device') + '?')) post('/api/reboot', { targets: ids }, 'Rebooting');
    });
  }

  // ======================================================================== update tab
  // Exact release build the device reports (WLED 0.15+), e.g. "ESP32", "ESP8266", "ESP02", "ESP32-C3".
  // Older firmware only reports the chip, which can't tell 1/2/4 MB ESP8266 boards apart, so nothing is auto-matched.
  function buildOf(d) { return (d.info && d.info.release) || ''; }
  function buildLabel(d) {
    var i = d.info || {};
    if (i.release) return i.release;
    return (i.arch ? String(i.arch).toUpperCase() : 'unknown chip') + ' (exact build unknown, pick firmware manually)';
  }
  function fileMatches(name, build) {
    if (!build) return false;
    var gz = /\.gz$/i.test(name), n = name.toLowerCase().replace(/\.gz$/, ''), b = build.toLowerCase();
    if (gz && !/^esp(8266|0)/.test(b)) return false;   // compressed images are ESP8266-only
    return n.slice(-(b.length + 5)) === '_' + b + '.bin';
  }
  function suggestFile(d) {
    var b = buildOf(d);
    for (var i = 0; i < S.fwFiles.length; i++) if (fileMatches(S.fwFiles[i].name, b)) return S.fwFiles[i].name;
    return '';
  }

  function loadFirmware() {
    api('GET', '/api/firmware', null, function (r) {
      if (r.error) return toast(r.error, true);
      S.fwFiles = r.files || [];
      renderFwFiles();
      renderFwDevices();
      renderReleases();
    });
  }

  // Which devices have "Lock wireless OTA" on (read from each device's settings).
  function loadOtaLocks() {
    var ids = onlineIds();
    if (!ids.length) return;
    api('GET', '/api/netinfo?ids=' + encodeURIComponent(ids.join(',')), null, function (r) {
      if (r.error) return;
      S.otaLock = {};
      for (var id in r.devices || {}) S.otaLock[id] = !!r.devices[id].otaLock;
      renderFwDevices();
    });
  }

  function hasFile(name) {
    for (var i = 0; i < S.fwFiles.length; i++) if (S.fwFiles[i].name === name) return true;
    return false;
  }

  function setReleasesOpen(open) {
    S.relOpen = open;
    $('fwReleases').className = open ? '' : 'hidden';
    $('fwGithub').textContent = open ? 'Hide GitHub releases' : (S.releases ? 'Show GitHub releases' : 'Get from GitHub…');
  }

  function renderFwFiles() {
    var box = $('fwFiles');
    clear(box);
    if (!S.fwFiles.length) return emptyState(box, 'Add firmware', 'Upload a .bin file, or get the latest WLED release from GitHub.');
    each(S.fwFiles, function (f) {
      var row = el('div', 'trow'), main = el('div', 'main');
      main.appendChild(el('div', 'title', f.name));
      main.appendChild(el('div', 'meta', (f.size / 1024).toFixed(0) + ' KB'));
      var del = el('button', 'danger', 'Delete');
      del.onclick = function () {
        if (confirm('Delete ' + f.name + '?')) post('/api/firmware/delete', { name: f.name }, null, loadFirmware);
      };
      row.appendChild(main);
      row.appendChild(del);
      box.appendChild(row);
    });
  }

  function renderFwDevices() {
    var box = $('fwDevices');
    S.fwDevCount = S.devices.length;
    clear(box);
    if (!S.devices.length) return emptyState(box, 'No devices yet', 'Find your lights on the Devices tab first.');
    each(wledDevices(), function (d) {
      var row = el('div', 'trow'), cb = el('input'), main = el('div', 'main'), sel = el('select');
      cb.type = 'checkbox';
      cb.checked = !!S.fwChecked[d.id];
      cb.disabled = !d.online;
      cb.onchange = function () { S.fwChecked[d.id] = cb.checked; };
      var title = el('div', 'title', d.name);
      if (!d.online) title.appendChild(el('span', 'badge bad', 'offline'));
      if (S.otaLock && S.otaLock[d.id]) title.appendChild(el('span', 'badge warn', 'OTA locked'));
      main.appendChild(title);
      main.appendChild(el('div', 'meta', 'v' + ((d.info && d.info.ver) || '?') + ' · ' + buildLabel(d) + ' · ' + d.host));
      var none = el('option', null, '— choose firmware —');
      none.value = '';
      sel.appendChild(none);
      var b = buildOf(d);
      each(S.fwFiles, function (f) {
        var o = el('option', null, f.name + (fileMatches(f.name, b) ? '  ✓' : ''));
        o.value = f.name;
        sel.appendChild(o);
      });
      if (S.fwChoice[d.id] === undefined) S.fwChoice[d.id] = suggestFile(d);
      sel.value = S.fwChoice[d.id];
      sel.onchange = function () { S.fwChoice[d.id] = sel.value; };
      row.appendChild(cb);
      row.appendChild(main);
      row.appendChild(sel);
      if (S.otaLock && S.otaLock[d.id]) {
        // Locked devices can each have their own passphrase; blank falls back to the shared one below.
        var pw = el('input'), wrap = el('div', 'fw-pass');
        pw.type = 'password';
        pw.autocomplete = 'new-password';
        pw.placeholder = 'OTA password for ' + d.name + ' (blank = use the shared one)';
        pw.value = S.fwPass[d.id] || '';
        pw.oninput = function () { S.fwPass[d.id] = pw.value; };
        wrap.appendChild(pw);
        row.appendChild(wrap);
      }
      box.appendChild(row);
    });
  }

  function renderReleases() {
    var box = $('fwReleases');
    clear(box);
    if (!S.releases) return;
    var top = el('div', 'row between');
    top.appendChild(el('div', 'hint', 'Tap a build to download it to the hub. Builds already on the hub are marked ✓.'));
    var hide = el('button', null, 'Hide list');
    hide.onclick = function () { setReleasesOpen(false); };
    top.appendChild(hide);
    box.appendChild(top);
    var builds = {};
    each(wledDevices(), function (d) { var b = buildOf(d); if (b) builds[b] = true; });
    each(S.releases.slice(0, 4), function (rel) {
      var panel = el('div', 'panel');
      var h = el('div', 'title', (rel.name || rel.tag) + (rel.prerelease ? ' (beta)' : ''));
      panel.appendChild(h);
      var mine = [], rest = [];
      each(rel.assets, function (a) {
        var match = false;
        for (var b in builds) if (fileMatches(a.name, b)) match = true;
        (match ? mine : rest).push(a);
      });
      function assetBtn(a, primary) {
        var have = hasFile(a.name);
        var btn = el('button', have ? null : (primary ? 'primary' : null), (have ? '✓ ' : '') + a.name);
        if (have) btn.title = 'Already on the hub; tap to download again';
        btn.onclick = function () {
          if (STANDALONE) {
            // GitHub doesn't let web pages fetch release files, so the browser downloads it and you upload it here.
            window.open(a.url, '_blank');
            return toast('Downloading ' + a.name + ' in your browser. When it has finished, tap Upload .bin and pick it.');
          }
          btn.disabled = true;
          btn.textContent = 'Downloading…';
          api('POST', '/api/firmware/fetch', { url: a.url }, function (r) {
            btn.disabled = false;
            btn.textContent = a.name;
            if (r.error) return toast(r.error, true);
            toast('Downloaded ' + r.name + '. Tap "Hide list" when you have what you need.');
            S.fwChoice = {};
            loadFirmware();
          });
        };
        return btn;
      }
      if (mine.length) {
        panel.appendChild(el('div', 'hint', 'Matches your devices:'));
        each(mine, function (a) { panel.appendChild(assetBtn(a, true)); });
      }
      if (rest.length) {
        var more = el('button', null, 'Show all ' + rest.length + ' other builds');
        var wrap = el('div', 'hidden');
        each(rest, function (a) { wrap.appendChild(assetBtn(a, false)); });
        more.onclick = function () { wrap.className = ''; more.style.display = 'none'; };
        panel.appendChild(el('div'));
        panel.appendChild(more);
        panel.appendChild(wrap);
      }
      box.appendChild(panel);
    });
    var done = el('button', 'primary', 'Done, hide releases');
    done.onclick = function () { setReleasesOpen(false); };
    box.appendChild(done);
  }

  function pollJob() {
    if (!S.jobId) return;
    api('GET', '/api/jobs?id=' + S.jobId, null, function (job) {
      var box = $('fwJob');
      clear(box);
      if (job.error) { S.jobId = null; return toast(job.error, true); }
      var cls = { queued: '', unlocking: 'run', uploading: 'run', rebooting: 'run', done: 'ok', error: 'bad' };
      each(job.items, function (it) {
        var row = el('div', 'trow'), main = el('div', 'main');
        var t = el('div', 'title', devName(it.id));
        t.appendChild(el('span', 'badge ' + (cls[it.status] || ''), it.status));
        main.appendChild(t);
        main.appendChild(el('div', 'meta', it.file + (it.msg ? ' — ' + it.msg : '')));
        row.appendChild(main);
        box.appendChild(row);
      });
      if (job.done) {
        S.jobId = null;
        $('fwFlash').disabled = false;
        var bad = 0;
        each(job.items, function (it) { if (it.status !== 'done') bad++; if (/settings PIN/.test(it.msg)) markPinNeeded(it.id); });
        toast(bad ? 'Update finished with ' + plural(bad, 'error') : 'All devices updated', !!bad);
        refreshSoon();
      } else setTimeout(pollJob, 2000);
    });
  }

  function initUpdateTab() {
    on('fwUpload', 'change', function () {
      var f = this.files && this.files[0], input = this;
      if (!f) return;
      toast('Uploading ' + f.name + '…');
      api('POST', '/api/firmware/upload?name=' + encodeURIComponent(f.name), null, function (r) {
        input.value = '';
        if (r.error) return toast(r.error, true);
        toast('Uploaded ' + r.name);
        S.fwChoice = {};
        loadFirmware();
      }, f, function (e) {
        if (e.lengthComputable) toast('Uploading ' + f.name + ' — ' + Math.round(e.loaded / e.total * 100) + '%');
      });
    });

    on('fwGithub', 'click', function () {
      var btn = $('fwGithub');
      if (S.releases) return setReleasesOpen(!S.relOpen);
      btn.disabled = true;
      btn.textContent = 'Loading…';
      api('GET', '/api/firmware/releases', null, function (r) {
        btn.disabled = false;
        if (r.error) { setReleasesOpen(false); return toast(r.error, true); }
        S.releases = r.releases;
        renderReleases();
        setReleasesOpen(true);
      });
    });

    // The settings PIN is asked for on both the Settings and Update tabs; keep the two boxes in step.
    each(document.querySelectorAll('.pinSync'), function (inp) {
      inp.addEventListener('input', function () {
        each(document.querySelectorAll('.pinSync'), function (o) { if (o !== inp) o.value = inp.value; });
      }, false);
    });

    on('fwFlash', 'click', function () {
      var plan = [], missing = [], lines = [];
      each(wledDevices(), function (d) {
        if (!S.fwChecked[d.id] || !d.online) return;
        var f = S.fwChoice[d.id];
        if (!f) missing.push(d.name);
        else {
          plan.push(S.pins[d.id] ? { id: d.id, file: f, pin: S.pins[d.id] } : { id: d.id, file: f });
          lines.push(d.name + ' (' + buildLabel(d) + ', v' + d.info.ver + ')  →  ' + f);
        }
      });
      if (missing.length) return toast('Choose firmware for: ' + missing.join(', '), true);
      if (!plan.length) return toast('Tick the devices you want to update', true);
      var warn = '', locked = [], noPass = [], shared = $('fwOtaPass').value;
      each(plan, function (p) {
        if (!fileMatches(p.file, buildOf(S.byId[p.id]))) warn = '\n\nWARNING: some files do not match the device build!';
        if (!(S.otaLock && S.otaLock[p.id])) return;
        var own = S.fwPass[p.id];
        if (own) p.otaPass = own;
        else if (!shared) noPass.push(devName(p.id));
        locked.push(devName(p.id) + (own ? ' (its own password)' : ' (shared password)'));
      });
      if (noPass.length) return toast('OTA is locked on ' + noPass.join(', ') + ': enter its OTA password, or a shared one', true);
      if (locked.length) warn += '\n\nOTA will be unlocked and locked again on: ' + locked.join(', ');
      if (!confirm('Flash ' + plural(plan.length, 'device') + '?\n\n' + lines.join('\n') + warn)) return;
      $('fwFlash').disabled = true;
      api('POST', '/api/firmware/flash', { plan: plan, otaPass: shared, pin: sharedPin() }, function (r) {
        if (r.error) { $('fwFlash').disabled = false; return toast(r.error, true); }
        // Passwords were handed to the hub for this job only; don't keep them in the page.
        S.fwPass = {};
        $('fwOtaPass').value = '';
        renderFwDevices();
        S.jobId = r.id;
        pollJob();
      });
    });
  }

  // ======================================================================== settings tab
  // Generic editor for a device's cfg.json: every field is rendered, only changed fields are sent.
  var CFG_SECTIONS = [
    ['id', 'Identity'], ['nw', 'Wi-Fi network'], ['ap', 'Fallback hotspot (WLED-AP)'], ['wifi', 'Wi-Fi options'],
    ['eth', 'Ethernet'], ['light', 'Brightness, transitions & nightlight'], ['def', 'Power-on defaults'],
    ['hw', 'LED outputs & hardware'], ['if', 'Sync, time, MQTT, Alexa, Hue & realtime'], ['remote', 'IR remote'],
    ['ol', 'Clock overlay'], ['timers', 'Timers & schedules'], ['ota', 'Security & updates'], ['dmx', 'DMX'], ['um', 'Usermods']
  ];
  var CFG_SKIP = { rev: 1, vid: 1 };
  var CFG_WARN = {
    nw: 'Wrong Wi-Fi details take the device off the network (it then opens its WLED-AP hotspot). For several devices use "Network (mass update)".',
    hw: 'Wrong pins, LED types or counts can stop the LEDs or crash the device. Changes here usually need a reboot.',
    ota: 'Locking OTA stops this hub from updating firmware.'
  };
  // Keys are paths with array indexes replaced by '#'.
  var CFG_LABELS = {
    'id.mdns': 'mDNS name (name.local)', 'id.name': 'Device name', 'id.inv': 'Alexa name', 'id.sui': 'Simplified UI',
    'nw.ins': 'Wi-Fi network', 'nw.ins.#.ssid': 'Wi-Fi name (SSID)', 'nw.ins.#.pskl': 'Wi-Fi password',
    'nw.ins.#.ip': 'Static IP (0.0.0.0 = DHCP)', 'nw.ins.#.gw': 'Gateway', 'nw.ins.#.sn': 'Subnet mask',
    'nw.ins.#.bssid': 'Lock to access point (BSSID)', 'nw.espnow': 'ESP-NOW remotes', 'nw.dns': 'DNS server',
    'ap.ssid': 'Hotspot name', 'ap.pskl': 'Hotspot password', 'ap.chan': 'Hotspot channel', 'ap.hide': 'Hide hotspot',
    'ap.behav': 'Open hotspot', 'ap.ip': 'Hotspot IP',
    'wifi.sleep': 'Wi-Fi power saving', 'wifi.phy': 'Force 802.11g', 'wifi.txpwr': 'Transmit power',
    'eth.type': 'Ethernet board type',
    'light.scale-bri': 'Brightness factor (%)', 'light.pal-mode': 'Palette blending', 'light.aseg': 'Auto segments',
    'light.gc.bri': 'Gamma-correct brightness', 'light.gc.col': 'Gamma-correct colors', 'light.gc.val': 'Gamma value',
    'light.tr.dur': 'Transition time (x100 ms)', 'light.tr.pal': 'Palette transitions', 'light.tr.rpc': 'Random palette change (s)',
    'light.nl.mode': 'Nightlight mode', 'light.nl.dur': 'Nightlight duration (min)', 'light.nl.tbri': 'Nightlight target brightness',
    'light.nl.macro': 'Preset when nightlight ends',
    'def.ps': 'Preset at boot (0 = none)', 'def.on': 'Turn on at boot', 'def.bri': 'Brightness at boot',
    'hw.led.total': 'Total LEDs', 'hw.led.maxpwr': 'Power supply limit (mA, 0 = off)', 'hw.led.ledma': 'Current per LED (mA)',
    'hw.led.cct': 'CCT white balance', 'hw.led.cr': 'Calculate CCT from RGB', 'hw.led.cb': 'CCT blending',
    'hw.led.fps': 'Target FPS', 'hw.led.rgbwm': 'Auto white mode', 'hw.led.ins': 'LED output',
    'hw.led.ins.#.start': 'Start LED', 'hw.led.ins.#.len': 'LED count', 'hw.led.ins.#.pin': 'GPIO pin(s)',
    'hw.led.ins.#.order': 'Color order', 'hw.led.ins.#.rev': 'Reversed', 'hw.led.ins.#.skip': 'Skip first LEDs',
    'hw.led.ins.#.type': 'LED type (code)', 'hw.led.ins.#.ref': 'Refresh when off', 'hw.led.ins.#.rgbwm': 'White mode',
    'hw.led.ins.#.freq': 'PWM frequency', 'hw.led.ins.#.maxpwr': 'Power limit (mA)', 'hw.led.ins.#.ledma': 'Current per LED (mA)',
    'hw.btn.ins': 'Button', 'hw.btn.ins.#.pin': 'GPIO pin(s)', 'hw.btn.ins.#.type': 'Button type (code)',
    'hw.btn.ins.#.macros': 'Presets: press, long, double', 'hw.btn.pull': 'Internal pull-up', 'hw.btn.tt': 'Touch threshold',
    'hw.ir.pin': 'IR receiver pin (-1 = none)', 'hw.ir.type': 'IR remote type', 'hw.relay.pin': 'Relay pin (-1 = none)',
    'hw.relay.rev': 'Invert relay', 'hw.baud': 'Serial baud (x100)',
    'if.sync.port0': 'UDP sync port', 'if.sync.port1': 'UDP sync port 2', 'if.sync.recv.bri': 'Receive brightness',
    'if.sync.recv.col': 'Receive colors', 'if.sync.recv.fx': 'Receive effects', 'if.sync.recv.grp': 'Receive groups (bitmask)',
    'if.sync.recv.seg': 'Receive segment options', 'if.sync.recv.sb': 'Receive segment bounds',
    'if.sync.send.en': 'Send sync at start-up', 'if.sync.send.dir': 'Send on direct change', 'if.sync.send.btn': 'Send on button press',
    'if.sync.send.va': 'Send on Alexa', 'if.sync.send.hue': 'Send on Hue', 'if.sync.send.grp': 'Send groups (bitmask)',
    'if.sync.send.ret': 'Repeat sends', 'if.nodes.list': 'Show in WLED node list', 'if.nodes.bcast': 'Broadcast presence',
    'if.live.en': 'Receive realtime (E1.31 / Art-Net / DDP)', 'if.live.mso': 'Realtime: main segment only',
    'if.live.port': 'Realtime port', 'if.live.mc': 'Multicast', 'if.live.timeout': 'Realtime timeout (x100 ms)',
    'if.live.maxbri': 'Force max brightness', 'if.live.no-gc': 'Skip gamma correction', 'if.live.offset': 'LED offset',
    'if.va.alexa': 'Alexa integration', 'if.va.p': 'Alexa presets',
    'if.mqtt.en': 'MQTT', 'if.mqtt.broker': 'MQTT broker', 'if.mqtt.port': 'MQTT port', 'if.mqtt.user': 'MQTT username',
    'if.mqtt.pskl': 'MQTT password', 'if.mqtt.cid': 'MQTT client ID', 'if.mqtt.rtn': 'Retain MQTT messages',
    'if.mqtt.topics.device': 'Device topic', 'if.mqtt.topics.group': 'Group topic',
    'if.hue.en': 'Poll Philips Hue', 'if.hue.id': 'Hue light ID', 'if.hue.iv': 'Hue poll interval (x100 ms)', 'if.hue.ip': 'Hue bridge IP',
    'if.ntp.en': 'Get time from internet (NTP)', 'if.ntp.host': 'NTP server', 'if.ntp.tz': 'Time zone (index)',
    'if.ntp.offset': 'Extra UTC offset (s)', 'if.ntp.ampm': '12-hour clock', 'if.ntp.ln': 'Longitude', 'if.ntp.lt': 'Latitude',
    'ota.lock': 'Lock OTA updates', 'ota.lock-wifi': 'Lock Wi-Fi settings', 'ota.pskl': 'OTA password', 'ota.aota': 'Arduino OTA',
    'ota.same-subnet': 'Only allow OTA from same subnet',
    'timers.ins': 'Timer', 'timers.ins.#.en': 'Enabled', 'timers.ins.#.hour': 'Hour (255 = sunrise / sunset)',
    'timers.ins.#.min': 'Minute', 'timers.ins.#.macro': 'Preset', 'timers.ins.#.dow': 'Days (bitmask, 127 = every day)'
  };
  var CFG_ENUMS = {
    'ap.behav': [[0, 'If no Wi-Fi after boot'], [1, 'Whenever disconnected'], [2, 'Always'], [3, 'Never (button only)']],
    'hw.led.ins.#.order': [[0, 'GRB'], [1, 'RGB'], [2, 'BRG'], [3, 'RBG'], [4, 'BGR'], [5, 'GBR']],
    'light.nl.mode': [[0, 'Instant'], [1, 'Fade'], [2, 'Color fade'], [3, 'Sunrise']]
  };
  // Never copied to other devices when "also apply" is ticked: identity, network and wiring (pins) differ per device,
  // and WLED replaces the whole LED/button list when one is sent.
  var CFG_DEVICE_SPECIFIC = [['id', 'name'], ['id', 'mdns'], ['nw'], ['eth'], ['ap', 'ip'],
    ['hw', 'led', 'ins'], ['hw', 'btn', 'ins'], ['hw', 'ir', 'pin'], ['hw', 'relay', 'pin']];

  var CFG = { dev: null, orig: null, edit: null, open: { id: true }, loading: false };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isObj(v) { return v !== null && typeof v === 'object' && !(v instanceof Array); }
  function patternOf(path) { return path.map(function (p) { return typeof p === 'number' ? '#' : p; }).join('.'); }
  function humanize(k) { return String(k).replace(/[-_]/g, ' ').replace(/^./, function (c) { return c.toUpperCase(); }); }
  function labelOf(path) { return CFG_LABELS[patternOf(path)] || humanize(path[path.length - 1]); }
  function getPath(o, path) { for (var i = 0; i < path.length && o !== undefined && o !== null; i++) o = o[path[i]]; return o; }
  function setPath(o, path, v) { for (var i = 0; i < path.length - 1; i++) o = o[path[i]]; o[path[path.length - 1]] = v; }
  function delPath(o, path) { o = getPath(o, path.slice(0, -1)); if (o) delete o[path[path.length - 1]]; }
  function isIpArr(key, v) {
    if (!(v instanceof Array) || v.length !== 4 || !/^(ip|gw|sn|dns)$/.test(key)) return false;
    for (var i = 0; i < 4; i++) if (typeof v[i] !== 'number') return false;
    return true;
  }
  function stripPsk(o) {
    if (o instanceof Array) each(o, stripPsk);
    else if (isObj(o)) { delete o.psk; for (var k in o) stripPsk(o[k]); }
    return o;
  }

  // Minimal patch from a -> b. Arrays are sent whole: WLED rebuilds lists (LED outputs, buttons, timers, Wi-Fi) from them.
  function diff(a, b) {
    if (b instanceof Array) return JSON.stringify(a) === JSON.stringify(b) ? undefined : b;
    if (isObj(b)) {
      var out = {}, any = false;
      for (var k in b) {
        var d = diff(isObj(a) ? a[k] : undefined, b[k]);
        if (d !== undefined) { out[k] = d; any = true; }
      }
      return any ? out : undefined;
    }
    return a === b ? undefined : b;
  }
  function countChanges(a, b) {
    if (b instanceof Array) return JSON.stringify(a) === JSON.stringify(b) ? 0 : 1;
    if (isObj(b)) {
      var n = 0;
      for (var k in b) n += countChanges(isObj(a) ? a[k] : undefined, b[k]);
      return n;
    }
    return a === b ? 0 : 1;
  }

  function cfgDirty() { return !!(CFG.edit && diff(CFG.orig, CFG.edit)); }

  function loadCfg(id) {
    if (!id) return;
    if (CFG.dev && CFG.dev !== id && cfgDirty() && !confirm('Discard unsaved changes to ' + devName(CFG.dev) + '?')) {
      $('cfgDevice').value = CFG.dev;
      return;
    }
    CFG.dev = id;
    CFG.loading = true;
    $('cfgDevice').value = id;
    var d = S.byId[id];
    $('cfgNative').href = d ? 'http://' + d.host + '/settings' : '#';
    $('cfgDevInfo').textContent = d ? deviceSummary(d) : '';
    clear($('cfgEditor'));
    $('cfgEditor').appendChild(el('div', 'hint', 'Loading settings from ' + devName(id) + '…'));
    api('GET', '/api/cfg/get?id=' + encodeURIComponent(id), null, function (r) {
      CFG.loading = false;
      if (CFG.dev !== id) return;
      if (r.error) {
        CFG.orig = CFG.edit = null;
        clear($('cfgEditor'));
        $('cfgEditor').appendChild(el('div', 'hint', 'Could not load settings: ' + r.error));
        return cfgChanged();
      }
      CFG.orig = r.cfg;
      CFG.edit = clone(r.cfg);
      renderCfg();
      cfgChanged();
    });
  }

  function cfgChanged() {
    var patch = CFG.edit ? diff(CFG.orig, CFG.edit) : undefined, n = patch ? countChanges(CFG.orig, CFG.edit) : 0;
    $('cfgChanges').textContent = n ? plural(n, 'unsaved change') : 'No changes';
    var names = [];
    each(document.querySelectorAll('#cfgEditor .frow.changed .flabel'), function (l) { if (l.firstChild) names.push(l.firstChild.textContent); });
    $('cfgChangeList').textContent = names.length ? names.slice(0, 3).join(', ') + (names.length > 3 ? ' and ' + (names.length - 3) + ' more' : '') : '';
    $('cfgJson').textContent = patch ? JSON.stringify(patch, null, 2) : '';
    $('cfgSave').disabled = $('cfgSaveReboot').disabled = $('cfgDiscard').disabled = !patch;
    var others = 0;
    each(targets(), function (id) { if (id !== CFG.dev) others++; });
    $('cfgAlsoCount').textContent = others;
    each(document.querySelectorAll('#cfgEditor .section-head'), function (h) {
      var key = h.getAttribute('data-key'), c = CFG.edit ? countChanges(CFG.orig[key], CFG.edit[key]) : 0;
      h.querySelector('.count').textContent = c ? '● ' + c : '';
    });
  }

  function cfgField(box, path, v) {
    var key = path[path.length - 1], pat = patternOf(path), row = el('div', 'frow'), input;
    var lab = el('label', 'flabel', labelOf(path));
    if (CFG_LABELS[pat]) lab.appendChild(el('small', null, key));
    row.appendChild(lab);
    function mark() { row.className = 'frow' + (JSON.stringify(getPath(CFG.orig, path)) !== JSON.stringify(getPath(CFG.edit, path)) ? ' changed' : ''); }
    function set(val) { setPath(CFG.edit, path, val); mark(); cfgChanged(); }

    if (key === 'pskl') {
      // WLED never reveals passwords, only their length; typing a value sends it as the sibling "psk".
      var pskPath = path.slice(0, -1).concat(['psk']);
      input = el('input');
      input.type = 'password';
      input.autocomplete = 'new-password';
      input.placeholder = v ? 'unchanged (' + v + ' characters)' : 'not set';
      input.oninput = function () {
        if (input.value) setPath(CFG.edit, pskPath, input.value); else delPath(CFG.edit, pskPath);
        row.className = 'frow' + (input.value ? ' changed' : '');
        cfgChanged();
      };
    } else if (CFG_ENUMS[pat]) {
      input = el('select');
      var found = false;
      each(CFG_ENUMS[pat], function (o) {
        var opt = el('option', null, o[1]);
        opt.value = o[0];
        if (o[0] === v) found = true;
        input.appendChild(opt);
      });
      if (!found) { var cust = el('option', null, String(v)); cust.value = v; input.appendChild(cust); }
      input.value = v;
      input.onchange = function () { set(+input.value); };
    } else if (typeof v === 'boolean') {
      input = el('input');
      input.type = 'checkbox';
      input.checked = v;
      input.onchange = function () { set(input.checked); };
    } else if (typeof v === 'number') {
      input = el('input');
      input.type = 'number';
      input.step = 'any';
      input.value = v;
      input.oninput = function () {
        var n = parseFloat(input.value);
        input.className = isNaN(n) ? 'invalid' : '';
        if (!isNaN(n)) set(n);
      };
    } else if (isIpArr(key, v)) {
      input = el('input');
      input.type = 'text';
      input.value = v.join('.');
      input.oninput = function () {
        var p = input.value.trim().split('.'), ok = p.length === 4, arr = [];
        each(p, function (x) { var n = +x; if (x === '' || isNaN(n) || n < 0 || n > 255 || n % 1) ok = false; arr.push(n); });
        input.className = ok ? '' : 'invalid';
        if (ok) set(arr);
      };
    } else if (v instanceof Array) {
      var numeric = true;
      each(v, function (x) { if (typeof x !== 'number') numeric = false; });
      input = el('input');
      input.type = 'text';
      input.value = v.join(', ');
      input.placeholder = 'comma separated';
      input.oninput = function () {
        var parts = input.value.split(/\s*,\s*/), arr = [], ok = true;
        each(parts, function (x) {
          if (x === '') return;
          if (numeric) { var n = +x; if (isNaN(n)) ok = false; arr.push(n); } else arr.push(x);
        });
        input.className = ok ? '' : 'invalid';
        if (ok) set(arr);
      };
    } else {
      input = el('input');
      input.type = 'text';
      input.value = v === null || v === undefined ? '' : v;
      input.oninput = function () { set(input.value); };
    }
    row.appendChild(input);
    box.appendChild(row);
  }

  function cfgObject(box, obj, path) {
    var groups = [];
    for (var k in obj) {
      if (k === 'psk') continue;
      var v = obj[k], p = path.concat([k]);
      if (isObj(v)) groups.push([p, v, null]);
      else if (v instanceof Array && v.length && isObj(v[0])) {
        for (var i = 0; i < v.length; i++) groups.push([p.concat([i]), v[i], labelOf(p) + ' ' + (i + 1)]);
      } else if (!(v instanceof Array && !v.length)) cfgField(box, p, v);
    }
    each(groups, function (g) {
      var wrap = el('div', 'fgroup');
      wrap.appendChild(el('div', 'fgroup-title', g[2] || labelOf(g[0])));
      cfgObject(wrap, g[1], g[0]);
      box.appendChild(wrap);
    });
  }

  function renderCfg() {
    var box = $('cfgEditor'), done = {};
    clear(box);
    if (!CFG.edit) return;
    var sections = [];
    function section(key, title) {
      done[key] = true;
      var v = CFG.edit[key];
      if (!isObj(v) || !keys(v).length) return;
      var panel = el('div', 'panel'), head = el('button', 'section-head'), body = el('div', CFG.open[key] ? '' : 'hidden');
      panel.setAttribute('data-key', key);
      sections.push([key, title]);
      head.setAttribute('data-key', key);
      head.appendChild(document.createTextNode(title));
      head.appendChild(el('span', 'count'));
      var arrow = el('span', 'arrow', CFG.open[key] ? '▲' : '▼');
      head.appendChild(arrow);
      head.onclick = function () {
        CFG.open[key] = !CFG.open[key];
        body.className = CFG.open[key] ? '' : 'hidden';
        arrow.textContent = CFG.open[key] ? '▲' : '▼';
      };
      if (CFG_WARN[key]) body.appendChild(el('div', 'warnbox', CFG_WARN[key]));
      cfgObject(body, v, [key]);
      panel.appendChild(head);
      panel.appendChild(body);
      box.appendChild(panel);
    }
    each(CFG_SECTIONS, function (s) { section(s[0], s[1]); });
    for (var k in CFG.edit) if (!done[k] && !CFG_SKIP[k]) section(k, humanize(k));
    renderCfgChips(sections);
    applyCfgSearch();
  }

  // Short names for the section shortcut chips above the editor.
  var CFG_CHIPS = { id: 'Identity', nw: 'Wi-Fi', ap: 'Hotspot', wifi: 'Wi-Fi options', eth: 'Ethernet', light: 'Brightness',
    def: 'Power-on', hw: 'LEDs & hardware', 'if': 'Sync, time & MQTT', remote: 'IR remote', ol: 'Clock', timers: 'Timers',
    ota: 'Security', dmx: 'DMX', um: 'Usermods' };
  function cfgPanel(key) {
    var found = null;
    each(document.querySelectorAll('#cfgEditor > .panel'), function (p) { if (p.getAttribute('data-key') === key) found = p; });
    return found;
  }
  function renderCfgChips(sections) {
    var box = $('cfgChips');
    clear(box);
    each(sections, function (s) {
      var b = el('button', 'chip', CFG_CHIPS[s[0]] || s[1]);
      b.onclick = function () {
        $('cfgSearch').value = '';
        applyCfgSearch();
        var p = cfgPanel(s[0]);
        if (!p) return;
        if (!CFG.open[s[0]]) p.children[0].click();   // open the section, then jump to it
        p.scrollIntoView();
      };
      box.appendChild(b);
    });
  }
  // Filters rows by label or key; matching sections open while a search is active.
  function applyCfgSearch() {
    var q = ($('cfgSearch').value || '').trim().toLowerCase(), hits = 0;
    each(document.querySelectorAll('#cfgEditor > .panel'), function (panel) {
      var key = panel.getAttribute('data-key'), head = panel.children[0], body = panel.children[1], any = false;
      each(panel.querySelectorAll('.frow'), function (row) {
        var show = !q || row.textContent.toLowerCase().indexOf(q) >= 0 || head.textContent.toLowerCase().indexOf(q) >= 0;
        row.style.display = show ? '' : 'none';
        if (show && q) { any = true; hits++; }
      });
      each(panel.querySelectorAll('.fgroup'), function (g) {
        var vis = !q;
        each(g.querySelectorAll('.frow'), function (r) { if (r.style.display !== 'none') vis = true; });
        g.style.display = vis ? '' : 'none';
      });
      panel.style.display = !q || any ? '' : 'none';
      var open = q ? any : CFG.open[key];
      body.className = open ? '' : 'hidden';
      var arrow = head.querySelector('.arrow');
      if (arrow) arrow.textContent = open ? '▲' : '▼';
    });
    $('cfgMatches').textContent = q ? (hits === 1 ? '1 match' : hits + ' matches') : '';
  }


  function stripDeviceSpecific(patch, skipped) {
    var p = clone(patch);
    each(CFG_DEVICE_SPECIFIC, function (path) {
      if (getPath(p, path) !== undefined) { skipped.push(labelOf(path)); delPath(p, path); }
    });
    for (var k in p) if (isObj(p[k]) && !keys(p[k]).length) delete p[k];
    return keys(p).length ? p : null;
  }

  function cfgSave(reboot) {
    var patch = diff(CFG.orig, CFG.edit);
    if (!patch) return;
    var id = CFG.dev, per = {}, others = [], skipped = [], n = countChanges(CFG.orig, CFG.edit);
    per[id] = patch;
    if ($('cfgAlso').checked) {
      var shared = stripDeviceSpecific(patch, skipped);
      if (shared) each(targets(), function (t) { if (t !== id) { per[t] = shared; others.push(t); } });
    }
    var msg = 'Save ' + plural(n, 'change') + ' to ' + devName(id);
    if (others.length) msg += ' and ' + plural(others.length, 'other device');
    msg += reboot ? ' and reboot?' : '?';
    if (others.length) msg += '\n\nAlso applying to: ' + others.map(devName).join(', ');
    if (skipped.length) msg += '\n\nNot copied to other devices (device-specific): ' + skipped.join(', ');
    if (!reboot && (patch.nw || patch.hw || patch.eth || patch.ap)) msg += '\n\nNetwork and hardware changes usually need a reboot to take effect.';
    if (!confirm(msg)) return;
    var backup = others.length > 0 || !!(patch.nw || patch.hw || patch.eth);
    api('POST', '/api/cfg', withPins({ perDevice: per, reboot: reboot, backup: backup }), function (r) {
      report(r, 'Settings saved' + (r.backup ? ' (backup ' + r.backup + ')' : ''));
      if (r.error || !r.results[id] || !r.results[id].ok) return;
      CFG.orig = stripPsk(clone(CFG.edit));
      CFG.edit = clone(CFG.orig);
      renderCfg();
      cfgChanged();
      setTimeout(function () { if (CFG.dev === id && !cfgDirty()) loadCfg(id); }, reboot ? 12000 : 1500);
      refreshSoon();
    });
  }

  // ---- network (mass)
  var NET = { info: {}, plan: {}, checked: {} };

  function loadNetInfo() {
    var ids = onlineIds();
    var box = $('netDevices');
    clear(box);
    box.appendChild(el('div', 'hint', ids.length ? 'Reading network settings…' : 'No online devices.'));
    if (!ids.length) return;
    NET.loading = true;
    api('GET', '/api/netinfo?ids=' + encodeURIComponent(ids.join(',')), null, function (r) {
      NET.loading = false;
      NET.loaded = true;
      if (r.error) return toast(r.error, true);
      NET.info = r.devices || {};
      renderNetDevices();
    });
  }

  function renderNetDevices() {
    var box = $('netDevices');
    clear(box);
    each(wledDevices(), function (d) {
      var info = NET.info[d.id], row = el('div', 'trow'), cb = el('input'), main = el('div', 'main');
      var plan = NET.plan[d.id] || (NET.plan[d.id] = { mode: 'keep' });
      cb.type = 'checkbox';
      cb.disabled = !d.online || !info;
      cb.checked = !cb.disabled && !!NET.checked[d.id];
      cb.onchange = function () { NET.checked[d.id] = cb.checked; };
      var t = el('div', 'title', d.name);
      if (!d.online) t.appendChild(el('span', 'badge bad', 'offline'));
      main.appendChild(t);
      var actual = (d.info && d.info.ip) || d.host;
      main.appendChild(el('div', 'meta', deviceSummary(d)));
      main.appendChild(el('div', 'meta', info
        ? 'Wi-Fi "' + info.ssid + '"' + (info.networks.length > 1 ? ' (+' + (info.networks.length - 1) + ' more)' : '') +
          ' · ' + actual + (info.static ? ' static' : ' DHCP') + ' · hotspot "' + info.ap + '"'
        : (d.online ? 'could not read settings' : actual)));
      var sel = el('select');
      each([['keep', 'IP: keep'], ['dhcp', 'IP: DHCP (automatic)'], ['static', 'IP: static']], function (o) {
        var opt = el('option', null, o[1]);
        opt.value = o[0];
        sel.appendChild(opt);
      });
      sel.value = plan.mode;
      sel.disabled = cb.disabled;
      row.appendChild(cb);
      row.appendChild(main);
      row.appendChild(sel);
      var ipBox = el('div', 'net-ip' + (plan.mode === 'static' ? '' : ' hidden'));
      function ipInput(field, ph) {
        var inp = el('input');
        inp.type = 'text';
        inp.placeholder = ph;
        inp.value = plan[field] || '';
        inp.oninput = function () { plan[field] = inp.value.trim(); };
        ipBox.appendChild(inp);
      }
      sel.onchange = function () {
        plan.mode = sel.value;
        if (plan.mode === 'static' && !plan.ip && info) {
          plan.ip = info.static ? info.ip : actual.split(':')[0];
          plan.gw = info.static ? info.gw : plan.ip.replace(/\.\d+$/, '.1');
          plan.sn = info.static && info.sn ? info.sn : '255.255.255.0';
        }
        renderNetDevices();
      };
      ipInput('ip', 'IP address');
      ipInput('gw', 'Gateway');
      ipInput('sn', 'Subnet mask');
      row.appendChild(ipBox);
      box.appendChild(row);
    });
  }

  function applyNetwork() {
    var ids = [], lines = [], ip = {}, changed = [];
    var ssid = $('netSsid').value.trim(), psk = $('netPsk').value;
    var mode = document.querySelector('input[name=netMode]:checked').value;
    var ap = { ssid: $('apSsid').value.trim(), psk: $('apPsk').value, behav: $('apBehav').value };
    each(wledDevices(), function (d) { if (NET.checked[d.id] && d.online && NET.info[d.id]) ids.push(d.id); });
    if (!ids.length) return toast('Tick the devices to update', true);
    if (psk && (psk.length < 8 || psk.length > 63)) return toast('Wi-Fi password must be 8-63 characters', true);
    if (mode === 'add' && !ssid) return toast('Enter the Wi-Fi name to add', true);
    if (ap.psk && ap.psk.length < 8) return toast('Hotspot password must be at least 8 characters', true);
    var bad = null;
    each(ids, function (id) {
      var p = NET.plan[id] || { mode: 'keep' }, parts = [];
      if (ssid || psk) parts.push(mode === 'add' ? 'add Wi-Fi "' + ssid + '"' : 'Wi-Fi ' + (ssid ? '"' + ssid + '"' : 'password'));
      if (p.mode === 'static') {
        if (!p.ip || !p.gw) bad = devName(id);
        parts.push('static ' + p.ip);
        ip[id] = { mode: 'static', ip: p.ip, gw: p.gw, sn: p.sn || '255.255.255.0' };
      } else if (p.mode === 'dhcp') { parts.push('DHCP'); ip[id] = { mode: 'dhcp' }; }
      if (ap.ssid || ap.psk || ap.behav !== '') parts.push('hotspot');
      if (parts.length) { lines.push(devName(id) + ': ' + parts.join(', ')); changed.push(id); }
    });
    if (bad) return toast('Enter IP and gateway for ' + bad, true);
    if (!lines.length) return toast('Nothing to change: fill in Wi-Fi, hotspot or IP settings', true);
    var reboot = $('netReboot').checked;
    if (!confirm('Apply network changes to ' + plural(lines.length, 'device') + '?\n\n' + lines.join('\n') +
      '\n\nIf the details are wrong, devices will drop off the network and open their WLED-AP hotspot.' +
      (reboot ? '' : '\n\nNo reboot: changes take effect at the next restart.'))) return;
    $('netApply').disabled = true;
    var body = withPins({ targets: changed, wifi: { ssid: ssid, psk: psk, mode: mode }, ap: ap, ip: ip, reboot: reboot });
    api('POST', '/api/network', body, function (r) {
      $('netApply').disabled = false;
      report(r, 'Network updated' + (r.backup ? ' (backup ' + r.backup + ')' : ''));
      if (r.error) return;
      $('netPsk').value = '';
      $('apPsk').value = '';
      NET.plan = {};
      refreshSoon();
      setTimeout(loadNetInfo, reboot ? 15000 : 1000);
    });
  }

  // ---- backups
  function fmtDate(ts) {
    if (!ts) return '';
    var d = new Date(ts * 1000);
    function two(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes());
  }

  function loadBackups() {
    api('GET', '/api/backups', null, function (r) {
      var box = $('bkList');
      clear(box);
      if (r.error) return toast(r.error, true);
      if (!r.backups.length) return emptyState(box, 'Back up your devices', 'A backup is made automatically before mass changes. You can also make one now with the button above.');
      var panel = el('div', 'panel');
      each(r.backups, function (b) {
        var row = el('div', 'trow'), main = el('div', 'main'), names = [];
        each(b.devices, function (d) { names.push(S.byId[d.id] ? S.byId[d.id].name : d.name); });
        var t = el('div', 'title', fmtDate(b.created));
        if (b.label) t.appendChild(el('span', 'badge', b.label));
        main.appendChild(t);
        main.appendChild(el('div', 'meta', plural(b.devices.length, 'device') + ': ' + names.join(', ')));
        var res = el('button', null, 'Restore…'), del = el('button', 'danger', 'Delete');
        res.onclick = function () { restoreDialog(b); };
        del.onclick = function () {
          if (confirm('Delete backup from ' + fmtDate(b.created) + '?')) post('/api/backups/delete', { name: b.name }, null, loadBackups);
        };
        row.appendChild(main);
        row.appendChild(res);
        row.appendChild(del);
        panel.appendChild(row);
      });
      box.appendChild(panel);
    });
  }

  function restoreDialog(b) {
    var box = $('modalBox'), checks = [];
    clear(box);
    box.appendChild(el('h3', null, 'Restore backup from ' + fmtDate(b.created)));
    box.appendChild(el('div', 'hint', 'Settings are written back to each device and it reboots. Only devices still known to the hub are listed.'));
    var list = el('div', 'members');
    each(b.devices, function (d) {
      var dev = S.byId[d.id];
      if (!dev) return;
      var lbl = el('label'), cb = el('input');
      cb.type = 'checkbox';
      cb.value = d.id;
      cb.disabled = !dev.online;
      checks.push(cb);
      lbl.appendChild(cb);
      lbl.appendChild(document.createTextNode(dev.name + (dev.online ? '' : ' (offline)')));
      list.appendChild(lbl);
    });
    box.appendChild(list);
    var pl = el('label', 'check'), pcb = el('input');
    pcb.type = 'checkbox';
    pl.appendChild(pcb);
    pl.appendChild(document.createTextNode(' Also restore presets'));
    box.appendChild(pl);
    var go = el('button', 'danger', 'Restore'), cancel = el('button', null, 'Cancel');
    go.onclick = function () {
      var ids = [];
      each(checks, function (cb) { if (cb.checked) ids.push(cb.value); });
      if (!ids.length) return toast('Tick at least one device', true);
      if (!confirm('Restore settings on ' + plural(ids.length, 'device') + '? They will reboot.')) return;
      closeModal();
      post('/api/backups/restore', withPins({ name: b.name, ids: ids, presets: pcb.checked }), 'Restored');
    };
    cancel.onclick = closeModal;
    box.appendChild(el('div'));
    box.appendChild(go);
    box.appendChild(cancel);
    $('modal').className = 'modal';
  }

  var setSub = 'device';
  function showSettingsSub(name) {
    setSub = name;
    each($('setTabs').children, function (b) {
      var set = b.getAttribute('data-set');
      if (set) b.className = set === name ? 'active' : '';   // only the sub-tab buttons; the PIN box and button keep their classes
    });
    each(['device', 'network', 'backups'], function (n) { $('set-' + n).className = n === name ? '' : 'hidden'; });
    if (name === 'device' && !CFG.edit && !CFG.loading) loadCfg($('cfgDevice').value);
    if (name === 'network') loadNetInfo();
    if (name === 'backups') loadBackups();
  }

  function openSettings(id) {
    showTab('settings');
    showSettingsSub('device');
    if (id !== CFG.dev) loadCfg(id);
  }

  function initSettingsTab() {
    $('setTabs').addEventListener('click', function (e) {
      var t = e.target.getAttribute && e.target.getAttribute('data-set');
      if (t) showSettingsSub(t);
    }, false);
    on('cfgDevice', 'change', function () { loadCfg($('cfgDevice').value); });
    on('cfgLoad', 'click', function () {
      if (!cfgDirty() || confirm('Discard unsaved changes?')) loadCfg($('cfgDevice').value);
    });
    on('cfgSearch', 'input', applyCfgSearch);
    on('cfgShowJson', 'click', function () {
      var pre = $('cfgJson'), hidden = pre.className.indexOf('hidden') >= 0;
      pre.className = 'json' + (hidden ? '' : ' hidden');
      $('cfgShowJson').textContent = hidden ? 'Hide JSON' : 'Show JSON';
    });
    on('cfgSave', 'click', function () { cfgSave(false); });
    on('cfgSaveReboot', 'click', function () { cfgSave(true); });
    on('cfgDiscard', 'click', function () {
      if (!confirm('Discard all unsaved changes?')) return;
      CFG.edit = clone(CFG.orig);
      renderCfg();
      cfgChanged();
    });
    on('netAll', 'click', function () {
      each(wledDevices(), function (d) { if (d.online && NET.info[d.id]) NET.checked[d.id] = true; });
      renderNetDevices();
    });
    on('netRefresh', 'click', loadNetInfo);
    on('netApply', 'click', applyNetwork);
    on('bkNow', 'click', function () {
      var ids = requireTargets();
      if (!ids.length) return;
      post('/api/backups/create', { targets: ids, label: 'manual' }, 'Backed up', loadBackups);
    });
  }

  // ======================================================================== device PINs
  // Each device may have its own settings PIN; blank uses the shared PIN box. Kept in memory only.
  S.pins = {};
  S.pinNeeded = {};
  function sharedPin() { return $('cfgPin').value; }
  function withPins(body) {
    var pins = {}, any = false;
    for (var id in S.pins) if (S.pins[id]) { pins[id] = S.pins[id]; any = true; }
    body.pin = sharedPin();
    if (any) body.pins = pins;
    return body;
  }
  function markPinNeeded(id) {
    if (!id || S.pinNeeded[id]) return;
    S.pinNeeded[id] = true;
    updatePinButtons();
  }
  function notePinErrors(results) {
    for (var id in results || {}) {
      if (results[id] && !results[id].ok && /settings PIN/.test(results[id].error || '')) markPinNeeded(id);
    }
  }
  function updatePinButtons() {
    var set = 0, waiting = 0;
    for (var id in S.pins) if (S.pins[id]) set++;
    for (var k in S.pinNeeded) if (S.pinNeeded[k] && !S.pins[k]) waiting++;
    each(document.querySelectorAll('.pinsBtn'), function (b) {
      b.textContent = 'Device PINs' + (set ? ' (' + set + ')' : '');
      b.className = 'pinsBtn' + (waiting ? ' needs' : '');
      b.title = waiting ? plural(waiting, 'device') + ' asked for a PIN' : '';
    });
  }
  function deviceSummary(d) {
    var i = d.info || {}, parts = ['WLED v' + (i.ver || '?'), buildLabel(d), (i.ip || d.host)];
    if (i.leds) parts.push(i.leds + ' LEDs');
    return parts.join(' \u00b7 ');
  }
  function openPinsDialog() {
    var box = $('modalBox');
    clear(box);
    box.appendChild(el('h3', null, 'Device settings PINs'));
    box.appendChild(el('div', 'hint', 'Only for devices with a settings PIN (WLED \u2192 Security & Updates). Leave a box blank to use the shared PIN. PINs are kept only while this page is open.'));
    var list = el('div', 'members');
    each(wledDevices(), function (d) {
      var row = el('label', 'pin-row'), name = el('span', 'pin-name', d.name), inp = el('input');
      if (S.pinNeeded[d.id]) name.appendChild(el('span', 'badge warn', S.pins[d.id] ? 'PIN entered' : 'needs PIN'));
      inp.type = 'text';
      inp.className = 'pin-code';
      inp.setAttribute('inputmode', 'numeric');
      inp.setAttribute('pattern', '[0-9]*');
      inp.setAttribute('autocorrect', 'off');
      inp.setAttribute('spellcheck', 'false');
      inp.autocomplete = 'off';
      inp.placeholder = 'shared PIN';
      inp.value = S.pins[d.id] || '';
      inp.oninput = function () { S.pins[d.id] = inp.value; updatePinButtons(); };
      row.appendChild(name);
      row.appendChild(inp);
      list.appendChild(row);
    });
    box.appendChild(list);
    var done = el('button', 'primary', 'Done'), wipe = el('button', null, 'Clear all');
    done.onclick = closeModal;
    wipe.onclick = function () { S.pins = {}; updatePinButtons(); openPinsDialog(); };
    box.appendChild(done);
    box.appendChild(wipe);
    $('modal').className = 'modal';
  }

  // ======================================================================== devices tab
  function fmtUptime(s) {
    if (!s && s !== 0) return '';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  function renderDevicesTab() {
    var box = $('devList');
    clear(box);
    if (!S.devices.length) emptyState(box, 'Find your lights', 'Tap Scan network below to find WLED devices, or add one by its address.');
    each(S.devices, function (d) {
      var i = d.info || {}, row = el('div', 'trow'), main = el('div', 'main');
      var t = el('div', 'title', d.name);
      t.appendChild(el('span', 'badge ' + (d.online ? 'ok' : 'bad'), d.online ? 'online' : 'offline'));
      if (!isWled(d)) t.appendChild(el('span', 'badge brand', i.release || d.kind));
      if (needsUpdate(d)) t.appendChild(el('span', 'badge warn', 'update to ' + STATUS.latest));
      main.appendChild(t);
      var parts = [];
      if (i.ver) parts.push('v' + i.ver);
      parts.push(buildLabel(d));
      if (i.leds) parts.push(i.leds + ' LEDs' + (i.rgbw ? ' RGBW' : ''));

      if (i.uptime) parts.push('up ' + fmtUptime(i.uptime));
      var meta = el('div', 'meta');
      var link = el('a', null, d.host);
      link.href = 'http://' + d.host + '/';
      link.target = '_blank';
      meta.appendChild(link);
      meta.appendChild(document.createTextNode('  ·  '));
      if (d.online && typeof i.signal === 'number') {
        meta.appendChild(sigBars(i.signal));
        meta.appendChild(document.createTextNode('Wi-Fi ' + i.signal + '% · '));
      }
      meta.appendChild(document.createTextNode(parts.join(' · ')));
      main.appendChild(meta);
      row.appendChild(main);

      function btn(label, cls, fn) { var b = el('button', cls, label); b.onclick = fn; row.appendChild(b); }
      if (d.online && isWled(d)) btn('Settings', null, function () { openSettings(d.id); });
      btn('Rename', null, function () {
        var n = prompt('New name for ' + d.name + (isWled(d) ? ' (saved on the device):' : ':'), d.name);
        if (n && n !== d.name) post('/api/devices/rename', withPins({ id: d.id, name: n }), 'Renamed');
      });
      if (isWled(d)) btn('Reboot', null, function () {
        if (confirm('Reboot ' + d.name + '?')) post('/api/reboot', { targets: [d.id] }, 'Rebooting');
      });
      btn('Remove', 'danger', function () {
        if (confirm('Remove ' + d.name + ' from the hub? (The device itself is not changed.)')) post('/api/devices/remove', { id: d.id }, null);
      });
      box.appendChild(row);
    });
    renderGroups();
  }

  function renderGroups() {
    var box = $('groupList');
    clear(box);
    if (!S.groups.length) emptyState(box, 'Group your lights', 'Groups let you control a room or zone together, like "Living room".', 'New group', function () { editGroup(null); });
    each(S.groups, function (g) {
      var row = el('div', 'trow'), main = el('div', 'main'), names = [];
      each(g.members, function (id) { names.push(devName(id)); });
      main.appendChild(el('div', 'title', g.name));
      main.appendChild(el('div', 'meta', (names.length ? names.join(', ') : 'empty') + (g.leader ? ' · live sync: follows ' + devName(g.leader) : '')));
      var edit = el('button', null, 'Edit'), del = el('button', 'danger', 'Delete');
      edit.onclick = function () { editGroup(g); };
      del.onclick = function () {
        if (!confirm('Delete group "' + g.name + '"?')) return;
        saveGroups(S.groups.filter(function (x) { return x.id !== g.id; }));
      };
      row.appendChild(main);
      row.appendChild(edit);
      row.appendChild(del);
      box.appendChild(row);
    });
  }

  function saveGroups(groups) {
    api('POST', '/api/groups', { groups: groups }, function (r) {
      if (r.error) return toast(r.error, true);
      S.groups = r.groups;
      computeSelection();
      renderTargetBar();
      renderGroups();
      toast('Groups saved');
    });
  }

  function editGroup(g) {
    var isNew = !g;
    g = g || { id: '', name: '', members: [] };
    var box = $('modalBox');
    clear(box);
    box.appendChild(el('h3', null, isNew ? 'New group' : 'Edit group'));
    var name = el('input');
    name.type = 'text';
    name.placeholder = 'Group name';
    name.value = g.name;
    name.style.width = '100%';
    box.appendChild(name);
    var list = el('div', 'members'), checks = [];
    each(S.devices, function (d) {
      var lbl = el('label'), cb = el('input');
      cb.type = 'checkbox';
      cb.value = d.id;
      cb.checked = g.members.indexOf(d.id) >= 0;
      checks.push(cb);
      lbl.appendChild(cb);
      lbl.appendChild(document.createTextNode(d.name));
      list.appendChild(lbl);
    });
    box.appendChild(list);
    // Live sync: one light leads, the others (any brand) copy it whenever it changes.
    box.appendChild(el('div', 'flabel', 'Live sync'));
    var lead = el('select');
    lead.style.width = '100%';
    function fillLead() {
      var cur = lead.value || g.leader || '';
      clear(lead);
      var none = el('option', null, 'Off: control the lights separately');
      none.value = '';
      lead.appendChild(none);
      each(checks, function (cb) {
        if (!cb.checked) return;
        var o = el('option', null, 'Everyone follows ' + devName(cb.value));
        o.value = cb.value;
        lead.appendChild(o);
      });
      lead.value = cur;
      if (lead.value !== cur) lead.value = '';
    }
    each(checks, function (cb) { cb.addEventListener('change', fillLead, false); });
    fillLead();
    box.appendChild(lead);
    box.appendChild(el('p', 'hint', 'When the leading light changes colour, brightness or effect, the others match it within a couple of seconds, ' +
      'whatever brand they are. Other brands copy the colour and brightness.'));
    var save = el('button', 'primary', 'Save'), cancel = el('button', null, 'Cancel');
    save.onclick = function () {
      if (!name.value.trim()) return toast('Give the group a name', true);
      var members = [];
      each(checks, function (cb) { if (cb.checked) members.push(cb.value); });
      var updated = { id: g.id, name: name.value.trim(), members: members, leader: lead.value || null }, groups = [];
      each(S.groups, function (x) { groups.push(x.id === g.id ? updated : x); });
      if (isNew) groups.push(updated);
      saveGroups(groups);
      closeModal();
    };
    cancel.onclick = closeModal;
    box.appendChild(save);
    box.appendChild(cancel);
    $('modal').className = 'modal';
  }
  function closeModal() { $('modal').className = 'modal hidden'; }

  // ---- addresses of this hub, so phones and tablets know what to open
  function isLocalPage() { return /^(localhost|127\.|\[?::1\]?$)/.test(location.hostname); }

  // An invitation instead of a blank list: what this space is for, and the next step.
  function emptyState(box, title, text, label, fn) {
    var e = el('div', 'strip-empty');
    e.appendChild(el('b', null, title));
    e.appendChild(document.createTextNode(text));
    if (label) {
      var b = el('button', 'primary', label);
      b.style.display = 'block';
      b.onclick = fn;
      e.appendChild(b);
    }
    box.appendChild(e);
    return e;
  }

  // Devices tab: one line about reaching the hub; the full address list opens on tap.
  function renderAddrLine(addrs) {
    var line = $('addrLine'), good = null;
    each(addrs, function (a) { if (!good && !a.warnings.length) good = a; });
    clear(line);
    if (good) {
      line.className = 'addr-line';
      line.appendChild(document.createTextNode('Open on your phone or tablet:'));
      line.appendChild(el('b', null, good.url));
    } else {
      line.className = 'addr-line warn';
      line.appendChild(el('span', 'bang', '!'));
      line.appendChild(document.createTextNode(addrs.length ? "Phones and tablets probably can't reach this hub" : 'This hub has no network address'));
    }
    var more = el('span', 'more', good ? 'All addresses' : 'Why?');
    line.appendChild(more);
    line.onclick = function () {
      var d = $('addrDetails'), open = d.className.indexOf('hidden') >= 0;
      d.className = 'panel' + (open ? '' : ' hidden');
      more.textContent = open ? 'Hide' : (good ? 'All addresses' : 'Why?');
    };
  }

  function loadHubAddresses() {
    api('GET', '/api/hub', null, function (r) {
      var box = $('hubAddrs');
      clear(box);
      if (r.error) return box.appendChild(document.createTextNode('Could not read addresses: ' + r.error));
      var addrs = r.addresses || [];
      if (!addrs.length) box.appendChild(el('div', 'warnbox', 'The hub computer has no network address. Connect it to your Wi-Fi.'));
      each(addrs, function (a) {
        var row = el('div', 'addr'), line = el('div');
        line.appendChild(el('span', 'url' + (a.warnings.length ? ' dim' : ''), a.url));
        if (a.iface) line.appendChild(el('span', 'iface', a.iface));
        if (location.host === a.url.replace('http://', '')) line.appendChild(el('span', 'badge ok', 'you are using this one'));
        row.appendChild(line);
        each(a.warnings, function (w) { row.appendChild(el('div', 'warnbox', w)); });
        box.appendChild(row);
      });
      showAddrBanner(addrs);
      renderAddrLine(addrs);
    });
  }

  // When the page is opened on the hub computer itself, point out the address to use elsewhere.
  function showAddrBanner(addrs) {
    var b = $('addrBanner');
    if (!isLocalPage() || load('hideAddrBanner', false)) return;
    var good = null;
    each(addrs, function (a) { if (!good && !a.warnings.length) good = a; });
    clear(b);
    var close = el('button', null, 'Hide');
    close.onclick = function () { b.className = 'addr-banner hidden'; store('hideAddrBanner', true); };
    b.appendChild(close);
    if (good) {
      b.appendChild(document.createTextNode('To use this on your phone or tablet, open '));
      b.appendChild(el('b', null, good.url));
      b.appendChild(document.createTextNode(' in its browser (same Wi-Fi).'));
    } else {
      b.appendChild(document.createTextNode('Phones and tablets will probably not be able to reach this computer. '
        + 'See "Open Aurora on your phone or tablet" on the Devices tab.'));
    }
    b.className = 'addr-banner';
  }

  // ---- other brands: pair or connect, then they behave like any other light
  var BRAND_FORMS = {
    hue: ['Philips Hue', 'Your Hue Bridge address (or tap Find bridge). Press the round button on top of the bridge, then tap Pair within 30 seconds. ' +
      'Every lamp on the bridge is added.', [['host', 'Bridge IP, e.g. 192.168.1.20']], 'Pair', true],
    nanoleaf: ['Nanoleaf', 'Hold the power button on the Nanoleaf controller for 5-7 seconds until the lights flash, then tap Pair.',
      [['host', 'Nanoleaf IP, e.g. 192.168.1.30']], 'Pair'],
    tasmota: ['Tasmota', 'LED controllers and bulbs running Tasmota. Scan network finds them too. Fill in the user and password only if you set a web password.',
      [['host', 'IP, e.g. 192.168.1.40'], ['user', 'Web user (optional)'], ['password', 'Web password (optional)', 'password']], 'Add'],
    esphome: ['ESPHome', 'ESPHome devices with web_server: in their YAML. Scan network finds them too. Every light on the device is added.',
      [['host', 'IP, e.g. 192.168.1.50']], 'Add'],
    lifx: ['LIFX', 'Tap Find to look for LIFX lights on your network, or type one\'s IP address.', [['host', 'IP (optional), e.g. 192.168.1.60']], 'Add', 'find'],
    govee: ['Govee', 'Switch on LAN Control for each light in the Govee app first (light settings). Then tap Find.', [['host', 'IP (optional)']], 'Add', 'find'],
    yeelight: ['Yeelight', 'Switch on LAN Control in the Yeelight app first (light settings). Then tap Find.', [['host', 'IP (optional)']], 'Add', 'find'],
    magichome: ['Magic Home', 'Magic Home, Zengge and most cheap "Wi-Fi LED controller" boxes. Tap Find, or type the IP address.', [['host', 'IP (optional)']], 'Add', 'find'],
    twinkly: ['Twinkly', 'Tap Find to look for Twinkly lights on your network, or type one\'s IP address. Colour, brightness and your saved movies.',
      [['host', 'IP (optional), e.g. 192.168.1.70']], 'Add', 'find'],
    wiz: ['WiZ', 'WiZ and Philips WiZ bulbs and strips. Tap Find, or type the IP address. Their built-in scenes appear as effects.',
      [['host', 'IP (optional)']], 'Add', 'find'],
    shelly: ['Shelly', 'Shelly RGBW2, Bulb, Duo, Dimmer and Plus / Pro RGBW. Scan network finds them too. Fill in the user and password only if you set one.',
      [['host', 'IP, e.g. 192.168.1.80'], ['user', 'User (optional)'], ['password', 'Password (optional)', 'password']], 'Add'],
    pixelblaze: ['Pixelblaze', 'On/off, brightness and choosing patterns (your patterns appear as effects).', [['host', 'IP, e.g. 192.168.1.90']], 'Add'],
    openrgb: ['OpenRGB (PC RGB)', 'Start OpenRGB on the PC with the SDK server on (SDK Server tab > Start server). All its fans, strips and keyboards act as one light.',
      [['host', 'PC IP, e.g. 192.168.1.10']], 'Add'],
    hyperion: ['Hyperion / HyperHDR', 'TV ambilight. Off, colour, brightness, its effects, and "Screen capture" to go back to following the TV. ' +
      'Paste a token only if you switched on API authorisation.', [['host', 'IP, e.g. 192.168.1.95'], ['token', 'Token (optional)', 'password']], 'Add'],
    tuya: ['Tuya / Smart Life', 'Needs each light\'s device id and 16-character local key, fetched once with the free tinytuya tool (python -m tinytuya wizard). ' +
      'Tap Find to fill in the address and id, then paste the key. Protocol 3.1 and 3.3 lights only; newer ones work through Home Assistant.',
      [['host', 'IP (optional with Find)'], ['devid', 'Device id'], ['key', 'Local key', 'password']], 'Add', 'find'],
    pixels: ['Pixel controller (E1.31 / Art-Net / DDP)', 'Falcon, FPP, ESPixelStick, xLights controllers and anything else that takes ' +
      'E1.31 (sACN), Art-Net or DDP. Used by Pixel sync (Manage > Sync) for per-LED effects; on its own it gets on/off, brightness and colour.',
      [['host', 'IP, e.g. 192.168.1.120'], ['count', 'Number of pixels'], ['proto', '', [['e131', 'E1.31 (sACN)'], ['artnet', 'Art-Net'], ['ddp', 'DDP']]],
        ['universe', 'Start universe (optional)'], ['order', 'Colour order (optional), e.g. grb'], ['name', 'Name (optional)']], 'Add'],
    ha: ['Home Assistant', 'Adds any light Home Assistant controls, from any brand. Make a long-lived access token in Home Assistant: your profile > Security.',
      [['host', 'Address, e.g. http://homeassistant.local:8123'], ['token', 'Long-lived access token', 'password']], 'Connect']
  };
  function renderBrandForm() {
    var kind = $('brandKind').value, f = BRAND_FORMS[kind], box = $('brandForm'), inputs = {};
    clear(box);
    box.appendChild(el('p', 'hint', f[1]));
    var row = el('div', 'row');
    each(f[2], function (fld) {
      if (Array.isArray(fld[2])) {   // a choice instead of a text field
        var sel = el('select');
        each(fld[2], function (o) { var opt = el('option', null, o[1]); opt.value = o[0]; sel.appendChild(opt); });
        inputs[fld[0]] = sel;
        return row.appendChild(sel);
      }
      var inp = el('input');
      inp.type = fld[2] || 'text';
      inp.placeholder = fld[1];
      inp.setAttribute('autocomplete', 'off');
      inputs[fld[0]] = inp;
      row.appendChild(inp);
    });
    var go = el('button', 'primary', f[3]);
    row.appendChild(go);
    if (f[4]) {
      var find = el('button', null, kind === 'hue' ? 'Find bridge' : 'Find on my network');
      find.onclick = function () {
        find.disabled = true;
        find.textContent = 'Looking…';
        api('POST', '/api/brands/find', { kind: kind }, function (r) {
          find.disabled = false;
          find.textContent = kind === 'hue' ? 'Find bridge' : 'Find on my network';
          if (r.error) return toast(r.error, true);
          if (kind === 'hue') {
            if (!r.found.length) return toast('No Hue Bridge found on this internet connection. Type its IP address.', true);
            inputs.host.value = r.found[0].host;
            return toast('Found a Hue Bridge at ' + r.found[0].host + '. Press its button, then tap Pair.');
          }
          clear(pick);
          if (!r.found.length) return toast('No new ' + f[0] + ' lights found. Check they\'re on this Wi-Fi' + (f[1].indexOf('LAN Control') >= 0 ? ' and LAN Control is on' : '') + '.', true);
          each(r.found, function (it) {
            var lbl = el('label'), cb = el('input');
            cb.type = 'checkbox';
            cb.checked = true;
            cb.value = JSON.stringify(it);
            lbl.appendChild(cb);
            lbl.appendChild(document.createTextNode(' ' + (it.name || it.sku || f[0]) + ' (' + it.host + (it.ver ? ', v' + it.ver : '') + ')'));
            pick.appendChild(lbl);
          });
          go.textContent = 'Add selected';
        });
      };
      row.appendChild(find);
    }
    box.appendChild(row);
    var pick = el('div', 'members');
    box.appendChild(pick);
    go.onclick = function () {
      var body = { kind: kind };
      for (var k in inputs) body[k] = inputs[k].value.trim();
      if (f[4] === 'find' && pick.children.length) {
        body.found = [].filter.call(pick.querySelectorAll('input'), function (c) { return c.checked; }).map(function (c) { return JSON.parse(c.value); });
        if (!body.found.length) return toast('Tick the lights to add', true);
      } else if (!body.host) return toast(f[4] === 'find' ? 'Tap Find, or type an IP address' : 'Fill in the address first', true);
      if (kind === 'ha') {
        var chosen = [].filter.call(pick.querySelectorAll('input:checked'), function () { return true; }).map(function (c) { return c.value; });
        if (pick.children.length) body.entities = chosen;
      }
      go.disabled = true;
      api('POST', '/api/brands/add', body, function (r) {
        go.disabled = false;
        if (r.error) return toast(r.error, true);
        if (r.lights) {   // Home Assistant: choose which lights to add
          clear(pick);
          each(r.lights, function (l) {
            var lbl = el('label'), cb = el('input');
            cb.type = 'checkbox';
            cb.value = l.entity;
            cb.checked = true;
            lbl.appendChild(cb);
            lbl.appendChild(document.createTextNode(' ' + l.name + ' (' + l.entity + ')'));
            pick.appendChild(lbl);
          });
          go.textContent = 'Add ' + plural(r.lights.length, 'light');
          return toast(r.lights.length ? 'Untick any you don\'t want, then tap Add' : 'Home Assistant has no lights', !r.lights.length);
        }
        toast('Added ' + (r.added.length > 3 ? plural(r.added.length, 'light') : r.added.join(', ')));
        clear(pick);
        go.textContent = f[3];
        refreshSoon();
      });
    };
  }

  function initDevicesTab() {
    loadHubAddresses();
    api('GET', '/api/subnets', null, function (r) {
      if (r.subnets && r.subnets.length) $('scanSubnet').placeholder = 'Subnet (auto: ' + r.subnets.join(', ') + ')';
    });
    on('scanBtn', 'click', function () {
      var btn = $('scanBtn'), v = $('scanSubnet').value.trim();
      btn.disabled = true;
      btn.textContent = 'Scanning…';
      api('POST', '/api/discover', { subnets: v ? v.split(/[\s,]+/) : [] }, function (r) {
        btn.disabled = false;
        btn.textContent = 'Scan network';
        if (r.error) return toast(r.error, true);
        toast('Found ' + plural(r.found.length, 'device') + ' (' + r['new'] + ' new) on ' + r.subnets.join(', '));
        refreshSoon();
      });
    });
    on('addBtn', 'click', function () {
      var host = $('addHost').value.trim();
      if (!host) return;
      api('POST', '/api/devices/add', { host: host }, function (r) {
        if (r.error) return toast(r.error, true);
        $('addHost').value = '';
        toast(r['new'] ? 'Device added' : 'Device already known (address updated)');
        refreshSoon();
      });
    });
    on('groupNew', 'click', function () { editGroup(null); });
    on('setupBtn', 'click', function () { openSetup('Find'); });
    if ($('brandKind')) {
      if (STANDALONE) {   // LIFX, Govee, Yeelight and Magic Home use messages a browser can't send
        each([].slice.call($('brandKind').options), function (o) { if (!/^(hue|nanoleaf|tasmota|esphome|ha)$/.test(o.value)) o.parentNode.removeChild(o); });
        BRAND_FORMS.esphome[2].push(['entity', 'Light id, e.g. porch_rgb']);
        $('brandNote').textContent = 'In this web edition a light works only if it lets web pages talk to it. Home Assistant needs this site in ' +
          'cors_allowed_origins; the other brands need the hub.';
      }
      on('brandKind', 'change', renderBrandForm);
      renderBrandForm();
    }
    if (STANDALONE) {
      setBodyClass('standalone', true);
      on('exportSetup', 'click', function () {
        var blob = new Blob([JSON.stringify(window.AuroraLocal.exportData(), null, 2)], { type: 'application/json' }), a = el('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'aurora-wled-setup.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      });
      on('importSetup', 'click', function () { $('importFile').click(); });
      on('importFile', 'change', function () {
        var f = $('importFile').files[0];
        if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          try { window.AuroraLocal.importData(JSON.parse(rd.result)); } catch (e) { return toast(e.message, true); }
          toast('Setup imported');
          setTimeout(function () { location.reload(); }, 800);
        };
        rd.readAsText(f);
      });
    }
    on('modal', 'click', function (e) { if (e.target === $('modal')) closeModal(); });
  }

  // ======================================================================== about tab
  // Minimal, escaping Markdown for the changelog: `code`, **bold** and http(s) links only.
  function mdInline(text) {
    var s = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    return s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }

  // "## [0.2.0] - 2026-11-26" / "### Added" / "- item"  ->  [{name, date, sections: [{title, items}]}]
  function parseChangelog(md) {
    var versions = [], cur = null, sec = null;
    each(String(md || '').split('\n'), function (line) {
      var m = /^## \[([^\]]+)\](?:\s*-\s*(.+))?/.exec(line);
      if (m) { cur = { name: m[1], date: (m[2] || '').trim(), sections: [] }; versions.push(cur); sec = null; return; }
      if (!cur) return;
      if ((m = /^### (.+)/.exec(line))) { sec = { title: m[1].trim(), items: [] }; cur.sections.push(sec); return; }
      if ((m = /^\s*[-*] (.+)/.exec(line))) {
        if (!sec) { sec = { title: '', items: [] }; cur.sections.push(sec); }
        sec.items.push(m[1]);
      }
    });
    return versions.filter(function (v) {
      var n = 0;
      each(v.sections, function (s) { n += s.items.length; });
      return n > 0;   // hide an empty "Unreleased"
    });
  }

  function renderChangelog(md) {
    var box = $('aboutChangelog'), versions = parseChangelog(md);
    clear(box);
    if (!versions.length) return box.appendChild(el('div', 'hint', 'No changelog found.'));
    each(versions, function (v, i) {
      var wrap = el('div', 'ver'), head = el('button', 'ver-head'), body = el('div', i === 0 ? '' : 'hidden');
      head.appendChild(document.createTextNode(v.name === 'Unreleased' ? 'Coming next' : 'Version ' + v.name));
      if (v.date) head.appendChild(el('span', 'date', v.date));
      var arrow = el('span', 'arrow', i === 0 ? '▲' : '▼');
      head.appendChild(arrow);
      head.onclick = function () {
        var open = body.className === 'hidden';
        body.className = open ? '' : 'hidden';
        arrow.textContent = open ? '▲' : '▼';
      };
      each(v.sections, function (s) {
        if (s.title) body.appendChild(el('h4', null, s.title));
        var ul = el('ul');
        each(s.items, function (it) { var li = el('li'); li.innerHTML = mdInline(it); ul.appendChild(li); });
        body.appendChild(ul);
      });
      wrap.appendChild(head);
      wrap.appendChild(body);
      box.appendChild(wrap);
    });
  }

  function loadAbout() {
    api('GET', '/api/about', null, function (r) {
      if (r.error) return toast(r.error, true);
      $('aboutVersion').textContent = r.version;
      $('aboutReleased').textContent = r.released ? ' (' + r.released + ')' : '';
      var hub = $('aboutHub'), rows = r.standalone ? [
        ['Version', r.version + ' · GitHub Pages edition (no hub)'],
        ['Devices known', String(r.devices)],
        ['Saved in', 'this browser only: use Export on the Devices tab to copy your setup to another phone or tablet'],
        ['Opened from', location.host]
      ] : [
        ['Version', r.version + (r.packaged ? ' · single-file build' : ' · running from source')],
        ['Devices known', String(r.devices)],
        ['Running since', fmtDate(r.started)],
        ['Hub computer', r.os + ' · Python ' + r.python],
        ['Opened from', location.host]
      ];
      clear(hub);
      each(rows, function (row) {
        var tr = el('div', 'trow'), main = el('div', 'main');
        main.appendChild(el('div', 'meta', row[0]));
        main.appendChild(el('div', 'title', row[1]));
        tr.appendChild(main);
        hub.appendChild(tr);
      });
      renderChangelog(r.changelog);
      loadReports();
      $('aboutLicense').textContent = r.license || 'License file not found.';
    });
  }

  // Public project page (the hub's own repository is private) and the GitHub Pages edition.
  var PROJECT_HOME = 'https://github.com/lance6x5/aurora-wled-web', WEB_EDITION = 'https://lance6x5.github.io/aurora-wled-web/';
  // ---- problems & ideas: saved on the hub, filed as GitHub issues by the hub (issues-only key)
  var FB = { list: [], github: null };
  var FB_PAGES = { control: 'Control', sync: 'Manage › Sync', settings: 'Manage › Settings', update: 'Manage › Update',
    devices: 'Devices', about: 'About', feedback: 'Feedback' };
  function loadReports() {
    api('GET', '/api/reports', null, function (r) {
      if (r.error) return;
      FB.list = r.reports || [];
      FB.github = r.github;
      if (FB.github && FB.github.repo) $('issuesLink').href = 'https://github.com/' + FB.github.repo + '/issues';
      renderReports();
    });
  }
  function renderReports() {
    var g = FB.github, line = $('fbGithub'), box = $('fbList');
    if (!line) return;
    clear(line);
    var txt = el('div', 'txt');
    if (g && g.connected) {
      line.className = 'fb-github';
      txt.appendChild(document.createTextNode('Sending to GitHub: '));
      txt.appendChild(el('b', null, g.repo));
      txt.appendChild(document.createTextNode(g.via === 'gh' ? ' · using the GitHub sign-in (' + g.account + ') on the hub computer' : ' · key ••••' + g.keyEnd));
    } else {
      line.className = 'fb-github warn';
      txt.appendChild(document.createTextNode(STANDALONE ? 'Tap Open in GitHub on a report to file it (sign in to GitHub), or connect a GitHub key to send them automatically.' :
        "This hub isn't connected to GitHub yet. Reports wait here until it is, or open them in GitHub yourself."));
    }
    line.appendChild(txt);
    var waiting = FB.list.filter(function (x) { return x.status !== 'sent'; }).length;
    if (g && g.connected && waiting) {
      var send = el('button', null, 'Send now');
      send.onclick = function () {
        send.disabled = true;
        api('POST', '/api/reports/send', {}, function (r) {
          if (r.error) return toast(r.error, true);
          FB.list = r.reports;
          renderReports();
          var left = FB.list.filter(function (x) { return x.status !== 'sent'; });
          toast(left.length ? (left[0].error || plural(left.length, 'report') + ' still waiting') : 'All sent to GitHub', !!left.length);
        });
      };
      line.appendChild(send);
    }
    var conn = el('button', g && g.connected ? null : 'primary', g && g.via === 'key' ? 'Change' : g && g.connected ? 'Use a key instead' : 'Connect to GitHub');
    conn.onclick = openGithubKey;
    line.appendChild(conn);
    clear(box);
    each(FB.list, function (r) {
      var row = el('div', 'fb-row'), main = el('div', 'main'), title = el('div', 'title'), meta = el('div', 'meta');
      title.appendChild(el('span', 'fb-kind ' + r.kind, (FB_KINDS[r.kind] || ['Report'])[0]));
      title.appendChild(document.createTextNode(r.title));
      meta.appendChild(document.createTextNode(fmtDate(r.created) + (r.by ? ' · ' + r.by : '') + ' · '));
      if (r.status === 'sent') {
        var a = el('a', null, 'Issue #' + r.issue + ' on GitHub');
        a.href = r.url;
        a.target = '_blank';
        a.rel = 'noopener';
        meta.appendChild(a);
      } else {
        meta.appendChild(document.createTextNode('waiting to send'));
        if (r.error) { meta.appendChild(document.createTextNode(' · ')); meta.appendChild(el('span', 'err', r.error)); }
      }
      main.appendChild(title);
      main.appendChild(meta);
      row.appendChild(main);
      if (r.openUrl) {
        var open = el('button', null, 'Open in GitHub');
        open.title = 'Opens the issue form on GitHub, already filled in (you need to be signed in)';
        open.onclick = function () { window.open(r.openUrl, '_blank'); };
        row.appendChild(open);
      }
      var del = el('button', r.status === 'sent' ? null : 'danger', r.status === 'sent' ? 'Hide' : 'Delete');
      del.onclick = function () {
        if (r.status !== 'sent' && !confirm('Delete "' + r.title + '"? It hasn\'t been sent to GitHub.')) return;
        api('POST', '/api/reports/delete', { id: r.id }, function (x) { if (!x.error) { FB.list = x.reports; renderReports(); } });
      };
      row.appendChild(del);
      box.appendChild(row);
    });
  }
  // What you can send: name, button label, title / details hints.
  var FB_KINDS = {
    bug: ['Problem', 'Report a problem', 'e.g. Brightness slider jumps on the Porch light',
      'What happened, what you expected, and the steps to make it happen again.'],
    feature: ['Feature request', 'Request a feature', 'e.g. Sunrise alarm that fades the bedroom lights on',
      'What would you like it to do, and when would you use it?'],
    idea: ['Improvement', 'Suggest an improvement', 'e.g. Make the scene buttons bigger on the wall panel',
      'What could work better, and how would you like it to work?'],
    question: ['Question', 'Ask a question', 'e.g. Can two rooms share one light?', 'What would you like to know?']
  };
  // prefill: {title, details} - used by the Report button on error messages
  function openReportForm(kind, prefill) {
    var page = FB_PAGES[S.tab] || S.tab, box = $('modalBox');
    clear(box);
    var form = el('div', 'fb-form');
    form.appendChild(el('h3', null, 'Feedback'));
    var seg = el('div', 'seg-btns fb-kinds'), kindBtns = {};
    for (var k in FB_KINDS) {
      kindBtns[k] = el('button', null, FB_KINDS[k][1]);
      kindBtns[k].setAttribute('data-kind', k);
      kindBtns[k].onclick = function () { setKind(this.getAttribute('data-kind')); };
      seg.appendChild(kindBtns[k]);
    }
    form.appendChild(seg);
    function field(label, node) {
      var l = el('label', 'flabel', label);
      form.appendChild(l);
      form.appendChild(node);
      return node;
    }
    var title = field('Short title', el('input')), details = field('Details', el('textarea')), by = field('Your name (optional)', el('input'));
    title.type = by.type = 'text';
    title.maxLength = 120;
    by.value = load('fbBy', '');
    function setKind(k) {
      kind = FB_KINDS[k] ? k : 'bug';
      for (var x in kindBtns) kindBtns[x].className = x === kind ? 'active' : '';
      title.placeholder = FB_KINDS[kind][2];
      details.placeholder = FB_KINDS[kind][3];
    }
    setKind(kind);
    if (prefill) {
      title.value = (prefill.title || '').slice(0, 120);
      details.value = prefill.details || '';
    }
    form.appendChild(el('p', 'hint', 'Also attached: app version, page (' + page + '), screen size, browser, the hub\'s system and how many lights of each ' +
      'type and firmware you have. Never passwords, PINs, device names or addresses.'));
    var row = el('div', 'row actions'), send = el('button', 'primary', 'Send'), cancel = el('button', null, 'Cancel');
    send.onclick = function () {
      if (!title.value.trim()) { toast('Give it a short title', true); return title.focus(); }
      store('fbBy', by.value.trim());
      send.disabled = true;
      send.textContent = 'Sending…';
      api('POST', '/api/reports', {
        kind: kind, title: title.value, details: details.value, by: by.value,
        context: { page: page, screen: screen.width + '×' + screen.height + ' (window ' + innerWidth + '×' + innerHeight + ')', browser: navigator.userAgent }
      }, function (r) {
        send.disabled = false;
        send.textContent = 'Send';
        if (r.error) return toast(r.error, true);
        closeModal();
        var rep = r.report;
        if (rep.status === 'sent') toast(FB_KINDS[kind][0] + ' logged on GitHub as issue #' + rep.issue);
        else toast(r.github && r.github.connected ? 'Saved. ' + (rep.error || 'It will be sent to GitHub shortly.') :
          'Saved on this hub. Connect it to GitHub on the About page, or use Open in GitHub.', true);
        loadReports();
      });
    };
    cancel.onclick = closeModal;
    row.appendChild(send);
    row.appendChild(cancel);
    form.appendChild(row);
    box.appendChild(form);
    $('modal').className = 'modal';
    title.focus();
  }
  function openGithubKey() {
    var g = FB.github || {}, box = $('modalBox');
    clear(box);
    var form = el('div', 'fb-form');
    form.appendChild(el('h3', null, 'Connect this hub to GitHub'));
    if (STANDALONE) form.appendChild(el('p', 'hint', 'This page needs a GitHub key that can only create issues in your repository. It is kept in this browser only, and you can revoke it on GitHub at any time.'));
    else form.appendChild(el('p', 'hint', 'The hub needs a GitHub key that can only create issues in your repository. It is kept in this hub\'s data ' +
      'folder and is never shown again or sent to any browser. You can revoke it on GitHub at any time.'));
    var steps = el('ol');
    each(['Signed in to GitHub as the repository owner, open the new fine-grained token page (button below).',
      'Name it, e.g. "Aurora reports", and pick an expiry (up to a year is fine).',
      'Repository access: Only select repositories → ' + (g.repo || 'your repository') + '.',
      'Permissions → Repository permissions → Issues: Read and write. Nothing else is needed.',
      'Generate the token, copy it and paste it below.'], function (s) { steps.appendChild(el('li', null, s)); });
    form.appendChild(steps);
    var openGh = el('button', null, 'Open GitHub token page');
    openGh.onclick = function () { window.open('https://github.com/settings/personal-access-tokens/new', '_blank'); };
    form.appendChild(openGh);
    var repo = el('input'), key = el('input');
    form.appendChild(el('label', 'flabel', 'Repository'));
    form.appendChild(repo);
    form.appendChild(el('label', 'flabel', g.via === 'key' ? 'New key (leave empty to keep ••••' + g.keyEnd + ')' : 'GitHub key'));
    form.appendChild(key);
    repo.type = 'text';
    repo.value = g.repo || '';
    key.type = 'password';
    key.placeholder = 'github_pat_…';
    key.setAttribute('autocomplete', 'off');
    var row = el('div', 'row actions'), save = el('button', 'primary', 'Save & test'), cancel = el('button', null, 'Cancel');
    save.onclick = function () {
      save.disabled = true;
      save.textContent = 'Testing…';
      api('POST', '/api/reports/github', { repo: repo.value, token: key.value }, function (r) {
        save.disabled = false;
        save.textContent = 'Save & test';
        if (r.error) return toast(r.error, true);
        closeModal();
        toast('Connected to ' + r.github.repo + '. Waiting reports are being sent.');
        FB.github = r.github;
        renderReports();
        setTimeout(loadReports, 4000);
      });
    };
    cancel.onclick = closeModal;
    row.appendChild(save);
    if (g.via === 'key') {
      var dis = el('button', 'danger', 'Disconnect');
      dis.onclick = function () {
        if (!confirm('Remove the GitHub key from this hub? New reports will wait here until you connect again.')) return;
        api('POST', '/api/reports/github', { disconnect: true }, function (r) {
          if (r.error) return toast(r.error, true);
          closeModal();
          FB.github = r.github;
          renderReports();
        });
      };
      row.appendChild(dis);
    }
    row.appendChild(cancel);
    form.appendChild(row);
    box.appendChild(form);
    $('modal').className = 'modal';
  }

  function initAboutTab() {
    each(document.querySelectorAll('.fb-tile'), function (t) {
      t.addEventListener('click', function () { openReportForm(t.getAttribute('data-kind')); }, false);
    });
    on('fbFooter', 'click', function () { openReportForm('bug'); });
    on('aboutFeedback', 'click', function (e) { e.preventDefault(); showTab('feedback'); });
    $('homeLink').href = $('aboutHome').href = PROJECT_HOME;
    $('webLink').href = WEB_EDITION;
    $('issuesLink').href = PROJECT_HOME + '/issues';
    on('aboutAll', 'click', function () {
      var bodies = document.querySelectorAll('#aboutChangelog .ver > div'), arrows = document.querySelectorAll('#aboutChangelog .arrow');
      var anyClosed = false;
      each(bodies, function (b) { if (b.className === 'hidden') anyClosed = true; });
      each(bodies, function (b) { b.className = anyClosed ? '' : 'hidden'; });
      each(arrows, function (a) { a.textContent = anyClosed ? '▲' : '▼'; });
      $('aboutAll').textContent = anyClosed ? 'Collapse all' : 'Expand all';
    });
  }

  // ======================================================================== status badges
  // Manage shows how many lights have a newer WLED release; Devices shows how many lights are offline.
  var STATUS = { latest: null, checked: 0 };
  function verNum(v) {
    var m = String(v || '').replace(/^v/i, '').match(/^(\d+)\.(\d+)\.?(\d+)?/);
    return m ? [+m[1], +m[2], +(m[3] || 0)] : null;
  }
  function older(a, b) {
    var x = verNum(a), y = verNum(b);
    if (!x || !y) return false;
    for (var i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
    return false;
  }
  function needsUpdate(d) { return !!(STATUS.latest && d.online && d.info && older(d.info.ver, STATUS.latest)); }
  function checkLatest() {
    if (now() - STATUS.checked < 1800000) return;
    STATUS.checked = now();
    api('GET', '/api/firmware/releases', null, function (r) {
      if (r.error || !r.releases) return;
      for (var i = 0; i < r.releases.length; i++) if (!r.releases[i].prerelease) { STATUS.latest = r.releases[i].tag; break; }
      updateBadges();
    });
  }
  function setBadge(id, n, cls, title) {
    var b = $(id);
    b.className = 'nav-badge' + (cls ? ' ' + cls : '') + (n ? '' : ' hidden');
    b.textContent = n > 9 ? '9+' : n;
    b.parentNode.title = n ? title : '';
  }
  function updateBadges() {
    var off = 0, upd = 0;
    each(S.devices, function (d) { if (!d.online) off++; if (needsUpdate(d)) upd++; });
    setBadge('badge-devices', off, '', plural(off, 'light') + ' offline');
    setBadge('badge-manage', upd, 'warn', plural(upd, 'light') + ' can update to WLED ' + STATUS.latest);
    checkLatest();
  }
  // Four little bars for Wi-Fi signal strength (WLED reports it as 0-100%).
  function sigBars(pct) {
    var s = el('span', 'sig' + (pct < 30 ? ' bad' : pct < 50 ? ' weak' : '')), n = pct >= 75 ? 4 : pct >= 50 ? 3 : pct >= 30 ? 2 : 1;
    for (var i = 0; i < 4; i++) {
      var b = el('i', i < n ? 'on' : '');
      b.style.height = (4 + i * 3) + 'px';
      s.appendChild(b);
    }
    s.title = 'Wi-Fi ' + pct + '%';
    return s;
  }

  // ======================================================================== guided setup
  // Find lights -> name them -> put them in rooms -> save a first scene. Offered once when the hub has no lights.
  var ROOM_IDEAS = ['Living room', 'Kitchen', 'Bedroom', 'Office', 'Hallway', 'Dining room', 'Outside'];
  function openSetup(step) {
    var box = $('modalBox'), f = el('div', 'setup');
    clear(box);
    box.appendChild(f);
    $('modal').className = 'modal';
    var STEPS = ['Find', 'Name', 'Rooms', 'Scene', 'Done'];
    f.appendChild(el('div', 'steps', 'Step ' + (STEPS.indexOf(step) + 1) + ' of 5 · ' + step));
    function actions(buttons) {
      var row = el('div', 'row actions');
      each(buttons, function (b) {
        var x = el('button', b[2] || '', b[0]);
        x.onclick = function () { b[1](x); };
        row.appendChild(x);
      });
      f.appendChild(row);
    }
    function skip() { store('setupDone', true); closeModal(); }
    if (step === 'Find') {
      f.appendChild(el('h3', null, 'Welcome to Aurora'));
      f.appendChild(el('p', 'lead', S.devices.length ? 'You have ' + plural(S.devices.length, 'light') + '. Scan again to find more, or carry on.' :
        "Let's find your WLED lights. Make sure they're switched on and on the same Wi-Fi as this " + (STANDALONE ? 'phone or tablet.' : 'hub.') +
        (STANDALONE ? ' Your browser will ask to allow access to devices on your local network: allow it.' : '')));
      var add = el('input');
      add.type = 'text';
      add.placeholder = 'Or type a light\'s address, e.g. 192.168.1.50';
      f.appendChild(add);
      var res = el('p', 'hint');
      f.appendChild(res);
      actions([['Scan my network', function (b) {
        b.disabled = true;
        b.textContent = 'Scanning… (up to a minute)';
        function done(r) {
          b.disabled = false;
          b.textContent = 'Scan again';
          if (r.error && /already running/.test(r.error)) {   // the hub scans by itself when it first starts
            res.textContent = 'The hub is already looking for lights…';
            var tries = 0, wait = setInterval(function () {
              refreshSoon();
              if (S.devices.length || ++tries > 15) { clearInterval(wait); if (S.devices.length) openSetup('Name'); else res.textContent = 'No lights found yet. Check they are on the same Wi-Fi, or type an address above.'; }
            }, 4000);
            return;
          }
          if (r.error) { res.textContent = r.error; return; }
          refreshSoon();
          res.textContent = r.found ? 'Found ' + plural(r.found.length, 'light') + '.' : 'Added.';
          setTimeout(function () { if (S.devices.length) openSetup('Name'); else res.textContent = 'No lights found yet. Check they\'re on the same Wi-Fi, or type an address above.'; }, 1500);
        }
        if (add.value.trim()) api('POST', '/api/devices/add', { host: add.value.trim() }, done);
        else api('POST', '/api/discover', { subnets: [] }, done);
      }, 'primary'], [S.devices.length ? 'Next' : 'Skip setup', function () { if (S.devices.length) openSetup('Name'); else skip(); }]]);
    } else if (step === 'Name') {
      f.appendChild(el('h3', null, 'Name your lights'));
      f.appendChild(el('p', 'hint', 'Names are saved on each light, so the WLED app shows them too.'));
      var inputs = [];
      each(orderedDevices(), function (d) {
        var row = el('div', 'srow'), inp = el('input');
        row.appendChild(el('div', 'lbl', d.host));
        inp.type = 'text';
        inp.value = d.name;
        row.appendChild(inp);
        f.appendChild(row);
        inputs.push([d, inp]);
      });
      actions([['Next', function () {
        each(inputs, function (p) {
          var n = p[1].value.trim();
          if (n && n !== p[0].name && p[0].online) post('/api/devices/rename', withPins({ id: p[0].id, name: n }), null);
        });
        openSetup('Rooms');
      }, 'primary'], ['Back', function () { openSetup('Find'); }]]);
    } else if (step === 'Rooms') {
      f.appendChild(el('h3', null, 'Which room is each light in?'));
      f.appendChild(el('p', 'hint', 'Lights in the same room are controlled together and get their own tile on the wall panel. Leave empty to skip.'));
      var list = el('datalist'), rooms = [];
      list.id = 'roomIdeas';
      each(S.groups.map(function (g) { return g.name; }).concat(ROOM_IDEAS), function (n) {
        if (rooms.indexOf(n) >= 0) return;
        rooms.push(n);
        var o = el('option');
        o.value = n;
        list.appendChild(o);
      });
      f.appendChild(list);
      var picks = [];
      each(orderedDevices(), function (d) {
        var row = el('div', 'srow'), inp = el('input'), cur = '';
        each(S.groups, function (g) { if (!cur && g.members.indexOf(d.id) >= 0) cur = g.name; });
        row.appendChild(el('div', 'lbl', d.name));
        inp.type = 'text';
        inp.value = cur;
        inp.placeholder = 'e.g. Living room';
        inp.setAttribute('list', 'roomIdeas');
        row.appendChild(inp);
        f.appendChild(row);
        picks.push([d.id, inp]);
      });
      actions([['Next', function () {
        var groups = S.groups.map(function (g) { return { id: g.id, name: g.name, members: g.members.slice(0) }; });
        each(picks, function (p) {
          var name = p[1].value.trim(), key = name.toLowerCase(), target = null;
          each(groups, function (g) {
            if (g.name.toLowerCase() === key) target = g;
            else if (name) g.members = g.members.filter(function (id) { return id !== p[0]; });   // one room per light here
          });
          if (!name) return;
          if (!target) { target = { id: '', name: name, members: [] }; groups.push(target); }
          if (target.members.indexOf(p[0]) < 0) target.members.push(p[0]);
        });
        saveGroups(groups);
        openSetup('Scene');
      }, 'primary'], ['Back', function () { openSetup('Name'); }]]);
    } else if (step === 'Scene') {
      f.appendChild(el('h3', null, 'Save your first scene'));
      f.appendChild(el('p', 'lead', 'A scene remembers what every light is doing and brings it back in one tap. ' +
        'Set the lights how you like them (you can close this, then run setup again), or save how they are right now.'));
      var nm = el('input');
      nm.type = 'text';
      nm.value = 'Everyday';
      f.appendChild(nm);
      actions([['Save scene', function () {
        var ids = onlineIds();
        if (!ids.length) return toast('No lights are online', true);
        post('/api/scenes/save', { name: nm.value.trim() || 'Everyday', targets: ids }, 'Scene saved', function () { loadScenes(); openSetup('Done'); });
      }, 'primary'], ['Skip', function () { openSetup('Done'); }]]);
    } else {
      f.appendChild(el('h3', null, "You're all set"));
      var tips = el('ul', 'tips');
      each(['Press and hold a light or room for quick controls.', 'Tap the star next to an effect or palette to make it a favourite.',
        'Undo appears after big changes, like a scene. Blackout brings the look back when you press it again.', 'Wall turns a mounted tablet into a simple home screen; the moon button sets night mode and the console finish. Keys 1 to 9 recall scenes, B is blackout.',
        'Run Guided setup again any time from the Devices tab.'], function (t) { tips.appendChild(el('li', null, t)); });
      f.appendChild(tips);
      actions([['Finish', function () { skip(); showTab('control'); }, 'primary']]);
    }
  }
  // Offer setup once, when the hub has no lights at all.
  function maybeOfferSetup() {
    if (S.setupOffered || load('setupDone', false) || WALL.on) return;
    S.setupOffered = true;
    if (!S.devices.length && $('modal').className.indexOf('hidden') >= 0) openSetup('Find');
  }

  // ======================================================================== this screen (kept per tablet/phone)
  var DISP = { finish: 'auto', night: 'off', from: '21:00', to: '07:00', idle: 0, calm: false, big: false, lastTouch: 0, isNight: false };
  function setBodyClass(cls, on) {
    var c = (' ' + document.body.className + ' ').replace(' ' + cls + ' ', ' ');
    document.body.className = (c + (on ? cls : '')).replace(/^\s+|\s+$/g, '').replace(/\s+/g, ' ');
  }
  function mins(hhmm) { var p = String(hhmm || '').split(':'); return (+p[0] || 0) * 60 + (+p[1] || 0); }
  function applyDisplay() {
    // Console finish: black, grey, or (auto) whatever this device's light / dark setting asks for.
    if (['black', 'grey', 'walnut', 'studio', 'neon', 'contrast'].indexOf(DISP.finish) >= 0) document.documentElement.setAttribute('data-finish', DISP.finish);
    else document.documentElement.removeAttribute('data-finish');
    setBodyClass('calm', DISP.calm);
    setBodyClass('big', DISP.big);
    var d = new Date(), m = d.getHours() * 60 + d.getMinutes(), a = mins(DISP.from), b = mins(DISP.to);
    DISP.isNight = DISP.night === 'on' || (DISP.night === 'auto' && (a <= b ? m >= a && m < b : m >= a || m < b));
    $('nightTint').className = 'night-tint' + (DISP.isNight ? '' : ' hidden');
  }
  function saveDisplay() {
    // theme is the classic design's colour theme (it shares these settings); kept so switching back doesn't lose it
    store('display', { finish: DISP.finish, theme: DISP.theme, night: DISP.night, from: DISP.from, to: DISP.to, idle: DISP.idle, calm: DISP.calm, big: DISP.big });
    applyDisplay();
  }
  // Back to the wall panel after a few untouched minutes (unless a dialog is open or you're typing).
  function idleCheck() {
    applyDisplay();
    if (!DISP.idle || WALL.on || $('modal').className.indexOf('hidden') < 0) return;
    var a = document.activeElement;
    if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
    if (now() - DISP.lastTouch > DISP.idle * 60000) openWall();
  }
  function openDisplay() {
    var box = $('modalBox');
    clear(box);
    var f = el('div', 'disp-form');
    f.appendChild(el('h3', null, 'This screen'));
    f.appendChild(el('p', 'hint', 'These settings are kept on this tablet or phone only.'));
    function seg(label, options, cur, fn) {
      f.appendChild(el('div', 'flabel', label));
      var row = el('div', 'seg-btns');
      each(options, function (o) {
        var b = el('button', o[0] === cur ? 'active' : '', o[1]);
        b.onclick = function () {
          each(row.children, function (x) { x.className = ''; });
          b.className = 'active';
          fn(o[0]);
        };
        row.appendChild(b);
      });
      f.appendChild(row);
      return row;
    }
    // Design: Classic | New (design.js). Switching opens the other design straight away and is remembered on this device.
    if (window.AuroraDesign) seg('Design', [['classic', 'Classic'], ['new', 'New']], window.AuroraDesign.here, function (v) { window.AuroraDesign.choose(v); });
    seg('Console finish', [['auto', 'Match this device'], ['black', 'Black'], ['grey', 'Grey'], ['walnut', 'Walnut'], ['studio', 'Studio blue'],
      ['neon', 'Neon'], ['contrast', 'High contrast']], DISP.finish || 'auto', function (v) {
      DISP.finish = v;
      saveDisplay();
    });
    seg('Night mode: dim, warm-red screen', [['off', 'Off'], ['auto', 'Scheduled'], ['on', 'On now']], DISP.night, function (v) {
      DISP.night = v;
      times.style.display = v === 'auto' ? '' : 'none';
      saveDisplay();
    });
    var times = el('div', 'times'), from = el('input'), to = el('input');
    from.type = to.type = 'time';
    from.value = DISP.from;
    to.value = DISP.to;
    from.onchange = function () { DISP.from = from.value || '21:00'; saveDisplay(); };
    to.onchange = function () { DISP.to = to.value || '07:00'; saveDisplay(); };
    times.appendChild(document.createTextNode('From'));
    times.appendChild(from);
    times.appendChild(document.createTextNode('to'));
    times.appendChild(to);
    times.style.display = DISP.night === 'auto' ? '' : 'none';
    f.appendChild(times);
    seg('Go back to the wall panel when untouched for', [[0, 'Never'], [2, '2 min'], [5, '5 min'], [10, '10 min']], DISP.idle, function (v) {
      DISP.idle = v;
      DISP.lastTouch = now();
      saveDisplay();
    });
    function check(label, key) {
      var l = el('label', 'check'), cb = el('input');
      cb.type = 'checkbox';
      cb.checked = DISP[key];
      cb.onchange = function () { DISP[key] = cb.checked; saveDisplay(); };
      l.appendChild(cb);
      l.appendChild(document.createTextNode(' ' + label));
      f.appendChild(l);
    }
    check('Reduce motion: still light strips, no moving background (lighter on old tablets)', 'calm');
    check('Large text', 'big');
    var done = el('button', 'primary', 'Done');
    done.style.marginTop = '16px';
    done.onclick = closeModal;
    f.appendChild(done);
    box.appendChild(f);
    $('modal').className = 'modal';
  }
  function initDisplay() {
    var s = load('display', null);
    if (s) for (var k in s) DISP[k] = s[k];
    DISP.lastTouch = now();
    function touched() { DISP.lastTouch = now(); }
    document.addEventListener('touchstart', touched, true);
    document.addEventListener('mousedown', touched, true);
    document.addEventListener('keydown', touched, true);
    on('displayBtn', 'click', openDisplay);
    applyDisplay();
    setInterval(idleCheck, 15000);
  }

  // ======================================================================== wall-panel mode
  // A simple home screen for a wall-mounted tablet: time, big All on / All off, scene buttons and one tile per room (group).
  // It dims after a minute without a touch; the first touch only wakes it, so it can't switch anything by accident.
  var WALL = { on: false, last: 0, dim: false, timer: null, swallow: false, sig: '', rooms: [] };
  function openWall() {
    WALL.on = true;
    store('wall', true);
    WALL.sig = '';
    $('wall').className = 'wall';
    wallWake();
    renderWall();
    clearInterval(WALL.timer);
    WALL.timer = setInterval(wallTick, 5000);
  }
  function closeWall() {
    WALL.on = false;
    store('wall', false);
    clearInterval(WALL.timer);
    $('wall').className = 'wall hidden';
  }
  function wallWake() {
    WALL.last = now();
    if (!WALL.dim) return false;
    WALL.dim = false;
    $('wall').className = 'wall';
    return true;
  }
  function wallTick() {
    if (!WALL.on) return;
    renderWallClock();
    if (!WALL.dim && now() - WALL.last > 60000) { WALL.dim = true; $('wall').className = 'wall dim'; }
  }
  function renderWallClock() {
    var d = new Date(), c = $('wallClock'), s = $('wallSub'), h = d.getHours(), lit = 0, online = 0;
    if (!c) return;
    each(S.devices, function (x) { if (x.online) { online++; if (x.state && x.state.on) lit++; } });
    c.textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    $('wallHello').textContent = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    s.textContent = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' +
      (lit ? plural(lit, 'light') + ' on' : 'all lights off');
    var pOn = $('wallAllOn'), pOff = $('wallAllOff');
    if (pOn) {
      pOn.querySelector('.psub').textContent = !S.devices.length ? '' : !online ? 'no lights online' : lit === online ? 'everything is on' : plural(online - lit, 'light') + ' off';
      pOff.querySelector('.psub').textContent = BO.undo ? 'press to bring the look back' : !S.devices.length ? '' : !online ? 'no lights online' : !lit ? 'everything is off' : plural(lit, 'light') + ' on';
    }
  }
  // Rooms are your groups (empty ones skipped); every device that isn't in a group gets a tile of its own.
  function wallRooms() {
    var rooms = [], grouped = {};
    each(S.groups, function (g) {
      var ids = orderedDevices().filter(function (d) { return g.members.indexOf(d.id) >= 0; }).map(function (d) { return d.id; });
      if (!ids.length) return;
      each(ids, function (id) { grouped[id] = true; });
      rooms.push({ name: g.name, ids: ids });
    });
    each(orderedDevices(), function (d) { if (!grouped[d.id]) rooms.push({ name: d.name, ids: [d.id] }); });
    return rooms;
  }
  // Which lights are online / lit, their average brightness and the colour of the first lit one.
  function roomState(room) {
    var online = [], lit = 0, bri = 0, color = null, shown = null, looks = [];
    each(room.ids, function (id) {
      var d = S.byId[id];
      if (!d || !d.online) return;
      online.push(id);
      if (!shown) shown = d;
      var st = d.state || {};
      if (!st.on) return;
      if (!lit) shown = d;
      looks.push(deviceLook(d));
      lit++;
      bri += st.bri || 0;
      if (!color) {
        var seg = mainSeg(st) || {}, c = seg.col && seg.col[0];
        color = c && (c[0] || c[1] || c[2]) ? [c[0], c[1], c[2]] : c && c[3] ? [255, 241, 214] : [242, 193, 74];
      }
    });
    bri = lit ? Math.round(bri / lit) : 0;
    var sub = !online.length ? 'offline' : !lit ? 'off' : (room.ids.length === 1 ? 'on' : lit + ' of ' + online.length + ' on') + ' · ' + pct(bri);
    var mixed = false;
    each(looks, function (l) { if (!sameLook(l, looks[0])) mixed = true; });
    return { online: online, lit: lit, sub: sub, bri: bri, color: color, dev: shown, mixed: mixed };
  }
  var WALL_ICON = {
    on: '<circle cx="12" cy="12" r="4.5"/><path d="M12 1.5v3M12 19.5v3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M1.5 12h3M19.5 12h3M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/>',
    off: '<path d="M12 3v8"/><path d="M6.3 7.5a8 8 0 1 0 11.4 0"/>',
    scene: '<path d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z"/><path d="M19 14l.9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9z"/>',
    bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.6 1 2.5h6c0-.9.2-1.7 1-2.5A6 6 0 0 0 12 3z"/>',
    room: '<path d="M3 11l9-7 9 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5h4v5"/>'
  };
  function wallIcon(name, cls) {
    var s = el('span', cls || 'wicon');
    s.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + WALL_ICON[name] + '</svg>';
    return s;
  }
  function wallLabel(icon, text) {
    var l = el('div', 'wall-label');
    l.appendChild(wallIcon(icon));
    l.appendChild(document.createTextNode(text));
    return l;
  }
  function rgbaOf(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function wallPower(on) {
    var b = el('button', 'wall-pbtn ' + (on ? 'on' : 'off')), t = el('span', 'ptxt');
    b.id = on ? 'wallAllOn' : 'wallAllOff';
    b.appendChild(wallIcon(on ? 'on' : 'off'));
    t.appendChild(el('span', 'ptext', on ? 'All on' : 'Blackout'));
    t.appendChild(el('span', 'psub'));
    b.appendChild(t);
    b.onclick = function () { if (on) send({ on: true }, 'All on', onlineIds()); else blackout(); };
    return b;
  }
  function renderWall() {
    if (!WALL.on) return;
    var rooms = wallRooms(), sig = JSON.stringify([S.scenes.map(function (s) { return [s.id, s.name, s.colors]; }), rooms]);
    if (sig !== WALL.sig) {
      WALL.sig = sig;
      WALL.rooms = rooms;
      var w = $('wall');
      clear(w);
      var top = el('div', 'wall-top'), when = el('div', 'wall-when');
      each([['wall-hello', 'wallHello'], ['wall-clock', 'wallClock'], ['wall-sub', 'wallSub']], function (p) {
        var x = el('div', p[0]);
        x.id = p[1];
        when.appendChild(x);
      });
      top.appendChild(when);
      var brand = el('div', 'wall-brand brand');
      brand.appendChild(el('span', 'logo', 'Aurora'));
      top.appendChild(brand);
      var exit = el('button', 'wall-exit', 'Full app');
      exit.onclick = closeWall;
      top.appendChild(exit);
      w.appendChild(top);
      var power = el('div', 'wall-power');
      power.appendChild(wallPower(true));
      power.appendChild(wallPower(false));
      w.appendChild(power);
      if (S.scenes.length) {
        w.appendChild(wallLabel('scene', 'Scenes'));
        var scenes = el('div', 'wall-grid');
        each(S.scenes.slice(0, 8), function (s) {
          var b = el('button', 'wall-tile wall-scene'), bar = el('span', 'sbar'), cols = s.colors || [];
          b.appendChild(wallIcon('scene'));
          b.appendChild(el('span', 'sname', s.name));
          b.appendChild(bar);
          if (cols.length) {
            var css = cols.map(function (c) { return 'rgb(' + c.join(',') + ')'; });
            bar.style.background = css[0];
            bar.style.background = 'linear-gradient(90deg, ' + (css.length > 1 ? css.join(', ') : css[0] + ', ' + css[0]) + ')';
          }
          b.onclick = function () {
            b.className = 'wall-tile wall-scene busy';
            post('/api/scenes/apply', { id: s.id }, s.name, function () { b.className = 'wall-tile wall-scene'; });
          };
          scenes.appendChild(b);
        });
        w.appendChild(scenes);
      }
      if (rooms.length) w.appendChild(wallLabel('room', 'Rooms and lights'));
      var grid = el('div', 'wall-grid');
      each(rooms, function (room, i) {
        var b = el('button', 'wall-tile wall-room'), txt = el('span', 'rtext'), lookLine = el('span', 'rlook');
        b.setAttribute('data-room', i);
        b.appendChild(wallIcon('bulb', 'orb'));
        txt.appendChild(document.createTextNode(room.name));
        txt.appendChild(el('span', 'sub'));
        lookLine.appendChild(el('span', 'dots'));
        lookLine.appendChild(el('span', 'ltext'));
        txt.appendChild(lookLine);
        b.appendChild(txt);
        b.appendChild(el('canvas', 'leds'));
        b.onclick = function () {
          var st = roomState(room);
          if (!st.online.length) return toast(room.name + ' is offline', true);
          send({ on: !st.lit }, null, st.online);
        };
        grid.appendChild(b);
      });
      w.appendChild(grid);
      var note = $('agbar').querySelector('.ag-bar-note');
      w.appendChild(el('div', 'wall-foot', 'Dims after 1 minute · tap to wake' + (note ? ' · ' + note.textContent : '')));
    }
    each(document.querySelectorAll('#wall .wall-room'), function (b) {
      var st = roomState(WALL.rooms[+b.getAttribute('data-room')]), c = st.color, orb = b.querySelector('.orb'), cv = b.querySelector('canvas.leds');
      var lk = cv._look = st.dev ? deviceLook(st.dev) : null, text = lookText(lk);
      b.querySelector('.ltext').textContent = text ? text + (st.mixed ? ' · mixed' : '') : '';
      lookDots(b.querySelector('.rlook .dots'), lk ? lk.col : null);
      cv.style.visibility = lk ? '' : 'hidden';
      b.className = 'wall-tile wall-room' + (st.lit ? ' on' : '') + (st.online.length ? '' : ' offline');
      b.querySelector('.sub').textContent = st.sub;
      orb.style.background = c ? 'rgb(' + c.join(',') + ')' : '';
      orb.style.boxShadow = c ? '0 0 18px ' + rgbaOf(c, 0.6) : '';
    });
    renderWallClock();
  }
  function initWall() {
    on('wallBtn', 'click', openWall);
    var w = $('wall');
    function touch() { if (wallWake()) WALL.swallow = true; }   // a touch on a dimmed screen only wakes it
    w.addEventListener('touchstart', touch, true);
    w.addEventListener('mousedown', touch, true);
    w.addEventListener('click', function (e) {
      if (!WALL.swallow) return;
      WALL.swallow = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);
    longPress(w, function (t) { return closest(t, 'wall-room'); }, function (b) {
      var room = WALL.rooms[+b.getAttribute('data-room')];
      if (room) openQuick(room.ids, room.name);
    });
    if (load('wall', false) || /[?&]wall=1/.test(location.search)) openWall();
  }

  // ======================================================================== blackout and hot keys
  // Blackout: every light off in one press. The key stays latched (its LED blinks) and the next press brings back exactly
  // what was on, through the hub's undo; if something else changed in between, the lights that were on come back on.
  var BO = { undo: null, wasOn: [], at: 0 };
  function setBlackout(undoId, wasOn) {
    BO.undo = undoId;
    BO.wasOn = wasOn || [];
    BO.at = now();
    var b = $('allOff');
    clear(b);
    b.appendChild(document.createTextNode('Blackout'));
    if (undoId) b.appendChild(el('span', 'psub', 'press to restore'));
    b.setAttribute('aria-pressed', undoId ? 'true' : 'false');
    if (WALL.on) renderWallClock();
  }
  function blackout() {
    if (BO.undo) return restoreLook();
    var ids = onlineIds();
    if (!ids.length) return toast('No lights are online', true);
    var wasOn = ids.filter(function (id) { var st = S.byId[id] && S.byId[id].state; return st && st.on; });
    S.busyUntil = now() + 2500;
    S.liveScene = null;
    store('liveScene', null);
    renderSceneStrip();
    api('POST', '/api/state', { targets: ids, state: { on: false } }, function (r) {
      report(r);
      applyStates(r);
      refreshSoon();
      if (r.error) return;
      if (!wasOn.length) return toast('Everything was already off');
      setBlackout(r.undo || 'none', wasOn);
      toast('Blackout. Press Blackout again to bring the look back.');
    });
  }
  function restoreLook() {
    var id = BO.undo, wasOn = BO.wasOn.filter(function (i) { return S.byId[i] && S.byId[i].online; });
    setBlackout(null);
    function lightsOn() { if (wasOn.length) send({ on: true }, 'Lights back on', wasOn); }
    if (!id || id === 'none') return lightsOn();
    api('POST', '/api/undo', { id: id }, function (r) {
      if (r.error) return lightsOn();
      applyStates(r);
      refreshSoon();
      toast('Look restored');
    });
  }
  // A light that came back on by any other route ends the blackout.
  function checkBlackout() {
    if (!BO.undo || now() - BO.at < 4000) return;
    if (S.devices.some(function (d) { return d.online && d.state && d.state.on; })) setBlackout(null);
  }
  // Keys for a live show: 1 to 9 recall scene memories, B is blackout and Esc closes a dialog.
  function initKeys() {
    document.addEventListener('keydown', function (e) {
      var k = e.keyCode, t = e.target || {}, tag = t.tagName || '';
      var modalOpen = $('modal').className.indexOf('hidden') < 0, ov = document.querySelector('.ov');
      if (k === 27) {
        if (ov) { var x = ov.querySelector('.ov-x'); if (x) x.click(); }
        else if (modalOpen) closeModal();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || modalOpen || ov) return;
      if (/INPUT|TEXTAREA|SELECT/.test(tag) || t.isContentEditable) return;
      var n = k >= 49 && k <= 57 ? k - 48 : k >= 97 && k <= 105 ? k - 96 : 0;
      if (n) {
        e.preventDefault();
        if (S.scenes[n - 1]) fireScene(S.scenes[n - 1]);
        else toast('Memory ' + n + ' is empty: save a scene first', true);
      } else if (k === 66) {
        e.preventDefault();
        blackout();
      }
    }, false);
  }

  // ======================================================================== shell
  var MANAGE_TABS = ['sync', 'settings', 'update', 'automate', 'health'];
  function showTab(name) {
    if (name === 'manage') name = load('manageTab', 'sync');   // Manage reopens whichever of its pages you used last
    if (!document.getElementById('tab-' + name)) name = 'control';
    S.tab = name;
    var manage = MANAGE_TABS.indexOf(name) >= 0;
    if (manage) store('manageTab', name);
    each(document.querySelectorAll('#tabs button'), function (b) {
      var t = b.getAttribute('data-tab');
      b.className = t === name || (t === 'manage' && manage) ? 'active' : '';
    });
    each(document.querySelectorAll('.manage-nav button'), function (b) {
      b.className = b.getAttribute('data-tab') === name ? 'active' : '';
    });
    each(document.querySelectorAll('.tab'), function (s) {
      s.className = 'tab' + (s.id === 'tab-' + name ? ' active' : '');
    });
    renderSelInfo();
    if (name === 'control') loadScenes();
    if (name === 'sync') fillDevSelects();
    if (name === 'settings') { fillDevSelects(); showSettingsSub(setSub); }
    if (name === 'update') { loadFirmware(); loadOtaLocks(); }
    if (name === 'devices') renderDevicesTab();
    if (name === 'about') loadAbout();
    if (name === 'feedback') loadReports();
    if (window.Aurora && window.Aurora.onTab) window.Aurora.onTab(name);   // screens in more.js
    // The About tab has its own full Silverlight DevTech footer; every other tab shows the bottom copyright bar.
    setBodyClass('no-agbar', name === 'about');
    store('tab', name);
  }

  // Copyright years in the Silverlight DevTech footers: "2026", or "2026–<this year>" from 2027 on.
  function brandYears() {
    var y = new Date().getFullYear(), text = y > 2026 ? '2026–' + y : '2026';
    var els = document.querySelectorAll('.ag-year');
    for (var i = 0; i < els.length; i++) els[i].textContent = text;
  }

  function init() {
    brandYears();
    S.selMode = load('selMode', 'all');
    S.sel = load('sel', {});
    installTapGuard();

    // Tabs (header / side rail) and the Manage sub-tabs; icons inside the buttons are part of the tap target.
    function tabClick(e) {
      var b = e.target;
      while (b && b !== document && !(b.getAttribute && b.getAttribute('data-tab'))) b = b.parentNode;
      if (b && b !== document) showTab(b.getAttribute('data-tab'));
    }
    $('tabs').addEventListener('click', tabClick, false);
    each(document.querySelectorAll('.manage-nav'), function (n) { n.addEventListener('click', tabClick, false); });
    on('allOn', 'click', function () { send({ on: true }, 'All on', onlineIds()); });
    on('allOff', 'click', blackout);
    initKeys();
    on('fullscreen', 'click', function () {
      var d = document.documentElement;
      var fn = d.requestFullscreen || d.webkitRequestFullscreen || d.webkitRequestFullScreen || d.mozRequestFullScreen || d.msRequestFullscreen;
      if (fn) fn.call(d); else toast('Use "Add to Home screen" for a full-screen app', true);
    });

    initControlTab();
    initScenesTab();
    initSyncTab();
    initSettingsTab();
    initUpdateTab();
    initDevicesTab();
    initAboutTab();
    initWall();
    initDisplay();
    loadPrefs(function () { renderRecentColors(); renderList(); renderGrid(); S.scenes = byPref(S.scenes, 'sceneOrder'); renderSceneStrip(); });
    each(document.querySelectorAll('.pinsBtn'), function (b) { b.addEventListener('click', openPinsDialog, false); });
    updatePinButtons();
    var tab = load('tab', 'control');
    showTab(document.getElementById('tab-' + tab) ? tab : 'control');
    poll();
  }

  // For the extra screens in more.js.
  window.Aurora = {
    $: $, el: el, clear: clear, each: each, on: on, api: api, toast: toast, plural: plural, S: S, sliders: sliders,
    makeSlider: makeSlider, icon: icon, isWled: isWled, refreshSoon: refreshSoon, showTab: showTab, STANDALONE: STANDALONE,
    targets: targets, onlineIds: onlineIds, refDevice: refDevice, deviceLook: deviceLook, drawLeds: drawLeds, fxInfo: fxInfo, send: send,
    setSelMode: setSelMode, isFav: isFav,
    setKiosk: function (ids) { KIOSK = ids; window.Aurora.kiosk = ids; renderGrid(); }
  };
  init();
})();
