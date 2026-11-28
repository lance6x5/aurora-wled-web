/* R²z Aurora WLED · © 2026 Silverlight DevTech. All rights reserved. */
/* Hub-less mode, used by the GitHub Pages build: an in-browser stand-in for the hub's /api that talks to the
 * WLED lights directly. A secure (https) page may only reach plain-http lights on the home network in browsers
 * with Local Network Access (Chrome / Edge 142+); the first request asks for permission. Everything the hub keeps
 * in its data folder lives in this browser instead: small things in localStorage, firmware and backups in IndexedDB.
 * This file mirrors server.py; keep the two in step. */
(function () {
  'use strict';
  var HTTP_TIMEOUT = 4000;
  var REPORT_REPO = 'lance6x5/aurora-wled-web';   // public, so anyone using the Pages site can file issues
  var STATE_KEYS = ['on', 'bri', 'transition', 'ps', 'pl', 'mainseg', 'udpn', 'nl'];
  var SEG_KEYS = ['id', 'start', 'stop', 'on', 'bri', 'col', 'fx', 'pal', 'sx', 'ix', 'n', 'sel'];
  var STATE_SKIP = ['ps', 'pl', 'lor', 'udpn', 'v', 'rb', 'time', 'tb'];
  var LOOK_KEYS = ['col', 'fx', 'pal', 'sx', 'ix', 'c1', 'c2', 'c3', 'o1', 'o2', 'o3', 'si', 'm12', 'cct', 'on', 'bri'];
  var PREF_KEYS = { favFx: 200, favPal: 200, favPresets: 200, recentColors: 12, sceneOrder: 500, deviceOrder: 500 };
  var REPORT_KINDS = { bug: ['Problem', ['bug']], feature: ['Feature request', ['enhancement', 'feature']],
    idea: ['Improvement', ['enhancement']], question: ['Question', ['question']] };
  var MAX_FIRMWARE = 16 * 1024 * 1024;
  var STARTED = Date.now() / 1000;

  function ApiError(msg, code) { var e = new Error(msg); e.code = code || 400; e.api = true; return e; }
  function uid() { return Math.random().toString(16).slice(2, 10); }
  function pick(obj, keys) { var o = {}; keys.forEach(function (k) { if (k in obj) o[k] = obj[k]; }); return o; }
  function omit(obj, keys) { var o = {}; for (var k in obj) if (keys.indexOf(k) < 0) o[k] = obj[k]; return o; }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // ---------------------------------------------------------------- storage
  function kv(name, def) {
    try { var v = localStorage.getItem('aurora.' + name); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  var db = { devices: kv('devices', {}), groups: kv('groups', []), scenes: kv('scenes', []), prefs: kv('prefs', {}),
    reports: kv('reports', []), reportKey: kv('reportKey', {}) };
  function save(k) { localStorage.setItem('aurora.' + k, JSON.stringify(db[k])); }

  var idbPromise = null;
  function idb() {
    if (!idbPromise) idbPromise = new Promise(function (res, rej) {
      var r = indexedDB.open('aurora-wled', 1);
      r.onupgradeneeded = function () {
        r.result.createObjectStore('firmware', { keyPath: 'name' });
        r.result.createObjectStore('backups', { keyPath: 'name' });
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return idbPromise;
  }
  function idbDo(store, mode, fn) {
    return idb().then(function (d) {
      return new Promise(function (res, rej) {
        var tx = d.transaction(store, mode), req = fn(tx.objectStore(store));
        tx.oncomplete = function () { res(req && req.result); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }
  var idbAll = function (s) { return idbDo(s, 'readonly', function (o) { return o.getAll(); }); };
  var idbGet = function (s, k) { return idbDo(s, 'readonly', function (o) { return o.get(k); }); };
  var idbPut = function (s, v) { return idbDo(s, 'readwrite', function (o) { return o.put(v); }); };
  var idbDel = function (s, k) { return idbDo(s, 'readwrite', function (o) { return o['delete'](k); }); };

  // ---------------------------------------------------------------- talking to lights
  // Private IP literals and .local names are recognised as local by the browser on their own; other names
  // need the targetAddressSpace hint to be exempt from mixed-content blocking.
  function localHint(host) {
    var h = host.split(':')[0];
    return /^\d+\.\d+\.\d+\.\d+$/.test(h) || /\.local$/i.test(h) || h === 'localhost' ? {} : { targetAddressSpace: 'local' };
  }
  function wledFetch(host, path, opts, timeout) {
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, timeout || HTTP_TIMEOUT);
    var o = Object.assign({ signal: ctl.signal, cache: 'no-store' }, localHint(host), opts);
    return fetch('http://' + host + path, o).then(function (res) {
      return res.text().then(function (text) { clearTimeout(t); return { status: res.status, ok: res.ok, text: text }; });
    }, function (e) {
      clearTimeout(t);
      throw new Error(e && e.name === 'AbortError' ? 'timeout' : "can't reach it (is Local network access allowed for this page?)");
    });
  }
  function wled(host, path, payload, timeout) {
    var opts = payload == null ? { method: 'GET' } :
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) };
    return wledFetch(host, path, opts, timeout).then(function (r) {
      if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
      try { return JSON.parse(r.text); } catch (x) { return r.text; }
    });
  }
  function wledUpload(host, path, field, filename, blob, timeout) {
    var fd = new FormData();
    fd.append(field, blob, filename);
    return wledFetch(host, path, { method: 'POST', body: fd }, timeout || 180000);
  }
  function stripHtml(t) { return String(t || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }
  function probe(host, timeout) {
    return wled(host, '/json/info', null, timeout || 1000).then(function (i) {
      return i && typeof i === 'object' && 'ver' in i && 'leds' in i ? i : null;
    }, function () { return null; });
  }
  function cleanHost(v) {
    var h = String(v || '').trim().replace(/^https?:\/\//, '').split('/')[0];
    if (!/^[A-Za-z0-9.\-]+(:\d{1,5})?$/.test(h)) throw ApiError('Invalid address: ' + v);
    return h;
  }
  function slimInfo(info) {
    var leds = info.leds || {}, wifi = info.wifi || {};
    return { ver: info.ver, vid: info.vid, name: info.name, arch: info.arch, release: info.release, mac: info.mac, ip: info.ip,
      product: info.product, uptime: info.uptime, leds: leds.count, rgbw: !!(leds.rgbw || ((leds.lc || 0) & 2)), signal: wifi.signal, pwr: leds.pwr, audio: !!(info.u && info.u.AudioReactive) };
  }
  function slimState(st) {
    if (!st || typeof st !== 'object') return {};
    var out = pick(st, STATE_KEYS);
    out.seg = (st.seg || []).filter(function (s) { return s && typeof s === 'object'; }).map(function (s) { return pick(s, SEG_KEYS); });
    return out;
  }
  function presetLook(p) {
    var raw = p.seg, segs = Array.isArray(raw) ? raw.filter(function (s) { return s && typeof s === 'object'; }) : raw && typeof raw === 'object' ? [raw] : [];
    var seg = segs.filter(function (s) { return s.id === p.mainseg; })[0] || segs.filter(function (s) { return 'fx' in s; })[0];
    if (!seg) return null;
    var look = pick(seg, ['fx', 'pal', 'sx', 'ix', 'col']);
    if ('bri' in p) look.bri = p.bri;
    return Object.keys(look).length ? look : null;
  }
  function mainSegment(st) {
    var segs = st.seg || [], m = st.mainseg || 0;
    return segs.filter(function (s) { return s.id === m; })[0] || segs[0] || {};
  }
  function lookPayload(st) {
    var out = { on: 'on' in st ? st.on : true, bri: 'bri' in st ? st.bri : 128, seg: pick(mainSegment(st), LOOK_KEYS) };
    if ('transition' in st) out.transition = st.transition;
    return out;
  }
  function fullPayload(src, target) {
    var out = omit(src, STATE_SKIP), segs = (src.seg || []).map(function (s) { return Object.assign({}, s); });
    var ids = segs.map(function (s, i) { return 'id' in s ? s.id : i; });
    ((target || {}).seg || []).forEach(function (s, i) {
      var sid = 'id' in s ? s.id : i;
      if (ids.indexOf(sid) < 0 && sid !== 0) segs.push({ id: sid, stop: 0 });
    });
    out.seg = segs;
    return out;
  }
  function verTuple(v) { return (String(v || '').match(/\d+/g) || []).slice(0, 3).map(Number); }
  function verLess(a, b) { for (var i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0); return false; }
  function ipArr(v, what) {
    var m = String(v || '').trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m || m.slice(1).some(function (x) { return +x > 255; })) throw ApiError('Invalid ' + (what || 'IP address') + ': ' + v);
    return m.slice(1).map(Number);
  }
  function ipStr(a) { return Array.isArray(a) && a.length === 4 ? a.join('.') : ''; }
  function safeFwName(n) {
    n = String(n || '').split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]/g, '_');
    if (!/\.bin(\.gz)?$/i.test(n)) throw ApiError('Firmware file must be a .bin or .bin.gz');
    return n;
  }


  // ---------------------------------------------------------------- other brands (the web-based ones; see server.py)
  // They only work here if the device lets web pages talk to it (CORS); the hub always works.
  function kindOf(d) { return (d && d.kind) || 'wled'; }
  function requireWled(d) { if (kindOf(d) !== 'wled') throw new Error('only for WLED lights'); }
  function httpJson(url, method, payload, headers, timeout) {
    var u = new URL(url), ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, timeout || HTTP_TIMEOUT);
    var o = Object.assign({ method: method || 'GET', signal: ctl.signal, cache: 'no-store', headers: Object.assign({}, headers || {}) }, localHint(u.host));
    if (payload != null) { o.body = JSON.stringify(payload); o.headers['Content-Type'] = 'application/json'; }
    return fetch(url, o).then(function (r) {
      clearTimeout(t);
      return r.text().then(function (txt) {
        if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
        try { return JSON.parse(txt); } catch (x) { return txt; }
      });
    }, function (e) {
      clearTimeout(t);
      throw new Error(e && e.name === 'AbortError' ? 'timeout' : "can't reach it (allow Local network access; some devices don't let web pages in)");
    });
  }
  function solidState(on, bri, rgb) {
    return { on: !!on, bri: Math.max(0, Math.min(255, Math.round(bri))), mainseg: 0,
      seg: [{ id: 0, start: 0, stop: 1, on: true, bri: 255, col: [rgb.slice(0, 3).map(Math.round), [0, 0, 0], [0, 0, 0]], fx: 0, pal: 0, sx: 128, ix: 128 }] };
  }
  function wanted(p, cur) {
    cur = cur || {};
    var on = 'on' in p ? p.on : ('on' in cur ? cur.on : true), bri = 'bri' in p ? p.bri : ('bri' in cur ? cur.bri : 255), rgb = null;
    if (on === 't') on = !cur.on;
    var segs = Array.isArray(p.seg) ? p.seg : p.seg && typeof p.seg === 'object' ? [p.seg] : [];
    for (var i = 0; i < segs.length && !rgb; i++) {
      var c = segs[i] && segs[i].col, f = Array.isArray(c) && c.length ? c[0] : null;
      if (typeof f === 'string' && /^[0-9a-f]{6}/i.test(f)) f = [parseInt(f.substr(0, 2), 16), parseInt(f.substr(2, 2), 16), parseInt(f.substr(4, 2), 16)];
      if (Array.isArray(f) && f.length >= 3) rgb = !f[0] && !f[1] && !f[2] && f[3] ? [255, 241, 214] : f.slice(0, 3);
    }
    if (!rgb) rgb = ((mainSegment(cur).col || [[255, 160, 0]])[0] || [255, 160, 0]).slice(0, 3);
    return [!!on, Math.max(0, Math.min(255, +bri)), rgb, p.transition];
  }
  function hsv2rgb(h, s) {
    var i = Math.floor(h * 6), f = h * 6 - i, q = 1 - f * s, t = 1 - (1 - f) * s, p = 1 - s, v = [[1, t, p], [q, 1, p], [p, 1, t], [p, q, 1], [t, p, 1], [1, p, q]][((i % 6) + 6) % 6];
    return v.map(function (x) { return Math.round(x * 255); });
  }
  function rgb2hsv(c) {
    var r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [((h / 6) + 1) % 1, mx ? d / mx : 0];
  }
  function kelvinRgb(k) {
    var t = Math.max(1000, Math.min(40000, k)) / 100, r, g, b;
    if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307; }
    else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); b = 255; }
    return [r, g, b].map(function (x) { return Math.max(0, Math.min(255, Math.round(x))); });
  }
  function rgbToXy(c) {
    var l = c.map(function (v) { v /= 255; return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92; });
    var X = l[0] * 0.4124 + l[1] * 0.3576 + l[2] * 0.1805, Y = l[0] * 0.2126 + l[1] * 0.7152 + l[2] * 0.0722, Z = l[0] * 0.0193 + l[1] * 0.1192 + l[2] * 0.9505, S = X + Y + Z;
    return S ? [+(X / S).toFixed(4), +(Y / S).toFixed(4)] : [0.3227, 0.329];
  }
  function xyToRgb(xy) {
    var x = xy[0], y = xy[1] || 1e-6, X = x / y, Z = (1 - x - y) / y;
    var c = [X * 3.2406 - 1.5372 - Z * 0.4986, -X * 0.9689 + 1.8758 + Z * 0.0415, X * 0.0557 - 0.2040 + Z * 1.0570].map(function (v) {
      v = Math.max(0, v);
      return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    }), m = Math.max(c[0], c[1], c[2], 1e-6);
    return c.map(function (v) { return Math.round(255 * v / m); });
  }
  function brandInfo(d, label, name, extra) {
    return Object.assign({ ver: null, name: d.alias || name || d.name, arch: kindOf(d), release: label, product: label, mac: '', ip: String(d.host).split(':')[0], kind: kindOf(d) }, extra || {});
  }
  var hueCache = {}, haCache = {};
  var DRIVERS = {
    hue: {
      label: 'Philips Hue',
      lights: function (d) {
        var k = d.host + d.user, hit = hueCache[k];
        if (hit && Date.now() - hit[0] < 1000) return Promise.resolve(hit[1]);
        return httpJson('http://' + d.host + '/api/' + d.user + '/lights', 'GET', null, null, 3000).then(function (r) {
          if (Array.isArray(r) && r[0] && r[0].error) throw new Error('Hue bridge: ' + r[0].error.description);
          hueCache[k] = [Date.now(), r];
          return r;
        });
      },
      read: function (d) {
        return this.lights(d).then(function (all) {
          var l = all[d.light];
          if (!l) throw new Error('no longer on the Hue bridge');
          var st = l.state || {};
          if (st.reachable === false) throw new Error("the bridge can't reach this lamp");
          var rgb = st.colormode === 'xy' && st.xy ? xyToRgb(st.xy) : st.colormode === 'hs' ? hsv2rgb(st.hue / 65535, (st.sat || 254) / 254) :
            st.colormode === 'ct' && st.ct ? kelvinRgb(1e6 / st.ct) : [255, 241, 214];
          return [solidState(st.on, Math.round((st.bri || 254) * 255 / 254), rgb), brandInfo(d, 'Philips Hue', l.name, { product: l.productname || 'Philips Hue' })];
        });
      },
      write: function (d, on, bri, rgb, tt) {
        var self = this;
        return this.lights(d).then(function (all) {
          var l = all[d.light] || {}, body = { on: !!(on && bri > 0) };
          if (body.on) { body.bri = Math.max(1, Math.min(254, Math.round(bri * 254 / 255))); if ('xy' in (l.state || {})) body.xy = rgbToXy(rgb); }
          if (tt != null) body.transitiontime = tt;
          delete hueCache[d.host + d.user];
          return httpJson('http://' + d.host + '/api/' + d.user + '/lights/' + d.light + '/state', 'PUT', body, null, 4000);
        });
      }
    },
    nanoleaf: {
      label: 'Nanoleaf',
      read: function (d) {
        return httpJson('http://' + d.host + '/api/v1/' + d.token + '/', 'GET', null, null, 3000).then(function (r) {
          var st = r.state || {}, rgb = st.colorMode === 'ct' ? kelvinRgb((st.ct || {}).value || 4000) : hsv2rgb(((st.hue || {}).value || 0) / 360, ((st.sat || {}).value || 0) / 100);
          return [solidState((st.on || {}).value, Math.round(((st.brightness || {}).value || 100) * 2.55), rgb), brandInfo(d, 'Nanoleaf', r.name, { product: r.model || 'Nanoleaf' })];
        });
      },
      write: function (d, on, bri, rgb, tt) {
        var body = { on: { value: !!(on && bri > 0) } };
        if (body.on.value) {
          var hs = rgb2hsv(rgb);
          body.brightness = { value: Math.max(1, Math.round(bri / 2.55)) };
          body.hue = { value: Math.round(hs[0] * 360) % 360 };
          body.sat = { value: Math.round(hs[1] * 100) };
        }
        return httpJson('http://' + d.host + '/api/v1/' + d.token + '/state', 'PUT', body, null, 4000);
      }
    },
    tasmota: {
      label: 'Tasmota',
      cmd: function (d, c) {
        var q = 'cmnd=' + encodeURIComponent(c) + (d.user ? '&user=' + encodeURIComponent(d.user) + '&password=' + encodeURIComponent(d.password || '') : '');
        return httpJson('http://' + d.host + '/cm?' + q, 'GET', null, null, 3000);
      },
      read: function (d) {
        return this.cmd(d, 'State').then(function (st) {
          var p = st.POWER || st.POWER1 || 'OFF', rgb = [255, 241, 214], bri = Math.round((+st.Dimmer || 100) * 2.55);
          if (st.HSBColor) { var h = String(st.HSBColor).split(',').map(Number); rgb = hsv2rgb(h[0] / 360, h[1] / 100); bri = Math.round(h[2] * 2.55); }
          return [solidState(p === 'ON', bri, rgb), brandInfo(d, 'Tasmota', d.name)];
        });
      },
      write: function (d, on, bri, rgb) {
        if (!on || bri <= 0) return this.cmd(d, 'Power 0');
        var hs = rgb2hsv(rgb);
        return this.cmd(d, 'Backlog Power 1; HSBColor ' + (Math.round(hs[0] * 360) % 360) + ',' + Math.round(hs[1] * 100) + ',' + Math.max(1, Math.round(bri / 2.55)));
      }
    },
    esphome: {
      label: 'ESPHome',
      read: function (d) {
        return httpJson('http://' + d.host + '/light/' + d.entity, 'GET', null, null, 3000).then(function (r) {
          var c = r.color || null;
          return [solidState(String(r.state).toUpperCase() === 'ON', r.brightness == null ? 255 : r.brightness, c ? [c.r, c.g, c.b] : [255, 241, 214]), brandInfo(d, 'ESPHome', r.name || d.name)];
        });
      },
      write: function (d, on, bri, rgb, tt) {
        var q = on && bri > 0 ? 'turn_on?brightness=' + bri + '&r=' + rgb[0] + '&g=' + rgb[1] + '&b=' + rgb[2] : 'turn_off?';
        if (tt != null) q += '&transition=' + tt / 10;
        return httpJson('http://' + d.host + '/light/' + d.entity + '/' + q, 'POST', {}, null, 4000);
      }
    },
    ha: {
      label: 'Home Assistant',
      states: function (d) {
        var k = d.host + d.token, hit = haCache[k];
        if (hit && Date.now() - hit[0] < 1000) return Promise.resolve(hit[1]);
        return httpJson(d.host + '/api/states', 'GET', null, { Authorization: 'Bearer ' + d.token }, 4000).then(function (list) {
          var by = {};
          (list || []).forEach(function (e) { by[e.entity_id] = e; });
          haCache[k] = [Date.now(), by];
          return by;
        });
      },
      read: function (d) {
        return this.states(d).then(function (by) {
          var e = by[d.entity];
          if (!e) throw new Error("Home Assistant doesn't have " + d.entity + ' any more');
          if (e.state === 'unavailable' || e.state === 'unknown') throw new Error("Home Assistant says it's " + e.state);
          var a = e.attributes || {}, rgb = a.rgb_color ? a.rgb_color.slice(0, 3) : a.hs_color ? hsv2rgb(a.hs_color[0] / 360, a.hs_color[1] / 100) :
            a.color_temp_kelvin ? kelvinRgb(a.color_temp_kelvin) : [255, 241, 214];
          return [solidState(e.state === 'on', a.brightness || (e.state === 'on' ? 255 : 0), rgb), brandInfo(d, 'Home Assistant', a.friendly_name, { product: 'Home Assistant' })];
        });
      },
      write: function (d, on, bri, rgb, tt) {
        return this.states(d).then(function (by) {
          var a = ((by[d.entity] || {}).attributes) || {}, body = { entity_id: d.entity }, svc = on && bri > 0 ? 'turn_on' : 'turn_off';
          if (tt != null) body.transition = tt / 10;
          if (svc === 'turn_on') {
            body.brightness = bri;
            if ((a.supported_color_modes || []).some(function (m) { return ['rgb', 'rgbw', 'rgbww', 'hs', 'xy'].indexOf(m) >= 0; })) body.rgb_color = rgb.slice(0, 3);
          }
          delete haCache[d.host + d.token];
          return httpJson(d.host + '/api/services/light/' + svc, 'POST', body, { Authorization: 'Bearer ' + d.token }, 5000);
        });
      }
    }
  };
  function readState(d) { return kindOf(d) === 'wled' ? wled(d.host, '/json/state') : DRIVERS[kindOf(d)].read(d).then(function (r) { return r[0]; }); }
  function keep(rec) {
    var old = db.devices[rec.id] || {}, isNew = !old.id;
    if (old.alias) rec.alias = old.alias;
    db.devices[rec.id] = rec;
    save('devices');
    return pollOne(rec.id).then(function () { return [rec.id, isNew]; });
  }
  function addBrand(b) {
    var kind = b.kind, host;
    if (!DRIVERS[kind]) throw ApiError(kind + ' lights need the hub (the browser can\'t talk to them)');
    if (kind === 'ha') {
      var url = String(b.host || '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\//.test(url)) url = 'http://' + url;
      if (/^http:\/\/[^/:]+$/.test(url)) url += ':8123';
      var token = String(b.token || '').trim();
      if (!token) throw ApiError('Paste a long-lived access token (Home Assistant: your profile > Security)');
      return httpJson(url + '/api/states', 'GET', null, { Authorization: 'Bearer ' + token }, 6000).catch(function (e) {
        throw ApiError(e.status === 401 ? 'Home Assistant rejected the token' : "Couldn't reach Home Assistant from this page. Add this site to cors_allowed_origins in Home Assistant's configuration.yaml (http:), or use the hub.");
      }).then(function (states) {
        var lights = states.filter(function (e) { return /^light\./.test(e.entity_id); });
        if (b.entities == null) return { lights: lights.map(function (e) { return { entity: e.entity_id, name: (e.attributes || {}).friendly_name || e.entity_id, state: e.state }; }) };
        return Promise.all(lights.filter(function (e) { return b.entities.indexOf(e.entity_id) >= 0; }).map(function (e) {
          return keep({ id: 'ha:' + e.entity_id, kind: 'ha', host: url, token: token, entity: e.entity_id, name: (e.attributes || {}).friendly_name || e.entity_id });
        }));
      });
    }
    host = cleanHost(b.host);
    if (kind === 'hue') {
      return httpJson('http://' + host + '/api', 'POST', { devicetype: 'r2z_aurora#web' }, null, 5000).then(function (r) {
        var err = r && r[0] && r[0].error;
        if (err) throw ApiError(err.type === 101 ? 'Press the round button on top of the Hue Bridge, then tap Pair within 30 seconds' : 'Hue Bridge: ' + err.description);
        var user = r[0].success.username;
        return Promise.all([httpJson('http://' + host + '/api/' + user + '/config'), httpJson('http://' + host + '/api/' + user + '/lights')]).then(function (x) {
          var bid = String(x[0].bridgeid || host).toLowerCase();
          return Promise.all(Object.keys(x[1]).sort().map(function (n) {
            return keep({ id: 'hue:' + bid + ':' + n, kind: 'hue', host: host, user: user, light: n, name: x[1][n].name || 'Hue ' + n });
          }));
        });
      });
    }
    if (kind === 'nanoleaf') {
      if (host.indexOf(':') < 0) host += ':16021';
      return httpJson('http://' + host + '/api/v1/new', 'POST', {}, null, 5000).catch(function (e) {
        throw ApiError(e.status === 403 ? 'Hold the Nanoleaf power button for 5-7 seconds until the lights flash, then tap Pair' : e.message);
      }).then(function (r) {
        return httpJson('http://' + host + '/api/v1/' + r.auth_token + '/').then(function (info) {
          return Promise.all([keep({ id: 'nanoleaf:' + (info.serialNo || host), kind: 'nanoleaf', host: host, token: r.auth_token, name: info.name || 'Nanoleaf' })]);
        });
      });
    }
    if (kind === 'tasmota') {
      var rec = { id: 'tasmota:' + host, kind: 'tasmota', host: host, name: host };
      if (b.user) { rec.user = b.user; rec.password = b.password || ''; }
      return DRIVERS.tasmota.cmd(rec, 'Status').then(function (st) {
        if (!st || !st.Status) throw ApiError('No Tasmota device answered at ' + host);
        rec.name = (st.Status.FriendlyName || [])[0] || st.Status.DeviceName || host;
        return Promise.all([keep(rec)]);
      });
    }
    if (kind === 'esphome') {
      if (!b.entity) throw ApiError("Type the light's id as ESPHome shows it (e.g. porch_rgb). The web edition can't list them; the hub can.");
      return Promise.all([keep({ id: 'esphome:' + host + ':' + b.entity, kind: 'esphome', host: host, entity: String(b.entity).replace(/^light-/, ''), name: b.entity })]);
    }
  }
  var syncSig = {}, syncNow = {};
  function liveSync() {
    db.groups.forEach(function (g) {
      var lead = g.leader, l = live[lead];
      if (!lead || (g.members || []).indexOf(lead) < 0 || !l || !l.online || !l.state) return;
      var look = lookPayload(l.state), sig = JSON.stringify(look);
      if (syncSig[g.id] === sig && !syncNow[g.id]) return;
      var first = !(g.id in syncSig) && !syncNow[g.id];
      syncSig[g.id] = sig;
      delete syncNow[g.id];
      if (first) return;
      var per = {};
      g.members.forEach(function (m) { if (m !== lead && live[m] && live[m].online) per[m] = look; });
      if (Object.keys(per).length) apply(per, false);
    });
  }

  // ---------------------------------------------------------------- the hub, in this browser
  var live = {}, metaCache = {}, presetCache = {}, jobs = {}, undoRec = null, releasesCache = [0, null], lastPoll = 0, polling = null;

  function liveOf(id) { return live[id] || (live[id] = { online: false, state: {}, info: {}, fails: 0 }); }
  function dev(id) { var d = db.devices[id]; if (!d) throw ApiError('Unknown device ' + id, 404); return d; }
  function pollOne(id) {
    var d = db.devices[id];
    if (!d) return Promise.resolve();
    var l = liveOf(id);
    if (kindOf(d) !== 'wled') return DRIVERS[kindOf(d)].read(d).then(function (r) {
      l.state = r[0]; l.info = r[1]; l.online = true; l.fails = 0; l.error = null;
    }, function (e) { l.fails++; l.error = e.message; if (l.fails >= 2) l.online = false; });
    return wled(d.host, '/json/si', null, 2500).then(function (si) {
      l.state = si.state || {};
      l.info = slimInfo(si.info || {});
      l.online = true; l.fails = 0; l.error = null;
      if (l.info.name && l.info.name !== d.name) { d.name = l.info.name; save('devices'); }
    }, function (e) {
      l.fails++;
      l.error = e.message;
      if (l.fails >= 2) l.online = false;
    });
  }
  function pollAll() {
    if (!polling) polling = Promise.all(Object.keys(db.devices).map(pollOne)).then(function () { lastPoll = Date.now(); polling = null; liveSync(); });
    return polling;
  }
  function view(id) {
    var d = db.devices[id], l = live[id] || {}, info = l.info || {};
    return { id: id, host: d.host, kind: kindOf(d), name: info.name || d.name || d.host, online: !!l.online, error: l.error || null, state: slimState(l.state), info: info };
  }
  function views() {
    return Object.keys(db.devices).map(view).sort(function (a, b) { return (a.name || '').toLowerCase() < (b.name || '').toLowerCase() ? -1 : 1; });
  }
  function upsert(host, info) {
    var id = (info.mac || '').toLowerCase() || host, isNew = !(id in db.devices);
    db.devices[id] = { id: id, host: host, name: info.name || host };
    save('devices');
    Object.assign(liveOf(id), { online: true, fails: 0, info: slimInfo(info), error: null });
    return [id, isNew];
  }
  function fanOut(targets, fn) {
    var ids = targets.filter(function (t, i) { return targets.indexOf(t) === i; }), out = {};
    return Promise.all(ids.map(function (id) {
      var d = db.devices[id];
      if (!d) { out[id] = { ok: false, error: 'unknown device' }; return; }
      return Promise.resolve().then(function () { return fn(id, d); }).then(function () { out[id] = { ok: true }; },
        function (e) { out[id] = { ok: false, error: e.message || String(e) }; });
    })).then(function () { return out; });
  }
  function pushState(id, d, st) {
    if (kindOf(d) !== 'wled') {
      var w = wanted(st, liveOf(id).state);
      return DRIVERS[kindOf(d)].write(d, w[0], w[1], w[2], w[3]).then(function () { liveOf(id).state = solidState(w[0], w[1], w[2]); liveOf(id).online = true; });
    }
    return wled(d.host, '/json/state', Object.assign({}, st, { v: true })).then(function (resp) {
      if (resp && typeof resp === 'object' && resp.seg) { liveOf(id).state = resp; liveOf(id).online = true; }
      else if (resp && resp.error) throw new Error('device error ' + resp.error);
    });
  }
  function apply(per, recordUndo) {
    var before = {};
    if (recordUndo !== false) Object.keys(per).forEach(function (i) { if (live[i] && live[i].online && live[i].state) before[i] = clone(live[i].state); });
    var undoId = Object.keys(before).length ? uid() : null;
    if (undoId) undoRec = { id: undoId, states: before };
    return fanOut(Object.keys(per), function (i, d) { return pushState(i, d, per[i]); }).then(function (results) {
      var states = {};
      Object.keys(per).forEach(function (i) { states[i] = slimState((live[i] || {}).state); });
      if (db.groups.some(function (g) { return g.leader && g.leader in per; })) setTimeout(liveSync, 0);   // followers match straight away
      return { results: results, states: states, undo: undoId };
    });
  }
  function getCfg(id) {
    if (kindOf(dev(id)) !== 'wled') return Promise.reject(ApiError('Settings are only for WLED lights'));
    return wled(dev(id).host, '/json/cfg', null, 8000).then(function (c) {
      if (!c || typeof c !== 'object') throw ApiError(view(id).name + ' did not return its settings', 502);
      return c;
    });
  }
  function pushCfg(d, patch, reboot, pin) {
    if (kindOf(d) !== 'wled') return Promise.reject(new Error('only for WLED lights'));
    patch = Object.assign({}, patch);
    return wled(d.host, '/json/cfg', null, 8000).then(function (cur) {
      // Newer WLED clears linked ESP-NOW remotes on every cfg POST unless they are re-sent.
      var nw = cur && cur.nw;
      if (nw && 'linked_remote' in nw && !('linked_remote' in (patch.nw || {}))) patch.nw = Object.assign({}, patch.nw || {}, { linked_remote: nw.linked_remote });
      if (pin) patch.pin = pin;
      return wled(d.host, '/json/cfg', patch, 10000).catch(function (e) {
        if (e.status === 401) throw new Error(pin ? 'settings PIN rejected' : 'device needs its settings PIN');
        throw e;
      });
    }).then(function (resp) {
      if (resp && resp.error) throw new Error('device error ' + resp.error);
      if (reboot) return rebootDev(d);
    });
  }
  function rebootDev(d) { return wled(d.host, '/json/state', { rb: true }, 3000).catch(function () {}); }
  function pinFor(body, id) { var p = body.pins && typeof body.pins === 'object' ? body.pins : {}; return p[id] || body.pin || null; }

  function netSummary(id) {
    return getCfg(id).then(function (cfg) {
      var ins = (cfg.nw || {}).ins || [{}], f = ins[0] || {}, ip = ipStr(f.ip), ap = cfg.ap || {};
      return { ssid: f.ssid || '', networks: ins.map(function (x) { return x.ssid || ''; }), 'static': ip !== '' && ip !== '0.0.0.0', ip: ip,
        gw: ipStr(f.gw), sn: ipStr(f.sn), ap: ap.ssid || '', apBehav: ap.behav, mdns: (cfg.id || {}).mdns || '', otaLock: !!(cfg.ota || {}).lock };
    });
  }
  function networkUpdate(targets, wifi, ap, plan, reboot, pinOf) {
    var statics = targets.filter(function (i) { return (plan[i] || {}).mode === 'static'; }).map(function (i) { return plan[i].ip; });
    if (statics.some(function (x, i) { return statics.indexOf(x) !== i; })) throw ApiError('Two devices were given the same static IP');
    var newHosts = {};
    return backup(targets, 'before-network').then(function (b) {
      return fanOut(targets, function (id, d) {
        return getCfg(id).then(function (cfg) {
          var ins = ((cfg.nw || {}).ins || []).map(function (x) { return omit(x, ['pskl']); });
          if (!ins.length) ins = [{}];
          var changed = false;
          if (wifi) {
            var entry = {};
            if (wifi.ssid) entry.ssid = wifi.ssid;
            if (wifi.psk) entry.psk = wifi.psk;
            if (wifi.mode === 'add') {
              var ver = (liveOf(id).info || {}).ver;
              if (verLess(verTuple(ver), [0, 15])) throw new Error('extra Wi-Fi networks need WLED 0.15+ (device has ' + ver + ')');
              var same = ins.filter(function (x) { return x.ssid === entry.ssid; });
              if (same.length) Object.assign(same[0], entry);
              else if (ins.length >= 3) throw new Error('device already has 3 Wi-Fi networks');
              else ins.push(Object.assign(entry, { ip: [0, 0, 0, 0], gw: [0, 0, 0, 0], sn: [255, 255, 255, 0] }));
            } else Object.assign(ins[0], entry);
            changed = true;
          }
          var p = plan[id] || {};
          if (p.mode === 'dhcp') { Object.assign(ins[0], { ip: [0, 0, 0, 0], gw: [0, 0, 0, 0], sn: [255, 255, 255, 0] }); changed = true; }
          else if (p.mode === 'static') {
            Object.assign(ins[0], { ip: ipArr(p.ip), gw: ipArr(p.gw, 'gateway'), sn: ipArr(p.sn || '255.255.255.0', 'subnet mask') });
            changed = true;
          }
          var patch = {};
          if (changed) patch.nw = { ins: ins };
          if (ap) patch.ap = ap;
          if (!Object.keys(patch).length) throw new Error('nothing to change');
          return pushCfg(d, patch, reboot, pinOf(id)).then(function () {
            if (p.mode === 'static' && reboot) {
              var port = d.host.indexOf(':') >= 0 ? d.host.split(':')[1] : null;
              newHosts[id] = p.ip.trim() + (port ? ':' + port : '');
            }
          });
        });
      }).then(function (results) {
        Object.keys(newHosts).forEach(function (id) { if (db.devices[id]) db.devices[id].host = newHosts[id]; });
        if (Object.keys(newHosts).length) save('devices');
        return { results: results, backup: b.backup };
      });
    });
  }

  // ---- backups: cfg.json + presets.json of each light, kept in this browser (IndexedDB)
  function stamp() {
    var d = new Date(), z = function (n) { return (n < 10 ? '0' : '') + n; };
    return '' + d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '-' + z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds());
  }
  function backup(targets, label) {
    var name = stamp() + (label ? '-' + label : ''), devices = {};
    return fanOut(targets, function (id, d) {
      requireWled(d);
      return wledFetch(d.host, '/cfg.json', { method: 'GET' }, 8000).then(function (r) {
        JSON.parse(r.text);
        return r.text;
      }).catch(function () { return getCfg(id).then(function (c) { return JSON.stringify(c); }); }).then(function (cfg) {
        return wledFetch(d.host, '/presets.json', { method: 'GET' }, 8000).then(function (r) { JSON.parse(r.text); return r.text; }, function () { return null; })
          .catch(function () { return null; }).then(function (presets) {
            devices[id] = { name: view(id).name, host: d.host, ver: (liveOf(id).info || {}).ver, cfg: cfg, presets: presets };
          });
      });
    }).then(function (results) {
      if (!Object.keys(devices).length) return { backup: null, results: results };
      return idbPut('backups', { name: name, created: Date.now() / 1000, label: label, devices: devices }).then(function () {
        return { backup: name, results: results };
      });
    });
  }
  function listBackups() {
    return idbAll('backups').then(function (all) {
      return (all || []).map(function (b) {
        return { name: b.name, created: b.created, label: b.label,
          devices: Object.keys(b.devices).map(function (k) { return { id: k, name: b.devices[k].name }; }) };
      }).sort(function (a, b) { return (b.created || 0) - (a.created || 0); });
    });
  }
  function restore(name, ids, withPresets, pinOf) {
    return idbGet('backups', name).then(function (b) {
      if (!b) throw ApiError('Backup not found', 404);
      return fanOut(ids, function (id, d) {
        requireWled(d);
        var saved = b.devices[id];
        if (!saved) throw new Error('not in this backup');
        var files = (withPresets && saved.presets ? [['presets.json', saved.presets]] : []).concat([['cfg.json', saved.cfg]]);   // cfg.json last: it reboots
        var chain = pinOf(id) ? pushCfg(d, {}, false, pinOf(id)) : Promise.resolve();
        files.forEach(function (f) {
          chain = chain.then(function () {
            return wledUpload(d.host, '/upload', 'data', f[0], new Blob([f[1]], { type: 'application/json' }), 30000).then(function (r) {
              if (r.status !== 200) throw new Error(f[0] + ': HTTP ' + r.status + ' ' + stripHtml(r.text).slice(0, 80));
            });
          });
        });
        return chain.then(function () { delete presetCache[id]; });
      }).then(function (results) { return { results: results }; });
    });
  }

  // ---- effects, palettes, presets
  function getMeta(id) {
    if (kindOf(dev(id)) !== 'wled') return Promise.resolve({ eff: ['Solid'], pal: ['Default'], fxdata: [''], palx: {} });
    var d = dev(id), key = id + '|' + (liveOf(id).info || {}).ver;
    if (metaCache[key]) return Promise.resolve(metaCache[key]);
    return Promise.all([wled(d.host, '/json/eff'), wled(d.host, '/json/pal'), wled(d.host, '/json/fxdata').catch(function () { return []; })]).then(function (r) {
      metaCache[key] = { eff: Array.isArray(r[0]) ? r[0] : [], pal: Array.isArray(r[1]) ? r[1] : [], fxdata: Array.isArray(r[2]) ? r[2] : [] };
      return metaCache[key];
    });
  }
  function palettes(id) {
    return getMeta(id).then(function (meta) {
      if (meta.palx) return meta.palx;
      var host = dev(id).host, out = {};
      function page(n, last) {
        if (n > last || n >= 60) return Promise.resolve();
        return wled(host, '/json/palx?page=' + n, null, 6000).then(function (data) {
          if (!data || typeof data !== 'object') return;
          Object.assign(out, data.p || {});
          return page(n + 1, +(data.m || 0));
        }, function () {});
      }
      return page(0, 0).then(function () { meta.palx = out; return out; });
    });
  }
  function presetsOf(id) {
    var c = presetCache[id];
    if (c && Date.now() - c[0] < 30000) return Promise.resolve(c[1]);
    if (kindOf(dev(id)) !== 'wled') return Promise.resolve([]);
    return wled(dev(id).host, '/presets.json', null, 6000).then(function (data) {
      var out = [];
      if (data && typeof data === 'object') Object.keys(data).forEach(function (k) {
        var v = data[k];
        if (k === '0' || !v || typeof v !== 'object' || !/^\d+$/.test(k)) return;
        out.push({ id: +k, name: v.n || 'Preset ' + k, pl: 'playlist' in v, look: presetLook(v) });
      });
      presetCache[id] = [Date.now(), out];
      return out;
    });
  }

  // ---- scenes
  function sceneColors(s) {
    var out = [];
    Object.keys(s.states).forEach(function (i) {
      var st = s.states[i];
      if (st.on === false) return;
      var segs = (st.seg || []).filter(function (g) { return g && typeof g === 'object'; });
      var seg = segs.filter(function (g) { return g.id === (st.mainseg || 0); })[0] || segs[0] || {}, col = (seg.col || [])[0];
      if (Array.isArray(col) && col.length >= 3) out.push(col[0] || col[1] || col[2] ? col.slice(0, 3) : [255, 241, 214]);
    });
    return out.slice(0, 6);
  }
  function sceneSummary(s) { return { id: s.id, name: s.name, created: s.created, devices: Object.keys(s.states), colors: sceneColors(s) }; }

  // ---- firmware
  function releases(force) {
    if (releasesCache[1] && !force && Date.now() - releasesCache[0] < 900000) return Promise.resolve(releasesCache[1]);
    return fetch('https://api.github.com/repos/wled/WLED/releases?per_page=8', { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (raw) {
        var data = raw.filter(function (r) { return !r.draft; }).map(function (r) {
          return { tag: r.tag_name, name: r.name, prerelease: r.prerelease, date: r.published_at,
            assets: (r.assets || []).filter(function (a) { return /\.bin(\.gz)?$/i.test(a.name); })
              .map(function (a) { return { name: a.name, url: a.browser_download_url, size: a.size }; }) };
        });
        releasesCache = [Date.now(), data];
        return data;
      });
  }
  function setOtaLock(d, locked, pass, pin) {
    return pushCfg(d, { ota: { lock: locked, psk: pass } }, false, pin).then(function () {
      return wled(d.host, '/json/cfg', null, 8000);
    }).then(function (c) {
      if (!!((c || {}).ota || {}).lock !== locked) throw new Error(locked ? 'could not re-lock OTA' : 'OTA password rejected by the device');
    });
  }
  function flashWorker(job, secrets) {
    // One light at a time: keeps Wi-Fi quiet and limits the damage of a bad image.
    var chain = Promise.resolve();
    job.items.forEach(function (item, n) {
      var pass = secrets[n][0], pin = secrets[n][1];
      chain = chain.then(function () {
        var d = db.devices[item.id], relock = false, old = ((liveOf(item.id).info || {}).ver) || '?';
        return Promise.resolve().then(function () {
          if (!d) throw new Error('device was removed');
          return idbGet('firmware', item.file);
        }).then(function (fw) {
          if (!fw) throw new Error('firmware file is gone');
          return wled(d.host, '/json/cfg', null, 8000).then(function (cfg) {
            if (cfg && (cfg.ota || {}).lock) {
              if (!pass) throw new Error('OTA is locked on this device: enter its OTA password');
              item.status = 'unlocking';
              return setOtaLock(d, false, pass, pin).then(function () { relock = true; });
            }
            if (pin) return pushCfg(d, {}, false, pin);   // sends the PIN so the device accepts the upload
          }).then(function () {
            item.status = 'uploading';
            return wledUpload(d.host, '/update', 'update', item.file, fw.blob);
          });
        }).then(function (r) {
          var text = stripHtml(r.text);
          if (r.status !== 200 || /fail|unlock|error|denied/i.test(text)) {
            if (/unlock ota/i.test(text)) throw new Error('OTA is locked on this device: enter its OTA password');
            if (/pin/i.test(text)) throw new Error('device needs its settings PIN');
            throw new Error('device replied ' + r.status + ': ' + (text.slice(0, 160) || 'no details'));
          }
          item.status = 'rebooting';
          var deadline = Date.now() + 90000;
          function wait() {
            return probe(d.host, 2000).then(function (info) {
              if (info) return info.ver;
              if (Date.now() > deadline) throw new Error('device did not come back within 90 s');
              return sleep(3000).then(wait);
            });
          }
          return sleep(6000).then(wait);
        }).then(function (ver) {
          item.status = 'done';
          item.msg = old + ' -> ' + ver;
          return pollOne(item.id);
        }).catch(function (e) {
          item.status = 'error';
          item.msg = e.message || String(e);
        }).then(function () {
          if (!relock) return;
          // Always restore the lock, also when flashing failed (the device may still be rebooting).
          var tries = 0;
          function again() {
            return setOtaLock(d, true, pass, pin).then(function () { item.msg += ' · OTA re-locked'; }, function () {
              if (++tries >= 5) { item.status = 'error'; item.msg += ' · WARNING: could not re-lock OTA, lock it in WLED security settings'; return; }
              return sleep(4000).then(again);
            });
          }
          return again();
        });
      });
    });
    chain.then(function () { job.done = true; });
  }

  // ---- discovery: probe every address of the subnets (the browser can't do mDNS)
  // A web page can't read the phone's own address, so the networks to scan are worked out: the networks of lights
  // already known, the phone's address if the browser reveals it, and whichever common home networks have a router.
  function knownNets() {
    var nets = [];
    Object.keys(db.devices).forEach(function (k) {
      var m = String(db.devices[k].host).match(/^(\d+\.\d+\.\d+)\.\d+/);
      if (m && nets.indexOf(m[1] + '.0/24') < 0) nets.push(m[1] + '.0/24');
    });
    return nets;
  }
  function subnetGuesses() { var k = knownNets(); return k.length ? k : ['found automatically']; }
  var HOME_NETS = ['192.168.0', '192.168.1', '192.168.2', '192.168.3', '192.168.4', '192.168.5', '192.168.8', '192.168.10', '192.168.11',
    '192.168.15', '192.168.20', '192.168.29', '192.168.31', '192.168.50', '192.168.68', '192.168.86', '192.168.88', '192.168.100',
    '192.168.123', '192.168.178', '192.168.188', '192.168.254', '192.168.43', '10.0.0', '10.0.1', '10.0.10', '10.1.1', '10.10.10',
    '172.16.0', '172.16.1', '172.20.10'];
  var PRIVATE_IP = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
  function webrtcNets() {   // most browsers hide the address behind a .local name, but some show it
    return new Promise(function (res) {
      var nets = {}, pc;
      try {
        pc = new RTCPeerConnection({ iceServers: [] });
        pc.createDataChannel('x');
        pc.onicecandidate = function (e) {
          var m = e.candidate && /(\d+\.\d+\.\d+)\.\d+/.exec(e.candidate.candidate);
          if (m && PRIVATE_IP.test(m[0])) nets[m[1] + '.0/24'] = true;
        };
        pc.createOffer().then(function (o) { return pc.setLocalDescription(o); }).catch(function () {});
      } catch (e) { return res([]); }
      setTimeout(function () { try { pc.close(); } catch (e) {} res(Object.keys(nets)); }, 1500);
    });
  }
  // Something answered at ip: a web page (opaque reply) or a quick refusal. Silence until the timeout means nobody is there.
  function answers(ip, timeout) {
    var t0 = Date.now(), ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, timeout);
    return fetch('http://' + ip + '/', { mode: 'no-cors', cache: 'no-store', signal: ctl.signal }).then(function () { return true; }, function (e) {
      return !(e && e.name === 'AbortError') && Date.now() - t0 < timeout * 0.7;
    }).then(function (v) { clearTimeout(t); return v; });
  }
  function localAccess() {   // Chrome's "access devices on your local network" permission
    if (!navigator.permissions || !navigator.permissions.query) return Promise.resolve('unknown');
    return navigator.permissions.query({ name: 'local-network-access' }).catch(function () {
      return navigator.permissions.query({ name: 'local-network' });
    }).then(function (p) { return p.state; }, function () { return 'unknown'; });
  }
  var access = 'unknown';
  function findNets() {
    return localAccess().then(function (state) {
      access = state;
      // While the browser asks for permission, requests wait; let the first one take as long as the answer.
      return state === 'prompt' ? answers('192.168.1.1', 30000) : null;
    }).then(function () {
      var tries = [];
      HOME_NETS.forEach(function (n) { tries.push([n, n + '.1'], [n, n + '.254']); });
      return Promise.all(tries.map(function (t) { return answers(t[1], 1500).then(function (ok) { return ok ? t[0] + '.0/24' : null; }); }))
        .then(function (r) {
          var hits = r.filter(Boolean);
          // Nearly everything "answering" means the browser is refusing every request: fall back to the usual networks.
          if (hits.length > tries.length / 2) return ['192.168.1.0/24', '192.168.0.0/24', '10.0.0.0/24'];
          return hits.filter(function (n, i) { return hits.indexOf(n) === i; });
        });
    }).then(function (routers) {
      return webrtcNets().then(function (own) {
        var nets = [];
        own.concat(knownNets(), routers).forEach(function (n) { if (nets.indexOf(n) < 0) nets.push(n); });
        return nets.slice(0, 8);
      });
    });
  }
  function hostsOf(net) {
    var m = String(net).trim().match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)(?:\/(\d+))?$/);
    if (!m) throw ApiError('Invalid subnet: ' + net);
    var bits = m[5] === undefined ? 24 : +m[5];
    if (bits < 22) throw ApiError('Subnet ' + net + ' is too large (max /22)');
    var base = ((+m[1] << 24) >>> 0) + (+m[2] << 16) + (+m[3] << 8) + (+m[4]), size = Math.pow(2, 32 - bits), start = base - (base % size), out = [];
    for (var a = start + 1; a < start + size - 1; a++) out.push([a >>> 24 & 255, a >>> 16 & 255, a >>> 8 & 255, a & 255].join('.'));
    return out;
  }
  var scanning = false;
  function discover(subnets) {
    if (scanning) throw ApiError('A scan is already running', 409);
    scanning = true;
    return (subnets && subnets.length ? Promise.resolve(subnets) : findNets()).then(function (nets) {
      if (!nets.length) throw ApiError("Couldn't find your home network. Type its range, e.g. 192.168.1.0/24 (the first three numbers of a light's IP address, then .0/24).");
      return scanNets(nets);
    }).then(function (r) {
      if (!r.found.length && access === 'denied') throw ApiError('No lights found. This site may be blocked from your local network: allow "Local network access" in the site settings (the icon left of the address), then scan again.', 403);
      return r;
    }).then(function (r) { scanning = false; return r; }, function (e) { scanning = false; throw e; });
  }
  function scanNets(nets) {
    var hosts = [];
    nets.forEach(function (n) { hostsOf(n).forEach(function (h) { if (hosts.indexOf(h) < 0) hosts.push(h); }); });
    var known = Object.keys(db.devices).map(function (k) { return db.devices[k].host; }), found = [], next = 0;
    function worker() {
      if (next >= hosts.length) return Promise.resolve();
      var h = hosts[next++];
      return probe(h, 1500).then(function (info) {
        if (info) { var r = upsert(h, info); found.push({ id: r[0], host: h, name: info.name, 'new': r[1] && known.indexOf(h) < 0 }); }
      }).then(worker);
    }
    var pool = [];
    for (var i = 0; i < 48; i++) pool.push(worker());
    return Promise.all(pool).then(function () {
      return Promise.all(found.map(function (f) { return pollOne(f.id); }));
    }).then(function () {
      return { subnets: nets, found: found, 'new': found.filter(function (f) { return f['new']; }).length };
    });
  }

  // ---- problem reports & ideas: sent straight to GitHub with a key kept in this browser, or opened in GitHub
  var DOCS = {};
  function doc(name) {
    if (DOCS[name] !== undefined) return Promise.resolve(DOCS[name]);
    return fetch(name, { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }, function () { return ''; })
      .then(function (t) { DOCS[name] = t; return t; });
  }
  function appVersion() {
    return doc('CHANGELOG.md').then(function (t) {
      var m = t.match(/^## \[(\d[^\]]*)\](?:\s*-\s*(\S+))?/m);
      return m ? [m[1], m[2] || null] : ['dev', null];
    });
  }
  function githubApi(token, method, path, body) {
    return fetch('https://api.github.com' + path, { method: method, body: body ? JSON.stringify(body) : undefined,
      headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' } })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) {
          if (r.ok) return data;
          var msg = { 401: 'GitHub rejected the key (expired or revoked?). Connect a new one.',
            403: "The GitHub key isn't allowed to create issues there. Give it Issues: Read and write.",
            404: "GitHub can't find that repository with this key. Check the name and the key's repository access." }[r.status];
          throw ApiError(msg || 'GitHub said: ' + (data.message || 'HTTP ' + r.status), r.status);
        });
      }, function () { throw ApiError("Couldn't reach GitHub. It will be sent when you're back online.", 503); });
  }
  function reportBody(r) {
    var c = r.context || {}, rows = [['Type', (REPORT_KINDS[r.kind] || ['Report'])[0]], ['From', r.by], ['App', c.app], ['Page', c.page], ['Screen', c.screen],
      ['Browser', c.browser], ['Hub', c.hub], ['Lights', c.lights], ['Reported', new Date(r.created * 1000).toISOString().slice(0, 16).replace('T', ' ')]];
    return (r.details || '_No details given._') + '\n\n---\n| | |\n|---|---|\n' +
      rows.filter(function (x) { return x[1]; }).map(function (x) { return '| ' + x[0] + ' | ' + String(x[1]).replace(/\|/g, '/') + ' |'; }).join('\n') +
      '\n\n<sub>Sent from R²z Aurora WLED</sub>';
  }
  function reportGithub() {
    var k = db.reportKey, repo = k.repo || REPORT_REPO;
    return k.token ? { repo: repo, connected: true, via: 'key', keyEnd: k.token.slice(-4) } : { repo: repo, connected: false, via: null };
  }
  function reportList() {
    var repo = reportGithub().repo;
    return db.reports.map(function (r) {
      var o = Object.assign({}, r);
      if (o.status !== 'sent') o.openUrl = 'https://github.com/' + repo + '/issues/new?labels=' + encodeURIComponent(REPORT_KINDS[r.kind][1].join(',')) +
        '&title=' + encodeURIComponent(r.title) + '&body=' + encodeURIComponent(reportBody(r).slice(0, 6000));
      return o;
    }).reverse();
  }
  var sending = null;
  function sendReports() {
    var token = db.reportKey.token;
    if (!token) return Promise.resolve();
    if (sending) return sending;
    var repo = reportGithub().repo, waiting = db.reports.filter(function (r) { return r.status !== 'sent'; }), stop = false;
    sending = waiting.reduce(function (chain, r) {
      return chain.then(function () {
        if (stop) return;
        var payload = { title: r.title, body: reportBody(r), labels: REPORT_KINDS[r.kind][1] };
        return githubApi(token, 'POST', '/repos/' + repo + '/issues', payload).catch(function (e) {
          if (e.code !== 422) throw e;
          delete payload.labels;
          return githubApi(token, 'POST', '/repos/' + repo + '/issues', payload);
        }).then(function (issue) {
          Object.assign(r, { status: 'sent', issue: issue.number, url: issue.html_url, error: null, sent: Date.now() / 1000 });
          save('reports');
        }, function (e) {
          r.error = e.message;
          save('reports');
          if ([401, 403, 404, 503].indexOf(e.code) >= 0) stop = true;
        });
      });
    }, Promise.resolve()).then(function () { sending = null; });
    return sending;
  }
  setInterval(function () { sendReports(); }, 300000);
  function lightsSummary() {
    var counts = {};
    Object.keys(db.devices).forEach(function (i) {
      var info = liveOf(i).info || {}, k = (info.release || info.arch || 'unknown chip') + ' ' + (info.ver || '?');
      counts[k] = (counts[k] || 0) + 1;
    });
    return Object.keys(counts).sort().map(function (k) { return counts[k] > 1 ? k + ' x' + counts[k] : k; }).join(', ') || 'none';
  }

  // ---------------------------------------------------------------- routes (same paths and replies as server.py)
  function idList(v, name) {
    if (!Array.isArray(v) || v.some(function (x) { return typeof x !== 'string'; })) throw ApiError((name || 'targets') + ' must be a list of device ids');
    return v;
  }
  var R = {};
  R['GET /api/devices'] = function () {
    var first = !lastPoll, p = Date.now() - lastPoll > 2500 ? pollAll() : Promise.resolve();
    return (first ? p : Promise.resolve()).then(function () { return { devices: views(), groups: db.groups }; });
  };
  R['POST /api/devices/add'] = function (q, b) {
    var host = cleanHost(b.host);
    return probe(host, 4000).then(function (info) {
      if (!info) throw ApiError('No WLED device answered at ' + host + " (or the browser blocked it: allow Local network access)");
      var r = upsert(host, info);
      return pollOne(r[0]).then(function () { return { id: r[0], 'new': r[1] }; });
    });
  };
  R['POST /api/devices/remove'] = function (q, b) {
    delete db.devices[b.id];
    delete live[b.id];
    save('devices');
    db.groups.forEach(function (g) { g.members = (g.members || []).filter(function (m) { return m !== b.id; }); });
    save('groups');
    return { ok: true };
  };
  R['POST /api/devices/rename'] = function (q, b) {
    var name = String(b.name || '').trim().slice(0, 32);
    if (!name) throw ApiError('Name required');
    var d = dev(b.id);
    if (kindOf(d) !== 'wled') { d.alias = name; save('devices'); return pollOne(d.id).then(function () { return { ok: true }; }); }
    return pushCfg(d, { id: { name: name } }, false, pinFor(b, d.id)).then(function () { return pollOne(d.id); }).then(function () { return { ok: true }; });
  };
  R['GET /api/about'] = function () {
    return Promise.all([doc('CHANGELOG.md'), doc('LICENSE'), appVersion()]).then(function (r) {
      return { version: r[2][0], released: r[2][1], changelog: r[0], license: r[1], python: '', os: '', started: STARTED,
        devices: Object.keys(db.devices).length, packaged: false, standalone: true };
    });
  };
  R['GET /api/reports'] = function () { return { reports: reportList(), github: reportGithub() }; };
  R['POST /api/reports'] = function (q, b) {
    if (!REPORT_KINDS[b.kind]) throw ApiError('Choose what kind of report this is');
    var title = String(b.title || '').trim();
    if (!title) throw ApiError('Give it a short title');
    var c = b.context || {};
    return appVersion().then(function (v) {
      var r = { id: uid(), created: Date.now() / 1000, kind: b.kind, title: title.slice(0, 120), details: String(b.details || '').trim().slice(0, 8000),
        by: String(b.by || '').trim().slice(0, 60), status: 'waiting', error: null,
        context: { app: v[0] + ' (GitHub Pages, no hub)', page: String(c.page || '').slice(0, 40), screen: String(c.screen || '').slice(0, 60),
          browser: String(c.browser || '').slice(0, 200), hub: 'none: runs in the browser', lights: lightsSummary() } };
      db.reports.push(r);
      db.reports = db.reports.slice(-300);
      save('reports');
      return sendReports().then(function () {
        return { report: reportList().filter(function (x) { return x.id === r.id; })[0] || r, github: reportGithub() };
      });
    });
  };
  R['POST /api/reports/send'] = function () { return sendReports().then(function () { return { reports: reportList(), github: reportGithub() }; }); };
  R['POST /api/reports/delete'] = function (q, b) {
    db.reports = db.reports.filter(function (r) { return r.id !== b.id; });
    save('reports');
    return { reports: reportList() };
  };
  R['POST /api/reports/github'] = function (q, b) {
    if (b.disconnect) { db.reportKey = {}; save('reportKey'); return { github: reportGithub() }; }
    var repo = String(b.repo || REPORT_REPO).trim().replace(/^\/+|\/+$/g, '');
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw ApiError('Repository should look like owner/name');
    var token = String(b.token || '').trim() || db.reportKey.token;
    if (!token) throw ApiError('Paste the GitHub key first');
    return githubApi(token, 'GET', '/repos/' + repo).then(function (info) {
      if (info.has_issues === false) throw ApiError('Issues are switched off for ' + repo);
      db.reportKey = { token: token, repo: repo };
      save('reportKey');
      sendReports();
      return { github: reportGithub() };
    });
  };
  R['GET /api/hub'] = function () {
    var url = location.origin + location.pathname.replace(/index\.html$/, '');
    return { addresses: [{ url: url, ip: '', iface: '', network: '', warnings: [] }] };
  };
  R['GET /api/subnets'] = function () { return { subnets: subnetGuesses() }; };
  R['POST /api/discover'] = function (q, b) {
    return discover((b.subnets || []).map(function (s) { return String(s).trim(); }).filter(Boolean));
  };
  R['POST /api/state'] = function (q, b) {
    var per;
    if ('perDevice' in b) {
      if (!b.perDevice || typeof b.perDevice !== 'object') throw ApiError('perDevice must be an object');
      per = b.perDevice;
    } else {
      if (!b.state || typeof b.state !== 'object') throw ApiError('state must be an object');
      per = {};
      idList(b.targets).forEach(function (t) { per[t] = b.state; });
    }
    return apply(per);
  };
  R['POST /api/undo'] = function (q, b) {
    if (!undoRec || undoRec.id !== b.id) throw ApiError('That change can no longer be undone (something else changed since)', 409);
    var per = {};
    Object.keys(undoRec.states).forEach(function (i) { if (db.devices[i]) per[i] = fullPayload(undoRec.states[i], (live[i] || {}).state); });
    return apply(per);
  };
  R['GET /api/prefs'] = function () { return { prefs: db.prefs }; };
  // Pixel sync streams over UDP, which a web page can't send.
  // Schedules need something always running; the web edition offers light health from what it can see while open.
  R['GET /api/automation'] = function () { return { schedules: [], location: null, phones: [], next: [], fading: [], sun: null, clock: '', unavailable: true }; };
  R['POST /api/automation'] = function () { throw ApiError('Schedules need the hub (a web page only runs while it is open)'); };
  R['GET /api/health'] = function () {
    return { lights: Object.keys(db.devices).map(function (id) {
      var v = view(id), info = v.info || {};
      return { id: id, name: v.name, kind: v.kind, online: v.online, signal: info.signal, uptime: info.uptime, ver: info.ver, watts: info.pwr ? Math.round(info.pwr * 5 / 100) / 10 : null,
        drops: 0, reboots: 0, history: [], tips: v.online ? [] : ['Not answering' + (v.error ? ': ' + v.error : '')] };
    }) };
  };
  R['GET /api/show'] = function () { return { running: false, effects: [], lights: [], errors: {}, notes: {}, unavailable: true }; };
  R['POST /api/show'] = function () { throw ApiError('Pixel sync needs the hub (a web page can\'t stream to lights)'); };
  R['POST /api/show/stop'] = function () { return { running: false, effects: [], lights: [], errors: {}, notes: {} }; };
  R['POST /api/prefs'] = function (q, b) {
    var p = b.prefs || {};
    Object.keys(p).forEach(function (k) { if (PREF_KEYS[k] && Array.isArray(p[k])) db.prefs[k] = p[k].slice(0, PREF_KEYS[k]); });
    save('prefs');
    return { prefs: db.prefs };
  };
  R['GET /api/cfg/get'] = function (q) { return getCfg(q.id).then(function (c) { return { cfg: c, ver: (liveOf(q.id).info || {}).ver }; }); };
  R['POST /api/cfg'] = function (q, b) {
    var per;
    if ('perDevice' in b) per = b.perDevice;
    else {
      if (!b.cfg || typeof b.cfg !== 'object') throw ApiError('cfg must be an object');
      per = {};
      idList(b.targets).forEach(function (t) { per[t] = b.cfg; });
    }
    var reboot = !!b.reboot;
    return (b.backup ? backup(Object.keys(per), 'before-settings') : Promise.resolve({ backup: null })).then(function (bk) {
      return fanOut(Object.keys(per), function (i, d) { return pushCfg(d, per[i], reboot, pinFor(b, i)); }).then(function (results) {
        return { results: results, backup: bk.backup };
      });
    });
  };
  R['GET /api/netinfo'] = function (q) {
    var ids = String(q.ids || '').split(',').filter(function (i) { return db.devices[i]; }), out = {};
    return fanOut(ids, function (id) { return netSummary(id).then(function (s) { out[id] = s; }); }).then(function (results) {
      return { devices: out, results: results };
    });
  };
  R['POST /api/network'] = function (q, b) {
    var targets = idList(b.targets), wifi = b.wifi || null;
    if (wifi) {
      var ssid = String(wifi.ssid || '').trim(), psk = wifi.psk || '';
      if (ssid.length > 32) throw ApiError('Wi-Fi name can be at most 32 characters');
      if (psk && (psk.length < 8 || psk.length > 63)) throw ApiError('Wi-Fi password must be 8-63 characters');
      if (wifi.mode === 'add' && !ssid) throw ApiError('Enter the Wi-Fi name to add');
      wifi = !ssid && !psk ? null : { ssid: ssid, psk: psk, mode: wifi.mode || 'replace' };
    }
    var ap = {}, raw = b.ap || {};
    Object.keys(raw).forEach(function (k) {
      var v = raw[k];
      if (k === 'ssid' && v) ap.ssid = String(v).slice(0, 32);
      else if (k === 'psk' && v) {
        if (v.length < 8 || v.length > 63) throw ApiError('Hotspot password must be 8-63 characters');
        ap.psk = v;
      } else if (k === 'behav' && v !== null && v !== '') ap.behav = +v;
    });
    var plan = b.ip || {};
    Object.keys(plan).forEach(function (id) {
      var p = plan[id];
      if (p.mode === 'static' && targets.indexOf(id) >= 0) { ipArr(p.ip); ipArr(p.gw, 'gateway'); ipArr(p.sn || '255.255.255.0', 'subnet mask'); }
    });
    var anyIp = targets.some(function (i) { return plan[i] && (plan[i].mode === 'dhcp' || plan[i].mode === 'static'); });
    if (!wifi && !Object.keys(ap).length && !anyIp) throw ApiError('Nothing to change: fill in Wi-Fi, hotspot or IP settings first');
    return networkUpdate(targets, wifi, Object.keys(ap).length ? ap : null, plan, !!b.reboot, function (i) { return pinFor(b, i); });
  };
  R['GET /api/backups'] = function () { return listBackups().then(function (l) { return { backups: l }; }); };
  R['POST /api/backups/create'] = function (q, b) { return backup(idList(b.targets), String(b.label || 'manual').replace(/[^\w-]/g, '').slice(0, 20)); };
  R['POST /api/backups/restore'] = function (q, b) {
    return restore(b.name, idList(b.ids, 'ids'), !!b.presets, function (i) { return pinFor(b, i); });
  };
  R['POST /api/backups/delete'] = function (q, b) { return idbDel('backups', b.name).then(function () { return { ok: true }; }); };
  R['POST /api/reboot'] = function (q, b) {
    return fanOut(idList(b.targets), function (i, d) { requireWled(d); return wled(d.host, '/json/state', { rb: true }); }).then(function (r) { return { results: r }; });
  };
  R['POST /api/copy'] = function (q, b) {
    var targets = idList(b.targets).filter(function (t) { return t !== b.source; });
    return readState(dev(b.source)).then(function (src) {
      var per = {};
      targets.forEach(function (t) { per[t] = b.mode === 'full' ? fullPayload(src, (live[t] || {}).state) : lookPayload(src); });
      return apply(per);
    });
  };
  R['POST /api/copy-presets'] = function (q, b) {
    return wledFetch(dev(b.source).host, '/presets.json', { method: 'GET' }, 8000).then(function (r) {
      try { JSON.parse(r.text); } catch (e) { throw ApiError('Source device returned an invalid presets.json'); }
      var targets = idList(b.targets).filter(function (t) { return t !== b.source; });
      return fanOut(targets, function (id, d) {
        requireWled(d);
        return wledUpload(d.host, '/upload', 'data', 'presets.json', new Blob([r.text], { type: 'application/json' }), 30000).then(function (u) {
          if (u.status !== 200) throw new Error('HTTP ' + u.status + ' ' + stripHtml(u.text).slice(0, 80));
          delete presetCache[id];
          if (b.reboot) return wled(d.host, '/json/state', { rb: true });
        });
      }).then(function (results) { return { results: results, bytes: r.text.length }; });
    });
  };
  R['GET /api/meta'] = function (q) { return getMeta(q.id); };
  R['GET /api/palx'] = function (q) { return palettes(q.id).then(function (p) { return { palx: p }; }); };
  R['GET /api/presets'] = function (q) {
    var ids = String(q.ids || '').split(',').filter(function (i) { return db.devices[i]; }), byName = {};
    return fanOut(ids, function (id) {
      return presetsOf(id).then(function (list) {
        list.forEach(function (p) {
          var e = byName[p.name] || (byName[p.name] = { name: p.name, pl: p.pl, ids: {}, look: null });
          e.ids[id] = p.id;
          e.look = e.look || p.look;
        });
      });
    }).then(function (results) {
      var presets = Object.keys(byName).map(function (k) { return byName[k]; }).sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
      return { presets: presets, results: results };
    });
  };
  R['POST /api/groups'] = function (q, b) {
    if (!Array.isArray(b.groups)) throw ApiError('groups must be a list');
    db.groups = b.groups.filter(function (g) { return String(g.name || '').trim(); }).map(function (g) {
      var members = (g.members || []).filter(function (m) { return db.devices[m]; }), e = { id: g.id || uid(), name: String(g.name).trim().slice(0, 40), members: members };
      if (members.indexOf(g.leader) >= 0) e.leader = g.leader;
      return e;
    });
    db.groups.forEach(function (g) { if (g.leader) syncNow[g.id] = true; });
    save('groups');
    return { groups: db.groups };
  };
  R['GET /api/scenes'] = function () { return { scenes: db.scenes.map(sceneSummary) }; };
  R['POST /api/scenes/save'] = function (q, b) {
    var name = String(b.name || '').trim().slice(0, 40) || 'Scene ' + new Date().toLocaleString(), snap = {};
    return fanOut(idList(b.targets), function (id, d) {
      return readState(d).then(function (st) { snap[id] = omit(st, STATE_SKIP); });
    }).then(function (results) {
      if (!Object.keys(snap).length) throw ApiError('None of the selected devices answered');
      var s = { id: uid(), name: name, created: Date.now() / 1000, states: snap };
      db.scenes.push(s);
      save('scenes');
      return { scene: sceneSummary(s), results: results };
    });
  };
  R['POST /api/scenes/apply'] = function (q, b) {
    var s = db.scenes.filter(function (x) { return x.id === b.id; })[0];
    if (!s) throw ApiError('Scene not found', 404);
    var per = {};
    Object.keys(s.states).forEach(function (i) { if (db.devices[i]) per[i] = fullPayload(s.states[i], (live[i] || {}).state); });
    return apply(per);
  };
  R['POST /api/scenes/delete'] = function (q, b) {
    db.scenes = db.scenes.filter(function (s) { return s.id !== b.id; });
    save('scenes');
    return { ok: true };
  };
  R['GET /api/firmware'] = function () {
    return idbAll('firmware').then(function (all) {
      return { files: (all || []).map(function (f) { return { name: f.name, size: f.size, mtime: f.mtime }; }).sort(function (a, b) { return b.mtime - a.mtime; }) };
    });
  };
  R['POST /api/firmware/upload'] = function (q, b, raw) {
    var name = safeFwName(q.name);
    if (!raw || raw.size < 64 * 1024) throw ApiError('File is too small to be WLED firmware');
    if (raw.size > MAX_FIRMWARE) throw ApiError('File too large');
    return idbPut('firmware', { name: name, size: raw.size, mtime: Date.now() / 1000, blob: raw }).then(function () { return { name: name, size: raw.size }; });
  };
  R['POST /api/firmware/delete'] = function (q, b) { return idbDel('firmware', safeFwName(b.name)).then(function () { return { ok: true }; }); };
  R['GET /api/firmware/releases'] = function (q) {
    return releases(q.force === '1').then(function (r) { return { releases: r }; }, function (e) {
      throw ApiError('Could not reach GitHub: ' + e.message, 502);
    });
  };
  R['POST /api/firmware/fetch'] = function (q, b) {
    var url = String(b.url || '');
    if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases\/download\//.test(url)) throw ApiError('Only GitHub release download URLs are allowed');
    var name = safeFwName(decodeURIComponent(url.split('?')[0].split('/').pop()));
    return fetch(url).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); }).then(function (blob) {
      if (blob.size > MAX_FIRMWARE) throw ApiError('File too large');
      return idbPut('firmware', { name: name, size: blob.size, mtime: Date.now() / 1000, blob: blob }).then(function () { return { name: name, size: blob.size }; });
    }, function (e) {
      if (e.api) throw e;
      throw ApiError("The browser couldn't download it from GitHub directly. Download " + name + ' yourself, then use Upload .bin.', 502);
    });
  };
  R['POST /api/firmware/flash'] = function (q, b) {
    if (!Array.isArray(b.plan)) throw ApiError('plan must be a list');
    var items = [], secrets = [];
    return Promise.all(b.plan.map(function (p) {
      if (kindOf(dev(p.id)) !== 'wled') throw ApiError(view(p.id).name + " isn't a WLED light, so it can't be flashed");
      var name = safeFwName(p.file);
      return idbGet('firmware', name).then(function (f) {
        if (!f) throw ApiError('Firmware file ' + name + ' not found');
        items.push({ id: p.id, file: name, status: 'queued', msg: '' });
        secrets.push([p.otaPass || b.otaPass || null, p.pin || b.pin || null]);
      });
    })).then(function () {
      if (!items.length) throw ApiError('Nothing to flash');
      var job = { id: uid(), items: items, done: false, started: Date.now() / 1000 };
      jobs[job.id] = job;
      flashWorker(job, secrets);   // passwords stay in the worker, never in the job the page polls
      return job;
    });
  };
  R['POST /api/brands/add'] = function (q, b) {
    return Promise.resolve(addBrand(b)).then(function (r) {
      if (!Array.isArray(r)) return r;
      return { added: r.map(function (x) { return view(x[0]).name; }), 'new': r.filter(function (x) { return x[1]; }).length };
    });
  };
  R['POST /api/brands/find'] = function (q, b) {
    if (b.kind !== 'hue') throw ApiError('Type the address; searching for these needs the hub');
    return fetch('https://discovery.meethue.com/').then(function (r) { return r.json(); }).then(function (list) {
      return { found: list.filter(function (x) { return x.internalipaddress; }).map(function (x) { return { host: x.internalipaddress, id: x.id }; }) };
    }, function () { throw ApiError("Couldn't look up Hue bridges from this page. Type the bridge's IP address."); });
  };
  R['GET /api/jobs'] = function (q) {
    var j = jobs[q.id];
    if (!j) throw ApiError('Job not found', 404);
    return clone(j);
  };

  // ---------------------------------------------------------------- entry points used by app.js
  function api(method, path, body, cb, rawBody) {
    var url = new URL(path, location.href), q = {}, fn = R[method + ' ' + url.pathname];
    url.searchParams.forEach(function (v, k) { q[k] = v; });
    Promise.resolve().then(function () {
      if (!fn) throw ApiError('Not available without a hub: ' + url.pathname, 404);
      return fn(q, body || {}, rawBody);
    }).then(function (r) { if (cb) cb(r || {}); }, function (e) {
      if (!e.api) console.error(e);
      if (cb) cb({ error: e.message || String(e) });
    });
  }
  // Export / import everything this browser keeps, to move it to another phone or tablet.
  function exportData() {
    return { app: 'R2z Aurora WLED', kind: 'browser-setup', version: 1, exported: new Date().toISOString(),
      devices: db.devices, groups: db.groups, scenes: db.scenes, prefs: db.prefs };
  }
  function importData(o) {
    if (!o || o.kind !== 'browser-setup') throw new Error("That isn't an R²z Aurora WLED setup file");
    ['devices', 'groups', 'scenes', 'prefs'].forEach(function (k) { if (o[k]) { db[k] = o[k]; save(k); } });
    lastPoll = 0;
  }
  window.AuroraLocal = { api: api, exportData: exportData, importData: importData, findNets: findNets };   // findNets: for troubleshooting scans
})();
