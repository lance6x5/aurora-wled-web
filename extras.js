/* Aurora · © 2026 Silverlight DevTech. All rights reserved. */
/* Shared by both designs (loaded after app.js and more.js): sleep timer, holiday themes, and routines
 * (light that follows the sun, vacation mode, scene playlists, webhooks). Plain ES5 like the rest. */
(function () {
  'use strict';
  var A = window.Aurora;
  if (!A) return;
  var $ = A.$, el = A.el, each = A.each, api = A.api, toast = A.toast;
  var NEW = document.documentElement.getAttribute('data-design') === 'new';

  // ---- small helpers (the overlay matches the one in more.js, so both designs style it)
  function overlay(title) {
    close();
    var ov = el('div', 'ov'), box = el('div', 'ov-box wide'), head = el('div', 'ov-head'), x = el('button', 'ov-x', '✕');
    x.setAttribute('aria-label', 'Close');
    head.appendChild(el('h3', null, title));
    x.onclick = close;
    head.appendChild(x);
    box.appendChild(head);
    var body = el('div', 'ov-body');
    box.appendChild(body);
    ov.appendChild(box);
    ov.onclick = function (e) { if (e.target === ov) close(); };
    document.body.appendChild(ov);
    return body;
  }
  function close() {
    var ov = document.querySelector('.ov');
    if (ov) { if (ov._stop) ov._stop(); ov.parentNode.removeChild(ov); }
  }
  function section(body, title, hint) {
    var s = el('div', 'xr-sec');
    s.appendChild(el('h3', null, title));
    if (hint) s.appendChild(el('p', 'hint', hint));
    body.appendChild(s);
    return s;
  }
  function check(label, on, fn) {
    var l = el('label', 'xr-check'), c = el('input');
    c.type = 'checkbox';
    c.checked = !!on;
    c.onchange = function () { fn(c.checked); };
    l.appendChild(c);
    l.appendChild(document.createTextNode(' ' + label));
    return l;
  }
  function picker(chosen) {   // lights to use; none ticked = all
    var box = el('div', 'show-targets'), out = (chosen || []).slice(0);
    each(A.S.devices, function (d) {
      box.appendChild(check(d.name, out.indexOf(d.id) >= 0, function (on) {
        var k = out.indexOf(d.id);
        if (on && k < 0) out.push(d.id);
        if (!on && k >= 0) out.splice(k, 1);
      }));
    });
    box.chosen = out;
    return box;
  }
  function rgbCss(c) { return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'; }
  function minsLeft(until) { return Math.max(0, Math.ceil((until * 1000 - Date.now()) / 60000)); }
  var ICON = {
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    gift: '<rect x="3.5" y="9" width="17" height="11" rx="1.5"/><path d="M12 9v11M3.5 13h17M12 9c-2-4-6-4-6-1.5S10 9 12 9zm0 0c2-4 6-4 6-1.5S14 9 12 9z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>'
  };
  function toolButton(ic, emoji, label, fn) {
    var strip = $('toolStrip');
    if (!strip) return;
    var b = el('button', 'tool');
    if (NEW) {
      var d = document.createElement('div');
      d.innerHTML = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + ICON[ic] + '</svg>';
      b.appendChild(d.firstChild);
      b.appendChild(document.createTextNode(label));
    } else {
      b.appendChild(el('i', null, emoji));
      b.appendChild(document.createTextNode(' ' + label));
    }
    b.onclick = fn;
    strip.appendChild(b);
  }

  // ======================================================================== sleep timer
  var R = { st: null };
  function loadRoutines(done) {
    api('GET', '/api/routines', null, function (r) { if (!r.error) { R.st = r; renderSleepChip(); } if (done) done(r); });
  }
  function openSleep() {
    var body = overlay('Sleep timer');
    var ids = A.targets().filter(function (id) { var d = A.S.byId[id]; return d && d.state && d.state.on; });
    body.appendChild(el('p', 'hint', (ids.length ? A.plural(ids.length, 'light that is on') : 'Every light that is on') +
      ' dims slowly over the last few minutes, then switches off.'));
    var row = el('div', 'seg-btns xr-mins');
    each([5, 15, 30, 45, 60, 90, 120], function (m) {
      var b = el('button', null, m < 60 ? m + ' min' : (m / 60) + ' h');
      b.onclick = function () {
        api('POST', '/api/routines/sleep', { targets: ids, minutes: m }, function (r) {
          if (r.error) return toast(r.error, true);
          R.st = r;
          renderSleepChip();
          close();
          toast('Lights off in ' + (m < 60 ? m + ' minutes' : (m / 60) + ' hours'));
        });
      };
      row.appendChild(b);
    });
    body.appendChild(row);
    if (R.st && R.st.sleep) {
      var c = el('button', 'danger', 'Cancel the timer (' + minsLeft(R.st.sleep.until) + ' min left)');
      c.onclick = cancelSleep;
      body.appendChild(c);
    }
  }
  function cancelSleep() {
    api('POST', '/api/routines/sleep', { cancel: true }, function (r) { if (!r.error) { R.st = r; renderSleepChip(); close(); toast('Sleep timer cancelled'); } });
  }
  // A small line under the tool keys while a timer runs.
  function renderSleepChip() {
    var strip = $('toolStrip');
    if (!strip) return;
    var chip = $('sleepChip');
    if (!chip) {
      chip = el('div', 'next-event hidden');
      chip.id = 'sleepChip';
      strip.parentNode.insertBefore(chip, strip.nextSibling);
    }
    var s = R.st && R.st.sleep, p = R.st && R.st.playlist;
    A.clear(chip);
    if (s) {
      chip.appendChild(el('span', null, '☾ Lights off in ' + minsLeft(s.until) + ' min'));
      var b = el('button', 'toast-act', 'Cancel');
      b.onclick = cancelSleep;
      chip.appendChild(b);
    } else if (p && p.running) {
      var sc = A.S.scenes ? A.S.scenes.filter(function (x) { return x.id === p.current; })[0] : null;
      chip.appendChild(el('span', null, '▶ Scene playlist' + (sc ? ': ' + sc.name : '')));
      var st = el('button', 'toast-act', 'Stop');
      st.onclick = function () { api('POST', '/api/routines/playlist', { stop: true }, function (r) { if (!r.error) { R.st = r; renderSleepChip(); } }); };
      chip.appendChild(st);
    }
    chip.className = 'next-event' + (chip.firstChild ? '' : ' hidden');
  }

  // ======================================================================== holiday themes
  var THEMES = [
    ['Christmas', [[255, 0, 0], [0, 200, 40], [255, 236, 210]], ['Twinklefox', 'Twinkle', 'Running', 'Chase 2']],
    ['Halloween', [[255, 90, 0], [140, 0, 255], [60, 255, 40]], ['Halloween', 'Fire Flicker', 'Candle', 'Breathe']],
    ['Diwali', [[255, 170, 20], [255, 50, 140], [255, 220, 120]], ['Candle Multi', 'Candle', 'Glitter', 'Fire Flicker']],
    ['Hanukkah', [[0, 80, 255], [255, 255, 255], [120, 180, 255]], ['Candle Multi', 'Twinkle', 'Breathe']],
    ['Lunar New Year', [[255, 0, 0], [255, 180, 0], [255, 70, 0]], ['Fireworks', 'Glitter', 'Fire Flicker']],
    ['Eid', [[0, 170, 120], [255, 205, 90], [255, 255, 255]], ['Twinkle', 'Glitter', 'Breathe']],
    ["Valentine's", [[255, 20, 80], [255, 120, 170], [255, 245, 245]], ['Heartbeat', 'Breathe', 'Twinkle']],
    ["St Patrick's", [[0, 200, 60], [130, 255, 80], [255, 200, 0]], ['Twinkle', 'Sparkle', 'Running']],
    ['Easter', [[255, 170, 210], [170, 220, 255], [255, 240, 150]], ['Colorwaves', 'Pride 2015', 'Breathe']],
    ['Fourth of July', [[255, 0, 0], [255, 255, 255], [0, 60, 255]], ['Fireworks Starburst', 'Fireworks', 'Running']],
    ['Pride', [[255, 0, 0], [0, 200, 0], [0, 60, 255]], ['Rainbow', 'Pride 2015', 'Colorloop']],
    ['Cosy winter', [[255, 140, 40], [255, 90, 10], [255, 200, 130]], ['Candle Multi', 'Fire Flicker', 'Candle']]
  ];
  var META = {};
  function metaOf(id, done) {
    if (META[id]) return done(META[id]);
    api('GET', '/api/meta?id=' + encodeURIComponent(id), null, function (m) { if (!m.error) META[id] = m; done(m.error ? { eff: [], pal: [] } : m); });
  }
  function applyTheme(t) {
    var ids = A.targets();
    if (!ids.length) return toast('Select some lights first', true);
    var per = {}, left = ids.length;
    each(ids, function (id, n) {
      var d = A.S.byId[id];
      metaOf(id, function (m) {
        var eff = m.eff || [], pal = m.pal || [];
        if (A.isWled(d)) {
          var fx = 0;
          each(t[2], function (name) { if (!fx && eff.indexOf(name) > 0) fx = eff.indexOf(name); });
          var seg = { col: t[1], fx: fx };
          var p = -1;
          each(['* Colors Only', '* Color Gradient', '* Colors 1&2'], function (name) { if (p < 0 && pal.indexOf(name) >= 0) p = pal.indexOf(name); });
          if (t[0] === 'Pride' && pal.indexOf('Rainbow') >= 0) p = pal.indexOf('Rainbow');
          if (p >= 0) seg.pal = p;
          per[id] = { on: true, seg: seg };
        } else {
          per[id] = { on: true, seg: { col: [t[1][n % 3]], fx: 0 } };   // one colour each, taking turns
        }
        if (--left) return;
        api('POST', '/api/state', { perDevice: per }, function (r) {
          if (r.error) return toast(r.error, true);
          toast(t[0] + ' on ' + A.plural(ids.length, 'light'));
          A.refreshSoon();
        });
      });
    });
  }
  function openThemes() {
    var body = overlay('Holiday themes');
    body.appendChild(el('p', 'hint', 'One tap puts the selected lights in the colours of the day. WLED lights also get a matching effect; ' +
      'other lights take one of the colours each, in turn.'));
    var grid = el('div', 'xr-themes');
    each(THEMES, function (t) {
      var b = el('button', 'xr-theme'), sw = el('span', 'xr-sw');
      sw.style.background = 'linear-gradient(90deg,' + rgbCss(t[1][0]) + ',' + rgbCss(t[1][1]) + ',' + rgbCss(t[1][2]) + ')';
      b.appendChild(sw);
      b.appendChild(el('span', null, t[0]));
      b.onclick = function () { applyTheme(t); };
      grid.appendChild(b);
    });
    body.appendChild(grid);
  }

  // ======================================================================== routines
  function save(body, msg, done) {
    api('POST', '/api/routines', body, function (r) {
      if (r.error) return toast(r.error, true);
      R.st = r;
      if (msg) toast(msg);
      if (done) done(r);
    });
  }
  function openRoutines() {
    loadRoutines(function (r) {
      if (r.error) return toast(r.error, true);
      var st = r, body = overlay('Routines');

      // ---- follow the sun
      var ad = st.adaptive, s1 = section(body, 'Light that follows the sun',
        'Cool, bright white by day and warm white in the evening, changing a little every two minutes on lights that are on and showing a plain colour. ' +
        'Change a light by hand (or start an effect) and it is left alone until you next switch it off. Sunrise and sunset come from the location under Schedules.');
      var adOn = ad.enabled, adDim = ad.dim;
      s1.appendChild(check('On', adOn, function (v) { adOn = v; }));
      s1.appendChild(check('Also dim in the evening', adDim, function (v) { adDim = v; }));
      var r1 = el('div', 'row'), warm = el('input'), cool = el('input');
      warm.type = cool.type = 'number';
      warm.value = ad.warm; cool.value = ad.cool;
      warm.title = 'Evening white (K)'; cool.title = 'Daytime white (K)';
      r1.appendChild(el('span', 'hint', 'Evening')); r1.appendChild(warm);
      r1.appendChild(el('span', 'hint', 'K   Daytime')); r1.appendChild(cool); r1.appendChild(el('span', 'hint', 'K'));
      s1.appendChild(r1);
      s1.appendChild(el('p', 'hint', 'Right now: ' + ad.kelvin + ' K' + (ad.paused && ad.paused.length ? ' · ' + A.plural(ad.paused.length, 'light') + ' changed by hand, left alone' : '')));
      var p1 = picker(ad.targets);
      s1.appendChild(el('div', 'slider-label', 'Lights (none ticked = all)'));
      s1.appendChild(p1);
      var b1 = el('button', 'primary', 'Save');
      b1.onclick = function () { save({ adaptive: { enabled: adOn, dim: adDim, warm: +warm.value || 2200, cool: +cool.value || 5000, targets: p1.chosen } }, adOn ? 'Following the sun' : 'Saved'); };
      s1.appendChild(b1);

      // ---- vacation mode
      var va = st.vacation, s2 = section(body, 'Vacation mode',
        'While you are away, lights go on and off at random through the evening, as if someone were home, and all go off at the end.');
      var vaOn = va.enabled, vaAway = va.away_only;
      s2.appendChild(check('On', vaOn, function (v) { vaOn = v; }));
      s2.appendChild(check('Only when everyone has left (phones under Schedules)', vaAway, function (v) { vaAway = v; }));
      var r2 = el('div', 'row'), from = el('select'), fromT = el('input'), until = el('input');
      each([['sunset', 'From sunset'], ['time', 'From a time']], function (o) { var x = el('option', null, o[1]); x.value = o[0]; from.appendChild(x); });
      from.value = va.from === 'sunset' ? 'sunset' : 'time';
      fromT.type = until.type = 'time';
      fromT.value = va.from === 'sunset' ? '18:30' : va.from;
      until.value = va.until;
      function showFrom() { fromT.style.display = from.value === 'time' ? '' : 'none'; }
      from.onchange = showFrom;
      showFrom();
      r2.appendChild(from); r2.appendChild(fromT); r2.appendChild(el('span', 'hint', 'until')); r2.appendChild(until);
      s2.appendChild(r2);
      if (va.active) s2.appendChild(el('p', 'hint', 'Running now · ' + A.plural(va.lit, 'light') + ' on'));
      var p2 = picker(va.targets);
      s2.appendChild(el('div', 'slider-label', 'Lights (none ticked = all)'));
      s2.appendChild(p2);
      var b2 = el('button', 'primary', 'Save');
      b2.onclick = function () {
        save({ vacation: { enabled: vaOn, away_only: vaAway, from: from.value === 'sunset' ? 'sunset' : fromT.value, until: until.value, targets: p2.chosen } },
          vaOn ? 'Vacation mode on' : 'Saved');
      };
      s2.appendChild(b2);

      // ---- scene playlist
      var pl = st.playlist, s3 = section(body, 'Scene playlist', 'Steps through your scenes every few minutes until you stop it: a party, a shop window, a slow evening.');
      var chosen = (pl.scenes || []).slice(0), sbox = el('div', 'show-targets');
      api('GET', '/api/scenes', null, function (sr) {
        each(sr.scenes || [], function (sc) {
          sbox.appendChild(check(sc.name, chosen.indexOf(sc.id) >= 0, function (on) {
            var k = chosen.indexOf(sc.id);
            if (on && k < 0) chosen.push(sc.id);
            if (!on && k >= 0) chosen.splice(k, 1);
          }));
        });
        if (!(sr.scenes || []).length) sbox.appendChild(el('p', 'hint', 'Save some scenes first (Control tab).'));
      });
      s3.appendChild(sbox);
      var r3 = el('div', 'row'), mins = el('input'), shuffle = pl.shuffle;
      mins.type = 'number';
      mins.min = 1;
      mins.value = pl.minutes;
      r3.appendChild(el('span', 'hint', 'Every')); r3.appendChild(mins); r3.appendChild(el('span', 'hint', 'minutes'));
      s3.appendChild(r3);
      s3.appendChild(check('Shuffle', shuffle, function (v) { shuffle = v; }));
      var r4 = el('div', 'row'), go = el('button', 'primary', pl.running ? 'Restart' : 'Start'), stop = el('button', null, 'Stop');
      go.onclick = function () {
        api('POST', '/api/routines/playlist', { scenes: chosen, minutes: +mins.value || 10, shuffle: shuffle }, function (x) {
          if (x.error) return toast(x.error, true);
          R.st = x; renderSleepChip(); toast('Scene playlist started'); close();
        });
      };
      stop.onclick = function () { api('POST', '/api/routines/playlist', { stop: true }, function (x) { if (!x.error) { R.st = x; renderSleepChip(); toast('Playlist stopped'); } }); };
      r4.appendChild(go); r4.appendChild(stop);
      s3.appendChild(r4);

      // ---- webhooks
      var s4 = section(body, 'Webhooks', 'Addresses that other things can call to control your lights: Home Assistant, IFTTT, a smart doorbell, a Stream Deck, a shortcut on your phone. ' +
        'Anyone who has the address can use it, so keep it private; make a new key to switch old addresses off.');
      var hooks = el('div', 'xr-hooks');
      s4.appendChild(hooks);
      function showHooks(x) {
        A.clear(hooks);
        if (!x.token) {
          var mk = el('button', 'primary', 'Make a webhook key');
          mk.onclick = function () { save({ new_hook: true }, 'Webhook key made', showHooks); };
          hooks.appendChild(mk);
          return;
        }
        var base = location.origin + '/api/hook?t=' + x.token + '&do=';
        api('GET', '/api/hub', null, function (h) {
          var a = h && h.addresses && h.addresses[0];
          if (a && /localhost|127\.0\.0\.1/.test(location.host)) base = a.url.replace(/\/$/, '') + '/api/hook?t=' + x.token + '&do=';
          each([['Everything on', 'on'], ['Everything off', 'off'], ['Toggle a room', 'toggle&room=Living%20room'], ['Recall a scene', 'scene&name=Evening'],
            ['Brightness 40%', 'bri&value=40'], ['Colour', 'color&value=ff8800'], ['Doorbell: flash red 3 times, then back', 'flash&color=ff0000&times=3'],
            ['Sleep timer 30 min', 'sleep&minutes=30']], function (e) {
            var row = el('div', 'xr-hook'), inp = el('input');
            inp.readOnly = true;
            inp.value = base + e[1];
            inp.onclick = function () { inp.select(); };
            row.appendChild(el('span', null, e[0]));
            row.appendChild(inp);
            hooks.appendChild(row);
          });
          hooks.appendChild(el('p', 'hint', 'Add room=Name to any of them to reach just that room. They work with GET or POST.'));
          var re = el('button', null, 'Make a new key'), off = el('button', 'danger', 'Turn webhooks off');
          re.onclick = function () { save({ new_hook: true }, 'New key: the old addresses no longer work', showHooks); };
          off.onclick = function () { save({ no_hook: true }, 'Webhooks off', showHooks); };
          var rr = el('div', 'row');
          rr.appendChild(re); rr.appendChild(off);
          hooks.appendChild(rr);
        });
      }
      showHooks(st);
    });
  }

  // ======================================================================== start-up
  if (!A.STANDALONE) {   // these run on the hub; a web page can't keep timers going after it closes
    toolButton('moon', '☾', 'Sleep timer', openSleep);
  }
  toolButton('gift', '🎁', 'Holiday themes', openThemes);
  if (!A.STANDALONE) {
    toolButton('sun', '☀', 'Routines', openRoutines);
    loadRoutines();
    setInterval(function () { loadRoutines(); }, 30000);
  }
  A.extras = { openSleep: openSleep, openThemes: openThemes, openRoutines: openRoutines };
})();
