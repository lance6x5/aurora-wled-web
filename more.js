/* R²z Aurora WLED · © 2026 Silverlight DevTech. All rights reserved. */
/* Extra screens built on app.js (window.Aurora): pixel sync, schedules & presence, light health.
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

  // ======================================================================== schedules & presence
  var DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var WHEN = [['time', 'At a time'], ['sunrise', 'At sunrise'], ['sunset', 'At sunset'], ['arrive', 'When someone gets home'], ['leave', 'When everyone has left']];
  var ACTS = [['on', 'Turn on'], ['off', 'Turn off'], ['scene', 'Scene'], ['preset', 'Preset'], ['fade', 'Wake-up fade'], ['show', 'Pixel sync effect']];
  var AU = { st: null, edit: null, scenes: [], effects: [] };

  function opt(sel, v, label) { var o = el('option', null, label); o.value = v; sel.appendChild(o); return o; }
  function daysText(d) {
    d = d && d.length ? d : [0, 1, 2, 3, 4, 5, 6];
    if (d.length === 7) return 'Every day';
    if (d.join() === '0,1,2,3,4') return 'Weekdays';
    if (d.join() === '5,6') return 'Weekends';
    return d.map(function (i) { return DAYS[i]; }).join(' ');
  }
  function whenText(s) {
    if (s.at === 'arrive') return 'when someone gets home';
    if (s.at === 'leave') return 'when everyone has left';
    if (s.at === 'sunrise' || s.at === 'sunset') {
      var o = +s.offset || 0;
      return (o ? Math.abs(o) + ' min ' + (o < 0 ? 'before ' : 'after ') : 'at ') + s.at;
    }
    return 'at ' + s.at;
  }
  function actText(a) {
    a = a || {};
    if (a.type === 'off') return 'Turn off';
    if (a.type === 'scene') { var sc = AU.scenes.filter(function (x) { return x.id === a.scene; })[0]; return 'Scene ' + (sc ? sc.name : '?'); }
    if (a.type === 'preset') return 'Preset "' + (a.preset || '') + '"';
    if (a.type === 'fade') return 'Wake-up fade over ' + (a.minutes || 20) + ' min';
    if (a.type === 'show') return 'Pixel sync: ' + ((a.show || {}).effect || 'Rainbow');
    return 'Turn on' + (a.bri ? ' at ' + Math.round(a.bri / 2.55) + '%' : '');
  }
  function lightsText(t) { return t && t.length ? A.plural(t.length, 'light') : 'all lights'; }

  function loadAuto(done) {
    api('GET', '/api/automation', null, function (r) {
      if (r.error) return;
      AU.st = r;
      renderAuto();
      renderNext();
      if (done) done();
    });
    api('GET', '/api/scenes', null, function (r) { if (!r.error) AU.scenes = r.scenes || []; });
    api('GET', '/api/show', null, function (r) { if (!r.error) AU.effects = r.effects || []; });
  }
  function saveAuto(body, msg) {
    api('POST', '/api/automation', body, function (r) {
      if (r.error) return toast(r.error, true);
      AU.st = r;
      renderAuto();
      renderNext();
      if (msg) toast(msg);
    });
  }

  function renderAuto() {
    var st = AU.st, box = $('schedList');
    if (!st || !box) return;
    A.clear(box);
    if (!st.schedules.length) box.appendChild(el('p', 'hint', 'No schedules yet. Tap New schedule to add one, e.g. lights on at sunset, off at 23:00, or a wake-up fade.'));
    each(st.schedules, function (s, i) {
      var row = el('div', 'sched' + (s.enabled ? '' : ' off')), tog = el('input');
      tog.type = 'checkbox';
      tog.checked = s.enabled;
      tog.title = 'On / off';
      tog.onchange = function () { var all = st.schedules.slice(0), c = JSON.parse(JSON.stringify(s)); c.enabled = tog.checked; all[i] = c; saveAuto({ schedules: all }); };
      row.appendChild(tog);
      var txt = el('div', 'sched-text');
      txt.appendChild(el('b', null, s.name || actText(s.action)));
      txt.appendChild(el('span', null, daysText(s.days) + ' ' + whenText(s) + ' · ' + actText(s.action) + ' · ' + lightsText(s.targets)));
      row.appendChild(txt);
      var run = el('button', null, 'Run now'), ed = el('button', null, 'Edit'), del = el('button', 'danger', '✕');
      run.onclick = function () {
        api('POST', '/api/automation/run', { id: s.id }, function (r) { if (r.error) return toast(r.error, true); AU.st = r; renderNext(); toast('Ran ' + (s.name || actText(s.action))); A.refreshSoon(); });
      };
      ed.onclick = function () { editSched(s); };
      del.onclick = function () {
        if (!confirm('Delete this schedule?')) return;
        saveAuto({ schedules: st.schedules.filter(function (x) { return x.id !== s.id; }) }, 'Schedule deleted');
      };
      row.appendChild(run); row.appendChild(ed); row.appendChild(del);
      box.appendChild(row);
    });
    var loc = st.location;
    $('autoLat').value = loc ? loc.lat : '';
    $('autoLon').value = loc ? loc.lon : '';
    $('autoSun').textContent = st.sun ? 'Today: sunrise ' + st.sun.sunrise + ', sunset ' + st.sun.sunset + (loc && loc.name ? ' (' + loc.name + ')' : '') :
      'Set the location so sunrise and sunset schedules know when to run.';
    var pb = $('phoneList');
    A.clear(pb);
    each(st.phones || [], function (p, i) {
      var row = el('div', 'sched');
      row.appendChild(el('span', 'dot ' + (p.home ? 'on' : 'off')));
      var t = el('div', 'sched-text');
      t.appendChild(el('b', null, p.name));
      t.appendChild(el('span', null, p.ip + ' · ' + (p.home ? 'home' : 'away')));
      row.appendChild(t);
      var del = el('button', 'danger', '✕');
      del.onclick = function () { saveAuto({ phones: st.phones.filter(function (x, k) { return k !== i; }) }); };
      row.appendChild(del);
      pb.appendChild(row);
    });
    $('autoClock').textContent = 'Hub clock ' + st.clock;
  }

  // Control tab: the next thing that will happen, and a way to stop a wake-up fade.
  function renderNext() {
    var box = $('nextEvent'), st = AU.st;
    if (!box || !st) return;
    A.clear(box);
    if (st.fading && st.fading.length) {
      box.appendChild(el('span', null, '🌅 Wake-up fade running'));
      var stop = el('button', 'toast-act', 'Stop');
      stop.onclick = function () { api('POST', '/api/automation/stopfade', {}, function (r) { if (!r.error) { AU.st = r; renderNext(); } }); };
      box.appendChild(stop);
    } else if (st.next && st.next.length) {
      var n = st.next[0], d = new Date(n.ts * 1000), today = new Date();
      var tomorrow = new Date(today.getTime() + 86400000);
      var day = d.toDateString() === today.toDateString() ? 'today' : d.toDateString() === tomorrow.toDateString() ? 'tomorrow' : DAYS[(d.getDay() + 6) % 7];
      box.appendChild(el('span', null, '⏰ Next: ' + n.name + ' · ' + day + ' ' + n.at.slice(11)));
      var go = el('button', 'toast-act', 'Schedules');
      go.onclick = function () { A.showTab('automate'); };
      box.appendChild(go);
    }
    box.className = 'next-event' + (box.firstChild ? '' : ' hidden');
  }

  function editSched(s) {
    var box = $('schedEdit');
    AU.edit = s = JSON.parse(JSON.stringify(s || { name: '', enabled: true, at: '18:00', offset: 0, days: [0, 1, 2, 3, 4, 5, 6], action: { type: 'on', bri: 200 }, targets: [] }));
    A.clear(box);
    box.className = 'panel sched-edit';
    box.appendChild(el('h3', null, s.id ? 'Edit schedule' : 'New schedule'));
    var name = el('input');
    name.placeholder = 'Name (optional), e.g. Evening';
    name.value = s.name;
    box.appendChild(name);

    var r1 = el('div', 'row'), when = el('select'), tm = el('input'), off = el('input');
    each(WHEN, function (w) { opt(when, w[0], w[1]); });
    when.value = /^\d/.test(s.at) ? 'time' : s.at;
    tm.type = 'time';
    tm.value = /^\d/.test(s.at) ? (s.at.length === 4 ? '0' + s.at : s.at) : '18:00';
    off.type = 'number';
    off.placeholder = 'Minutes before (-) / after (+)';
    off.value = s.offset || '';
    r1.appendChild(when); r1.appendChild(tm); r1.appendChild(off);
    box.appendChild(r1);
    function showWhen() {
      tm.style.display = when.value === 'time' ? '' : 'none';
      off.style.display = when.value === 'sunrise' || when.value === 'sunset' ? '' : 'none';
    }
    when.onchange = showWhen;
    showWhen();

    var dr = el('div', 'seg-btns days');
    var days = s.days && s.days.length ? s.days.slice(0) : [0, 1, 2, 3, 4, 5, 6];
    each(DAYS, function (d, i) {
      var b = el('button', days.indexOf(i) >= 0 ? 'active' : '', d);
      b.onclick = function () {
        var k = days.indexOf(i);
        if (k >= 0) days.splice(k, 1); else days.push(i);
        b.className = days.indexOf(i) >= 0 ? 'active' : '';
      };
      dr.appendChild(b);
    });
    box.appendChild(dr);

    var r2 = el('div', 'row'), act = el('select'), params = el('div', 'row');
    each(ACTS, function (a) { opt(act, a[0], a[1]); });
    act.value = s.action.type;
    r2.appendChild(act);
    box.appendChild(r2);
    box.appendChild(params);
    var p = {};
    function field(key, make, cap) {
      p[key] = make();
      var w = el('label', 'fld');
      if (cap) w.appendChild(el('small', null, cap));
      w.appendChild(p[key]);
      params.appendChild(w);
      return p[key];
    }
    function showAct() {
      A.clear(params);
      p = {};
      var a = s.action, t = act.value;
      if (t === 'on' || t === 'fade') {
        field('bri', function () { var i = el('input'); i.type = 'number'; i.min = 1; i.max = 100; i.placeholder = 'Brightness %'; i.value = a.bri ? Math.round(a.bri / 2.55) : (t === 'fade' ? 80 : ''); return i; }, 'Brightness %');
        field('color', function () { var i = el('input'); i.type = 'color'; i.value = a.color ? '#' + a.color.map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('') : '#ff9329'; return i; }, 'Colour');
        if (t === 'on') {
          field('useColor', function () {
            var l = el('label'), c = el('input');
            c.type = 'checkbox'; c.checked = !!a.color; l.appendChild(c); l.appendChild(document.createTextNode(' set this colour')); l.box = c; return l;
          });
        }
      }
      if (t === 'fade') field('minutes', function () { var i = el('input'); i.type = 'number'; i.min = 1; i.max = 120; i.placeholder = 'Minutes'; i.value = a.minutes || 20; return i; }, 'Over how many minutes');
      if (t === 'scene') field('scene', function () { var sel = el('select'); each(AU.scenes, function (x) { opt(sel, x.id, x.name); }); if (a.scene) sel.value = a.scene; return sel; }, 'Scene');
      if (t === 'preset') field('preset', function () { var i = el('input'); i.placeholder = 'Preset name, e.g. Party'; i.value = a.preset || ''; return i; }, 'Preset');
      if (t === 'show') field('effect', function () { var sel = el('select'); each(AU.effects, function (x) { opt(sel, x, x); }); sel.value = (a.show || {}).effect || 'Rainbow'; return sel; }, 'Effect');
      if (t === 'scene' && !AU.scenes.length) params.appendChild(el('span', 'hint', 'Save a scene first (Control tab).'));
    }
    act.onchange = showAct;
    showAct();

    box.appendChild(el('div', 'slider-label', 'Lights (none ticked = all)'));
    var tg = el('div', 'show-targets'), picked = (s.targets || []).slice(0);
    each(A.S.devices, function (d) {
      var l = el('label', 'show-target'), c = el('input');
      c.type = 'checkbox';
      c.checked = picked.indexOf(d.id) >= 0;
      c.onchange = function () { var k = picked.indexOf(d.id); if (c.checked && k < 0) picked.push(d.id); if (!c.checked && k >= 0) picked.splice(k, 1); };
      l.appendChild(c);
      l.appendChild(document.createTextNode(' ' + d.name));
      tg.appendChild(l);
    });
    box.appendChild(tg);

    var r3 = el('div', 'row'), save = el('button', 'primary', 'Save'), cancel = el('button', null, 'Cancel');
    cancel.onclick = function () { box.className = 'panel sched-edit hidden'; };
    save.onclick = function () {
      var t = act.value, a = { type: t };
      if (p.bri && p.bri.value) a.bri = Math.max(1, Math.min(255, Math.round(+p.bri.value * 2.55)));
      if (p.color && (t === 'fade' || (p.useColor && p.useColor.box.checked))) a.color = [1, 3, 5].map(function (k) { return parseInt(p.color.value.substr(k, 2), 16); });
      if (p.minutes) a.minutes = +p.minutes.value || 20;
      if (p.scene) { if (!p.scene.value) return toast('Choose a scene', true); a.scene = p.scene.value; }
      if (p.preset) { if (!p.preset.value.trim()) return toast('Type the preset name', true); a.preset = p.preset.value.trim(); }
      if (p.effect) a.show = { effect: p.effect.value, layout: 'each', speed: 128, intensity: 128, bri: 200, colors: [[255, 0, 0], [0, 0, 255], [0, 255, 0]] };
      if (!days.length) return toast('Pick at least one day', true);
      var out = { id: s.id, name: name.value.trim(), enabled: s.enabled !== false, at: when.value === 'time' ? tm.value : when.value,
        offset: +off.value || 0, days: days.sort(), action: a, targets: picked, last: s.last };
      if (when.value === 'time' && !/^\d\d?:\d\d$/.test(out.at)) return toast('Choose a time', true);
      if ((out.at === 'sunrise' || out.at === 'sunset') && !(AU.st.location)) toast('Set the location below so sunrise and sunset are known', true);
      var all = AU.st.schedules.slice(0), k = -1;
      each(all, function (x, i) { if (x.id === s.id) k = i; });
      if (k >= 0) all[k] = out; else all.push(out);
      saveAuto({ schedules: all }, 'Schedule saved');
      box.className = 'panel sched-edit hidden';
    };
    r3.appendChild(save); r3.appendChild(cancel);
    box.appendChild(r3);
    box.scrollIntoView();
  }

  function initAuto() {
    if (!$('tab-automate')) return;
    if (A.STANDALONE) return;
    $('schedNew').onclick = function () { editSched(null); };
    $('autoSaveLoc').onclick = function () {
      var lat = $('autoLat').value.trim(), lon = $('autoLon').value.trim();
      saveAuto({ location: lat && lon ? { lat: +lat, lon: +lon } : null }, 'Location saved');
    };
    $('autoFindLoc').onclick = function () {
      var b = $('autoFindLoc');
      function use(lat, lon, nm) { $('autoLat').value = lat; $('autoLon').value = lon; saveAuto({ location: { lat: lat, lon: lon, name: nm || '' } }, 'Location saved' + (nm ? ': ' + nm : '')); }
      if (navigator.geolocation && window.isSecureContext) {
        return navigator.geolocation.getCurrentPosition(function (pos) { use(+pos.coords.latitude.toFixed(3), +pos.coords.longitude.toFixed(3)); },
          function () { toast('This device wouldn\'t share its location; type it instead', true); }, { timeout: 15000 });
      }
      b.disabled = true;
      api('POST', '/api/automation/locate', {}, function (r) {
        b.disabled = false;
        if (r.error) return toast(r.error, true);
        use(r.location.lat, r.location.lon, r.location.name);
      });
    };
    $('phoneAdd').onclick = function () {
      var ip = $('phoneIp').value.trim(), nm = $('phoneName').value.trim();
      if (!ip) return toast('Type the phone\'s IP address', true);
      saveAuto({ phones: (AU.st.phones || []).map(function (p) { return { name: p.name, ip: p.ip }; }).concat([{ name: nm || ip, ip: ip }]) }, 'Phone added');
      $('phoneIp').value = $('phoneName').value = '';
    };
    loadAuto();
    setInterval(function () { loadAuto(); }, 60000);
  }

  // ======================================================================== health
  function spark(cv, hist) {
    var c = cv.getContext('2d'), w = cv.width, h = cv.height;
    c.clearRect(0, 0, w, h);
    if (!hist.length) return;
    var t0 = Date.now() / 1000 - 86400;
    c.strokeStyle = '#6fd3ff';
    c.lineWidth = 1.5;
    c.beginPath();
    var started = false;
    each(hist, function (p) {
      var x = (p[0] - t0) / 86400 * w;
      if (!p[2]) {   // offline: a red tick
        c.stroke();
        c.fillStyle = '#ff5a6a';
        c.fillRect(x - 1, 0, 2, h);
        c.beginPath();
        started = false;
        return;
      }
      if (p[1] === null || p[1] === undefined) return;
      var y = h - 2 - (p[1] / 100) * (h - 4);
      if (started) c.lineTo(x, y); else { c.moveTo(x, y); started = true; }
    });
    c.stroke();
  }
  function upText(s) {
    if (s === null || s === undefined) return '—';
    if (s < 3600) return Math.round(s / 60) + ' min';
    if (s < 86400 * 2) return Math.round(s / 3600) + ' h';
    return Math.round(s / 86400) + ' days';
  }
  function loadHealth() {
    api('GET', '/api/health', null, function (r) {
      var box = $('healthList');
      if (!box || r.error) return;
      A.clear(box);
      var bad = 0;
      each(r.lights, function (l) {
        var card = el('div', 'health' + (l.tips.length ? ' warn' : '') + (l.online ? '' : ' down'));
        var top = el('div', 'row between');
        top.appendChild(el('b', null, (l.online ? '● ' : '○ ') + l.name));
        top.appendChild(el('small', null, l.kind === 'wled' ? 'WLED ' + (l.ver || '') : (l.kind || '')));
        card.appendChild(top);
        var stats = el('div', 'health-stats');
        each([['Wi-Fi', l.signal !== null && l.signal !== undefined ? l.signal + '%' : '—'], ['Up', upText(l.uptime)], ['Drop-outs today', l.drops],
          ['Restarts today', l.reboots], ['Power', l.watts ? '≈' + l.watts + ' W' : '—']], function (s) {
          var d = el('div'); d.appendChild(el('small', null, s[0])); d.appendChild(el('span', null, String(s[1]))); stats.appendChild(d);
        });
        card.appendChild(stats);
        if (l.history.filter(function (p) { return (p[1] !== null && p[1] !== undefined) || !p[2]; }).length) {   // only lights that report Wi-Fi, or dropped out
          var cv = el('canvas', 'spark');
          cv.width = 300; cv.height = 34;
          cv.title = 'Wi-Fi signal over the last 24 hours (red: offline)';
          card.appendChild(cv);
          spark(cv, l.history);
        }
        each(l.tips, function (t) { card.appendChild(el('div', 'health-tip', '⚠ ' + t)); });
        if (l.tips.length) bad++;
        box.appendChild(card);
      });
      $('healthSummary').textContent = r.lights.length ? (bad ? A.plural(bad, 'light') + ' could use attention' : 'All lights look healthy') +
        ' · history builds up over the day (one reading every 5 minutes)' : 'No lights yet';
    });
  }
  function initHealth() {
    if (!$('tab-health')) return;
    setInterval(function () { if ($('tab-health').className.indexOf('active') >= 0) loadHealth(); }, 30000);
  }

  var prevTab = A.onTab;
  A.onTab = function (name) {
    if (prevTab) prevTab(name);
    if (name === 'automate') loadAuto();
    if (name === 'health') loadHealth();
  };
  initAuto();
  initHealth();
})();
