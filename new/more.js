/* Aurora · © 2026 Silverlight DevTech. All rights reserved. */
/* Extra screens built on app.js (window.Aurora): pixel sync, schedules & presence, light health, effect browser, party mode,
 * zones, photo colours, room sharing (with QR codes), home-screen shortcuts and installing as an app.
 * Plain ES5 like app.js, so old tablets keep working. */
(function () {
  'use strict';
  var A = window.Aurora;
  if (!A) return;
  var $ = A.$, el = A.el, each = A.each, api = A.api, toast = A.toast, icon = A.icon;
  // A key that deletes something: a bin icon with a spoken name.
  function delKey(what) { var b = el('button', 'danger'); b.appendChild(icon('trash', 'Delete ' + what)); b.title = 'Delete ' + what; return b; }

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
      var run = el('button', null, 'Run now'), ed = el('button', null, 'Edit'), del = delKey('schedule');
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
      var del = delKey('phone ' + p.name);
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

    var actRow = el('div', 'row'), act = el('select'), params = el('div', 'row');
    each(ACTS, function (a) { opt(act, a[0], a[1]); });
    act.value = s.action.type;
    act.setAttribute('aria-label', 'What to do');
    actRow.appendChild(act);
    box.appendChild(actRow);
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


  // ======================================================================== tool strip on the Control tab
  // Overlays: one at a time, full screen on phones.
  function overlay(title, wide) {
    closeOverlay();
    var ov = el('div', 'ov'), box = el('div', 'ov-box' + (wide ? ' wide' : '')), head = el('div', 'ov-head'), x = el('button', 'ov-x');
    x.appendChild(icon('close', 'Close'));
    x.title = 'Close';
    head.appendChild(el('h3', null, title));
    x.onclick = closeOverlay;
    head.appendChild(x);
    box.appendChild(head);
    var body = el('div', 'ov-body');
    box.appendChild(body);
    ov.appendChild(box);
    ov.onclick = function (e) { if (e.target === ov) closeOverlay(); };
    document.body.appendChild(ov);
    return body;
  }
  function closeOverlay() {
    var ov = document.querySelector('.ov');
    if (ov) { if (ov._stop) ov._stop(); ov.parentNode.removeChild(ov); }
  }
  function rgbHex(c) { return '#' + [0, 1, 2].map(function (i) { return ('0' + Math.round(c[i]).toString(16)).slice(-2); }).join(''); }
  function needTargets() {
    var ids = A.targets();
    if (!ids.length) toast('Select some lights first', true);
    return ids;
  }

  // ---- effect browser: every effect animating in the current colours
  function openEffects() {
    var d = A.refDevice(), meta = A.S.meta;
    if (!d || !meta || !meta.eff) return toast('Select a light first', true);
    var body = overlay('Effects · ' + d.name, true), base = A.deviceLook(d);
    var bar = el('div', 'row'), q = el('input'), filt = 'all';
    q.placeholder = 'Search effects…';
    bar.appendChild(q);
    var chips = el('div', 'seg-btns');
    each([['all', 'All'], ['pal', 'Uses palette'], ['d2', '2D'], ['audio', 'Sound'], ['fav', 'Favourites']], function (c) {
      var b = el('button', c[0] === 'all' ? 'active' : '', c[1]);
      b.onclick = function () { filt = c[0]; each(chips.children, function (x) { x.className = ''; }); b.className = 'active'; render(); };
      chips.appendChild(b);
    });
    bar.appendChild(chips);
    body.appendChild(bar);
    var grid = el('div', 'fx-grid');
    body.appendChild(grid);
    var tiles = [];
    function render() {
      A.clear(grid);
      tiles = [];
      var term = q.value.toLowerCase();
      each(meta.eff, function (name, id) {
        if (!name || name === 'RSVD' || name === '-') return;
        var info = A.fxInfo(id, meta);
        if (term && name.toLowerCase().indexOf(term) < 0) return;
        if (filt === 'pal' && !info.pal) return;
        if (filt === 'd2' && !info.d2) return;
        if (filt === 'audio' && !info.audio) return;
        if (filt === 'fav' && !A.isFav('favFx', name)) return;
        var t = el('button', 'fx-tile' + (base.fx === id ? ' active' : '')), cv = el('canvas');
        t.appendChild(cv);
        var lbl = el('span', null, name);
        if (info.audio) lbl.appendChild(el('i', null, ' sound'));
        if (info.d2) lbl.appendChild(el('i', null, ' 2D'));
        t.appendChild(lbl);
        t.onclick = function () {
          A.send({ on: true, seg: { fx: id, fxname: name } }, name, A.targets());
          each(grid.querySelectorAll('.fx-tile'), function (x) { x.className = 'fx-tile'; });
          t.className = 'fx-tile active';
          base.fx = id;
        };
        grid.appendChild(t);
        tiles.push({ cv: cv, look: { fx: id, pal: base.pal, col: base.col, sx: base.sx, ix: base.ix } });
      });
      if (!tiles.length) grid.appendChild(el('p', 'hint', 'No effects match.'));
    }
    q.oninput = render;
    render();
    var on = true, ovEl = document.querySelector('.ov');
    ovEl._stop = function () { on = false; };
    (function frame() {
      if (!on) return;
      var top = grid.getBoundingClientRect(), t = Date.now() / 1000;
      each(tiles, function (tl) {   // only the tiles on screen
        var r = tl.cv.getBoundingClientRect();
        if (r.bottom < top.top - 40 || r.top > window.innerHeight + 40) return;
        A.drawLeds(tl.cv, tl.look, 26, { meta: meta, palx: base.palx, t: t, px: 7 });
      });
      setTimeout(frame, 90);
    })();
  }

  // ---- party mode: sound-reactive effects on WLED, the brands' own effects on the rest
  var PARTY_FX = ['GEQ', 'Gravimeter', 'Ripple Peak', 'Juggles', 'Waterfall', 'DJ Light', 'Freqwave', 'Puddlepeak', 'Noisemeter', 'Pixelwave', 'Matripix',
    'Gravcenter', 'Midnoise', 'Plasmoid', 'Rocktaves', 'Blurz'];
  var FALLBACK_FX = ['Colorloop', 'Rainbow', 'Dynamic', 'Fireworks', 'Twinkle'];
  function party() {
    var ids = needTargets();
    if (!ids.length) return;
    var per = {}, pending = ids.length, hear = 0, dancing = 0;
    function done() {
      if (--pending) return;
      if (!dancing) return toast('None of these lights has party effects', true);
      api('POST', '/api/state', { perDevice: per }, function (r) {
        if (r.error) return toast(r.error, true);
        toast('🎉 Party mode on ' + A.plural(dancing, 'light') + (hear ? ' · ' + hear + ' listening to the room' : ''));
        A.refreshSoon();
      });
    }
    each(ids, function (id) {
      var d = A.S.byId[id];
      api('GET', '/api/meta?id=' + encodeURIComponent(id), null, function (m) {
        var eff = (m && m.eff) || [], names = [], pick = null;
        if (A.isWled(d)) {
          each(eff, function (n, i) { if (PARTY_FX.indexOf(n) >= 0 || (A.fxInfo(i, m).audio && n !== 'Solid')) names.push(n); });
          if (!names.length) each(eff, function (n) { if (FALLBACK_FX.indexOf(n) >= 0) names.push(n); });
          if (d.info && d.info.audio) hear++;
        } else {
          names = eff.slice(1);
        }
        if (names.length) {
          pick = names[Math.floor(Math.random() * names.length)];
          var seg = { fx: eff.indexOf(pick), fxname: pick, sx: 200, ix: 200 };
          var party_pal = (m.pal || []).indexOf('Party');
          if (party_pal > 0) seg.pal = party_pal;
          per[id] = { on: true, bri: 255, seg: seg };
          dancing++;
        }
        done();
      });
    });
  }

  // ---- colours from a photo: the main colours of a picture, for the lights or for pixel sync
  function photoColours() {
    var body = overlay('Colours from a photo');
    var pick = el('input');
    pick.type = 'file';
    pick.accept = 'image/*';
    body.appendChild(el('p', 'hint', 'Choose a photo (a sunset, a poster, your room); its main colours are picked out for your lights. The photo stays on this device.'));
    body.appendChild(pick);
    var shot = el('canvas', 'photo-prev'), sw = el('div', 'swatches photo-sw'), acts = el('div', 'row');
    body.appendChild(shot); body.appendChild(sw); body.appendChild(acts);
    var cols = [];
    pick.onchange = function () {
      var f = pick.files && pick.files[0];
      if (!f) return;
      var img = new Image(), url = (window.URL || window.webkitURL).createObjectURL(f);
      img.onload = function () {
        var W = 90, H = Math.max(1, Math.round(90 * img.height / img.width));
        shot.width = W; shot.height = H;
        var c = shot.getContext('2d');
        c.drawImage(img, 0, 0, W, H);
        cols = mainColours(c.getImageData(0, 0, W, H).data, 5);
        (window.URL || window.webkitURL).revokeObjectURL(url);
        A.clear(sw);
        each(cols, function (rgb) { var s = el('button', 'swatch'); s.style.background = rgbHex(rgb); s.title = rgbHex(rgb); sw.appendChild(s); });
        A.clear(acts);
        var b1 = el('button', 'primary', 'Colours 1-3 on the selected lights'), b2 = el('button', null, 'One colour per light'), b3 = el('button', null, 'Use in Pixel sync');
        b1.onclick = function () { A.send({ on: true, seg: { col: cols.slice(0, 3) } }, 'Photo colours', needTargets()); };
        b2.onclick = function () {
          var ids = needTargets(), per = {};
          each(ids, function (id, i) { per[id] = { on: true, seg: { col: [cols[i % cols.length]], fx: 0 } }; });
          if (ids.length) api('POST', '/api/state', { perDevice: per }, function (r) { if (r.error) toast(r.error, true); else { toast('Photo colours spread over ' + A.plural(ids.length, 'light')); A.refreshSoon(); } });
        };
        b3.onclick = function () {
          if (!$('showC1')) return;
          $('showC1').value = rgbHex(cols[0]); $('showC2').value = rgbHex(cols[1] || cols[0]); $('showC3').value = rgbHex(cols[2] || cols[0]);
          closeOverlay();
          A.showTab('sync');
          toast('Colours set in Pixel sync; tap Start');
        };
        acts.appendChild(b1); acts.appendChild(b2);
        if (!A.STANDALONE) acts.appendChild(b3);
      };
      img.src = url;
    };
  }
  // A small k-means over the pixels, favouring vivid colours (lights can't show grey or black).
  function mainColours(px, k) {
    var pts = [];
    for (var i = 0; i < px.length; i += 4) {
      var r = px[i], g = px[i + 1], b = px[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx < 40 || (mx - mn) < 25) continue;   // skip dark and grey
      pts.push([r, g, b]);
    }
    if (pts.length < k) pts = pts.concat([[255, 147, 41], [255, 0, 80], [0, 120, 255], [0, 255, 120], [200, 0, 255]]);
    var cen = [];
    for (var c = 0; c < k; c++) cen.push(pts[Math.floor((c + 0.5) * pts.length / k)].slice(0));
    var asg = [];
    for (var it = 0; it < 8; it++) {
      var sum = cen.map(function () { return [0, 0, 0, 0]; });
      each(pts, function (p, n) {
        var best = 0, bd = 1e9;
        for (var j = 0; j < k; j++) {
          var dr = p[0] - cen[j][0], dg = p[1] - cen[j][1], db = p[2] - cen[j][2], dd = dr * dr + dg * dg + db * db;
          if (dd < bd) { bd = dd; best = j; }
        }
        asg[n] = best;
        sum[best][0] += p[0]; sum[best][1] += p[1]; sum[best][2] += p[2]; sum[best][3]++;
      });
      each(sum, function (s, j) { if (s[3]) cen[j] = [s[0] / s[3], s[1] / s[3], s[2] / s[3], s[3]]; });
    }
    var out = [];
    each(cen.sort(function (a, b) { return (b[3] || 0) - (a[3] || 0); }), function (c) {
      var mx = Math.max(c[0], c[1], c[2], 1);   // full brightness: the light's own brightness does the rest
      var rgb = [Math.round(c[0] * 255 / mx), Math.round(c[1] * 255 / mx), Math.round(c[2] * 255 / mx)];
      var dup = out.some(function (o) { return Math.abs(o[0] - rgb[0]) + Math.abs(o[1] - rgb[1]) + Math.abs(o[2] - rgb[2]) < 90; });
      if (!dup) out.push(rgb);   // near-identical clusters show once
    });
    return out;
  }

  // ---- zones (WLED segments): split a strip and give each part its own colour and effect
  var SEG_COLS = ['#ff4d4d', '#4da6ff', '#4dff88', '#ffd24d', '#c44dff', '#4dfff0', '#ff944d', '#ff4dc4'];
  function openZones() {
    var wled = A.S.devices.filter(function (d) { return A.isWled(d) && d.online; });
    if (!wled.length) return toast('Zones are for WLED lights; none is online', true);
    var ref = A.refDevice(), d = ref && A.isWled(ref) ? ref : wled[0];
    var body = overlay('Zones', true);
    var sel = el('select');
    each(wled, function (x) { var o = el('option', null, x.name + (x.info && x.info.leds ? ' (' + x.info.leds + ' LEDs)' : '')); o.value = x.id; sel.appendChild(o); });
    sel.value = d.id;
    body.appendChild(el('p', 'hint', 'Split a strip into zones (for example each side of a TV, or each stair) and give each zone its own colour and effect. ' +
      'Drag the handles to move where zones meet.'));
    body.appendChild(sel);
    var bar = el('div', 'zone-bar'), list = el('div', 'zone-list'), acts = el('div', 'row');
    body.appendChild(bar); body.appendChild(list); body.appendChild(acts);
    var Z = null;
    function load() {
      d = A.S.byId[sel.value];
      var total = (d.info && d.info.leds) || 30, segs = ((d.state || {}).seg || []).filter(function (s) { return s.stop > s.start; });
      if (!segs.length) segs = [{ id: 0, start: 0, stop: total, col: [[255, 160, 0]], fx: 0, on: true }];
      Z = { total: total, ids: segs.map(function (s) { return s.id; }), segs: segs.map(function (s) {
        return { id: s.id, start: s.start, stop: Math.min(s.stop, total), col: (s.col && s.col[0] && s.col[0].length) ? s.col[0].slice(0, 3) : [255, 160, 0], fx: s.fx || 0, on: s.on !== false };
      }).sort(function (a, b) { return a.start - b.start; }) };
      api('GET', '/api/meta?id=' + encodeURIComponent(d.id), null, function (m) { Z.eff = (m && m.eff) || ['Solid']; draw(); });
    }
    function draw() {
      A.clear(bar);
      A.clear(list);
      each(Z.segs, function (s, i) {
        var part = el('div', 'zone-part');
        part.style.left = (s.start / Z.total * 100) + '%';
        part.style.width = ((s.stop - s.start) / Z.total * 100) + '%';
        part.style.background = rgbHex(s.col);
        part.style.opacity = s.on ? 1 : 0.35;
        part.appendChild(el('span', null, String(i + 1)));
        bar.appendChild(part);
        if (i > 0) {   // handle between zone i-1 and i
          var h = el('div', 'zone-handle');
          h.style.left = (s.start / Z.total * 100) + '%';
          dragHandle(h, i);
          bar.appendChild(h);
        }
        var row = el('div', 'zone-row'), dot = el('span', 'zone-dot', String(i + 1)), col = el('input'), fx = el('select'), on = el('input');
        dot.style.background = SEG_COLS[i % SEG_COLS.length];
        row.appendChild(dot);
        row.appendChild(el('span', 'zone-range', 'LEDs ' + (s.start + 1) + '–' + s.stop));
        col.type = 'color';
        col.value = rgbHex(s.col);
        col.onchange = function () { s.col = [1, 3, 5].map(function (k) { return parseInt(col.value.substr(k, 2), 16); }); draw(); };
        each(Z.eff || ['Solid'], function (n, k) { if (n && n !== 'RSVD') { var o = el('option', null, n); o.value = k; fx.appendChild(o); } });
        fx.value = s.fx;
        fx.onchange = function () { s.fx = +fx.value; };
        on.type = 'checkbox';
        on.checked = s.on;
        on.title = 'On';
        on.onchange = function () { s.on = on.checked; draw(); };
        var split = el('button', null, 'Split'), del = delKey('zone');
        split.onclick = function () {
          if (s.stop - s.start < 2) return toast('Too short to split', true);
          if (Z.segs.length >= 16) return toast('16 zones at most', true);
          var mid = Math.round((s.start + s.stop) / 2);
          Z.segs.splice(i + 1, 0, { id: null, start: mid, stop: s.stop, col: s.col.slice(0), fx: s.fx, on: s.on });
          s.stop = mid;
          draw();
        };
        del.onclick = function () {
          if (Z.segs.length < 2) return toast('Keep at least one zone', true);
          var other = Z.segs[i - 1] || Z.segs[i + 1];   // the neighbour takes over its LEDs
          if (Z.segs[i - 1]) other.stop = s.stop; else other.start = s.start;
          Z.segs.splice(i, 1);
          draw();
        };
        row.appendChild(col); row.appendChild(fx); row.appendChild(on); row.appendChild(split); row.appendChild(del);
        list.appendChild(row);
      });
    }
    function dragHandle(h, i) {
      function move(x) {
        var r = bar.getBoundingClientRect(), led = Math.round((x - r.left) / r.width * Z.total);
        var a = Z.segs[i - 1], b = Z.segs[i];
        led = Math.max(a.start + 1, Math.min(b.stop - 1, led));
        a.stop = b.start = led;
        draw();
      }
      function onMove(e) { var p = e.touches ? e.touches[0] : e; move(p.clientX); e.preventDefault(); }
      function up() {
        document.removeEventListener('mousemove', onMove); document.removeEventListener('touchmove', onMove);
        document.removeEventListener('mouseup', up); document.removeEventListener('touchend', up);
      }
      function down(e) {
        e.preventDefault();
        document.addEventListener('mousemove', onMove); document.addEventListener('touchmove', onMove, { passive: false });
        document.addEventListener('mouseup', up); document.addEventListener('touchend', up);
      }
      h.addEventListener('mousedown', down);
      h.addEventListener('touchstart', down, { passive: false });
    }
    var apply = el('button', 'primary', 'Apply to the light'), even = el('button', null, 'Even sizes');
    even.onclick = function () {
      var n = Z.segs.length;
      each(Z.segs, function (s, i) { s.start = Math.round(i * Z.total / n); s.stop = Math.round((i + 1) * Z.total / n); });
      draw();
    };
    apply.onclick = function () {
      var used = {}, out = [];
      each(Z.segs, function (s) { if (s.id !== null && s.id !== undefined) used[s.id] = true; });
      var next = 0;
      each(Z.segs, function (s) {
        if (s.id === null || s.id === undefined) { while (used[next]) next++; s.id = next; used[next] = true; }
        out.push({ id: s.id, start: s.start, stop: s.stop, on: s.on, col: [s.col], fx: s.fx });
      });
      each(Z.ids, function (id) { if (!used[id]) out.push({ id: id, stop: 0 }); });   // removed zones
      Z.ids = out.filter(function (s) { return s.stop; }).map(function (s) { return s.id; });
      A.send({ on: true, seg: out }, 'Zones', [d.id]);
    };
    acts.appendChild(apply); acts.appendChild(even);
    sel.onchange = load;
    load();
  }

  // ---- share one room: a link (and QR code) that opens just that room's lights
  function shareRoom() {
    var body = overlay('Share a room');
    if (!A.S.groups.length) {
      body.appendChild(el('p', 'hint', 'Make a room first (Devices > Rooms), then share it here.'));
      return;
    }
    body.appendChild(el('p', 'hint', 'Anyone on your Wi-Fi who opens the link (or scans the code) gets just that room\'s lights, with no setup screens. ' +
      'It keeps things simple for guests and family; it isn\'t a lock.'));
    var sel = el('select');
    each(A.S.groups, function (g) { var o = el('option', null, g.name); o.value = g.id; sel.appendChild(o); });
    body.appendChild(sel);
    var qr = el('canvas', 'qr'), link = el('input'), acts = el('div', 'row');
    link.readOnly = true;
    body.appendChild(qr); body.appendChild(link); body.appendChild(acts);
    var base = location.origin + location.pathname;
    function make() {
      var url = base + '?room=' + encodeURIComponent(sel.value);
      link.value = url;
      drawQr(qr, url);
    }
    api('GET', '/api/hub', null, function (r) {   // the hub's Wi-Fi address, not "localhost"
      var a = r && r.addresses && r.addresses[0];
      if (a && /localhost|127\.0\.0\.1/.test(location.host)) base = a.url.replace(/\/$/, '') + '/';
      make();
    });
    sel.onchange = make;
    var copy = el('button', 'primary', 'Copy link');
    copy.onclick = function () {
      link.select();
      try { document.execCommand('copy'); toast('Link copied'); } catch (e) { toast('Select the link and copy it', true); }
    };
    acts.appendChild(copy);
    if (navigator.share) {
      var sh = el('button', null, 'Share…');
      sh.onclick = function () { navigator.share({ title: 'Aurora · ' + sel.options[sel.selectedIndex].text, url: link.value }).catch(function () {}); };
      acts.appendChild(sh);
    }
    make();
  }

  // ---- QR codes (byte mode, error correction M, versions 1-10): enough for a link
  var QR = {
    ecc: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
    blocks: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
    raw: function (v) {
      var r = (16 * v + 128) * v + 64;
      if (v >= 2) { var na = Math.floor(v / 7) + 2; r -= (25 * na - 10) * na - 55; if (v >= 7) r -= 36; }
      return r;
    },
    mul: function (x, y) {
      var z = 0;
      for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; }
      return z & 0xFF;
    },
    divisor: function (deg) {
      var r = [], i, j, root = 1;
      for (i = 0; i < deg - 1; i++) r.push(0);
      r.push(1);
      for (i = 0; i < deg; i++) {
        for (j = 0; j < r.length; j++) { r[j] = QR.mul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
        root = QR.mul(root, 2);
      }
      return r;
    },
    rem: function (data, div) {
      var r = div.map(function () { return 0; });
      each(data, function (b) {
        var f = b ^ r.shift();
        r.push(0);
        each(div, function (c, i) { r[i] ^= QR.mul(c, f); });
      });
      return r;
    },
    make: function (text) {
      var bytes = unescape(encodeURIComponent(text)).split('').map(function (c) { return c.charCodeAt(0); }), v, cap;
      for (v = 1; v <= 10; v++) {
        cap = Math.floor(QR.raw(v) / 8) - QR.ecc[v - 1] * QR.blocks[v - 1];
        if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= cap * 8) break;
      }
      if (v > 10) return null;
      var bits = [];
      function put(val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
      put(4, 4);
      put(bytes.length, v < 10 ? 8 : 16);
      each(bytes, function (b) { put(b, 8); });
      put(0, Math.min(4, cap * 8 - bits.length));
      put(0, (8 - bits.length % 8) % 8);
      var data = [];
      for (var i = 0; i < bits.length; i += 8) { var b = 0; for (var j = 0; j < 8; j++) b = (b << 1) | bits[i + j]; data.push(b); }
      for (var pad = 0xEC; data.length < cap; pad ^= 0xEC ^ 0x11) data.push(pad);
      // error correction blocks, interleaved
      var nb = QR.blocks[v - 1], el_ = QR.ecc[v - 1], rawc = Math.floor(QR.raw(v) / 8), nshort = nb - rawc % nb, slen = Math.floor(rawc / nb);
      var div = QR.divisor(el_), blks = [], k = 0;
      for (i = 0; i < nb; i++) {
        var dat = data.slice(k, k + slen - el_ + (i < nshort ? 0 : 1));
        k += dat.length;
        var ec = QR.rem(dat, div);
        if (i < nshort) dat.push(0);
        blks.push(dat.concat(ec));
      }
      var all = [];
      for (i = 0; i < blks[0].length; i++) each(blks, function (bl, j) { if (i !== slen - el_ || j >= nshort) all.push(bl[i]); });
      // the grid
      var size = v * 4 + 17, m = [], fn = [], x, y;
      for (y = 0; y < size; y++) { m.push([]); fn.push([]); for (x = 0; x < size; x++) { m[y].push(false); fn[y].push(false); } }
      function set(x, y, dark) { m[y][x] = dark; fn[y][x] = true; }
      for (i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
      each([[3, 3], [size - 4, 3], [3, size - 4]], function (c) {
        for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++) {
          var d = Math.max(Math.abs(dx), Math.abs(dy)), xx = c[0] + dx, yy = c[1] + dy;
          if (xx >= 0 && xx < size && yy >= 0 && yy < size) set(xx, yy, d !== 2 && d !== 4);
        }
      });
      if (v >= 2) {
        var na = Math.floor(v / 7) + 2, step = Math.ceil((v * 4 + 4) / (na * 2 - 2)) * 2, pos = [6];
        for (i = size - 7; pos.length < na; i -= step) pos.splice(1, 0, i);
        each(pos, function (py, a) {
          each(pos, function (px, b) {
            if ((a === 0 && b === 0) || (a === 0 && b === na - 1) || (a === na - 1 && b === 0)) return;
            for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) set(px + dx, py + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
          });
        });
      }
      function format(mask) {
        var d = (0 << 3) | mask, r = d;   // level M = 0
        for (var i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
        var bitsF = ((d << 10) | r) ^ 0x5412;
        function bit(i) { return ((bitsF >>> i) & 1) !== 0; }
        for (i = 0; i <= 5; i++) set(8, i, bit(i));
        set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
        for (i = 9; i < 15; i++) set(14 - i, 8, bit(i));
        for (i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
        for (i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
        set(8, size - 8, true);
      }
      format(0);
      if (v >= 7) {
        var rv = v;
        for (i = 0; i < 12; i++) rv = (rv << 1) ^ ((rv >>> 11) * 0x1F25);
        var vb = (v << 12) | rv;
        for (i = 0; i < 18; i++) { var bt = ((vb >>> i) & 1) !== 0, aa = size - 11 + i % 3, bb = Math.floor(i / 3); set(aa, bb, bt); set(bb, aa, bt); }
      }
      var n = 0;
      for (var right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (var vert = 0; vert < size; vert++) for (j = 0; j < 2; j++) {
          x = right - j;
          var upward = ((right + 1) & 2) === 0;
          y = upward ? size - 1 - vert : vert;
          if (!fn[y][x] && n < all.length * 8) { m[y][x] = ((all[n >>> 3] >>> (7 - (n & 7))) & 1) !== 0; n++; }
        }
      }
      for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (!fn[y][x] && (x + y) % 2 === 0) m[y][x] = !m[y][x];   // mask 0
      return m;
    }
  };
  A.qr = QR;
  function drawQr(cv, text) {
    var m = QR.make(text);
    if (!m) return;
    var n = m.length, q = 4, scale = Math.max(4, Math.floor(240 / (n + 2 * q)));
    cv.width = cv.height = (n + 2 * q) * scale;
    var c = cv.getContext('2d');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, cv.width, cv.height);
    c.fillStyle = '#000';
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (m[y][x]) c.fillRect((x + q) * scale, (y + q) * scale, scale, scale);
  }

  // ---- a shared room link opens in room mode: only that room, no setup screens
  function roomMode() {
    var m = /[?&]room=([^&]+)/.exec(location.search);
    if (!m) return;
    var gid = decodeURIComponent(m[1]), tries = 0;
    document.body.className += ' kiosk';
    (function wait() {
      var g = A.S.groups.filter(function (x) { return x.id === gid; })[0];
      if (!g) { if (++tries < 40) setTimeout(wait, 250); return; }
      A.setKiosk(g.members);
      A.setSelMode('group:' + g.id);
      A.showTab('control');
      var t = $('kioskTitle');
      if (t) t.textContent = g.name;
    })();
  }

  // ---- home-screen shortcuts (?do=allon / alloff) and installing as an app
  function shortcuts() {
    var m = /[?&]do=(allon|alloff)/.exec(location.search), tries = 0;
    if (!m) return;
    (function wait() {
      if (!A.S.devices.length) { if (++tries < 40) setTimeout(wait, 250); return; }
      A.send({ on: m[1] === 'allon' }, m[1] === 'allon' ? 'All on' : 'Blackout', A.onlineIds());
      if (history.replaceState) history.replaceState(null, '', location.pathname);
    })();
  }
  var installEvt = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installEvt = e;
    var b = $('installBtn');
    if (b) b.className = b.className.replace(' hidden', '');
  });
  function initInstall() {
    if ('serviceWorker' in navigator && window.isSecureContext && !/localhost|127\.0\.0\.1/.test(location.host)) {
      navigator.serviceWorker.register('../sw.js').catch(function () {});   // offline start-up; the web edition is HTTPS
    }
    var b = $('installBtn');
    if (b) b.onclick = function () {
      if (installEvt) { installEvt.prompt(); installEvt = null; b.className += ' hidden'; return; }
      toast(/iPhone|iPad/.test(navigator.userAgent) ? 'Tap Share, then "Add to Home Screen"' : 'Use the browser menu: "Add to Home screen" or "Install app"');
    };
  }

  function initTools() {
    var strip = $('toolStrip');
    if (!strip) return;
    each([['film', 'Effect browser', openEffects], ['party', 'Party mode', party], ['zones', 'Zones', openZones], ['photo', 'Photo colours', photoColours],
      ['share', 'Share a room', shareRoom]], function (t) {
      if (A.STANDALONE && t[1] === 'Share a room') return;   // the web edition keeps lights in this browser only
      var b = el('button', 'tool');
      b.appendChild(icon(t[0]));
      b.appendChild(document.createTextNode(t[1]));
      b.onclick = t[2];
      strip.appendChild(b);
    });
  }
  initTools();
  initInstall();
  roomMode();
  shortcuts();
})();
