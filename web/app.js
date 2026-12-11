(function () {
  'use strict';

  var D = window.BDates;
  var cfg = window.BIRTHDAY_CONFIG || {};
  // Demo mode shows sample birthdays and never calls the sheet. It is on when no apiUrl is set,
  // and with ?demo=1 so the live site can be shown without exposing anyone's data.
  var FORCED_DEMO = new URLSearchParams(location.search).get('demo') === '1';
  var DEMO = !cfg.apiUrl || FORCED_DEMO;
  var COLORS = ['#ffb020', '#ff6b9a', '#3fd0a5', '#5aa9ff', '#a58bff'];
  var KEY_STORE = 'birthday-tracker:key';

  var state = { people: [], view: 'upcoming', query: '', key: '', swept: false, month: 0, loading: true };

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }

  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'class') el.className = attrs[k];
      else if (k === 'text') el.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), attrs[k]);
      else el.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null) continue;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return el;
  }

  function svg(tag, attrs) {
    var el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, attrs[k]); });
    return el;
  }

  function store(op, key, val) {
    try {
      if (op === 'get') return localStorage.getItem(key);
      if (op === 'set') localStorage.setItem(key, val);
      if (op === 'del') localStorage.removeItem(key);
    } catch (e) { /* storage can be blocked; the page still works without it */ }
    return null;
  }

  function today() {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(new URLSearchParams(location.search).get('today') || '');
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date();
  }

  function colorFor(name) {
    var s = 0;
    for (var i = 0; i < name.length; i++) s = (s * 31 + name.charCodeAt(i)) >>> 0;
    return COLORS[s % COLORS.length];
  }

  function enrich(p) {
    var occ = D.nextOccurrence(p.day, p.month, today());
    return Object.assign({}, p, {
      occ: occ,
      age: D.turningAge(p.year, occ.year),
      color: colorFor(p.name)
    });
  }

  function sub(p) {
    var parts = [];
    if (p.relationship) parts.push(p.relationship);
    if (p.age) parts.push('turns ' + p.age);
    return parts.join(', ') || (p.notes || '');
  }

  function say(msg, isErr) {
    var s = $('status');
    s.textContent = msg || '';
    s.className = isErr ? 'err' : '';
    if (msg && !isErr) setTimeout(function () { if (s.textContent === msg) s.textContent = ''; }, 2500);
  }

  /* ---------- data layer ---------- */
  function demoSeed() {
    var names = [['Aarav', 'Cousin', 3], ['Meera', 'College friend', 6], ['Kabir', 'Neighbour', 11], ['Ishita', 'Work friend', 19],
      ['Rohan', 'School friend', 28], ['Tara', 'Gym buddy', 44], ['Vikram', 'Cousin', 73], ['Anaya', 'College friend', 118],
      ['Dev', 'School friend', 176], ['Naina', 'Neighbour', 240], ['Sahil', 'Work friend', 305]];
    var base = today();
    return names.map(function (n, i) {
      var d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + n[2]);
      return { id: 'demo' + i, name: n[0], day: d.getDate(), month: d.getMonth() + 1, year: i % 3 ? 1990 + i : null, relationship: n[1], notes: '' };
    });
  }

  function demoApi(action) {
    return action === 'list' ? { ok: true, birthdays: demoSeed() } : { ok: false, error: 'read_only' };
  }

  async function call(action, data) {
    if (DEMO) return demoApi(action, data || {});
    var res = await fetch(cfg.apiUrl, {
      method: 'POST',
      // text/plain avoids a CORS preflight, which Apps Script web apps cannot answer.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ key: state.key, action: action, data: data || {} })
    });
    if (!res.ok) throw new Error('The server answered ' + res.status + '.');
    var json = await res.json();
    if (!json.ok) {
      var err = new Error(json.error === 'unauthorized' ? 'Wrong passphrase.' : (json.error || 'Something went wrong.'));
      err.code = json.error;
      throw err;
    }
    return json;
  }

  async function withAuth(fn) {
    for (var attempt = 0; attempt < 3; attempt++) {
      if (!DEMO && !state.key) await askKey(attempt > 0);
      try { return await fn(); }
      catch (e) {
        if (e.code === 'unauthorized') { state.key = ''; store('del', KEY_STORE); continue; }
        throw e;
      }
    }
    throw new Error('Wrong passphrase.');
  }

  function askKey(wasWrong) {
    return new Promise(function (resolve) {
      var dlg = $('unlock'), form = $('unlock-form'), err = $('unlock-error');
      err.hidden = !wasWrong;
      err.textContent = wasWrong ? 'That passphrase did not work. Try again.' : '';
      form.onsubmit = function () {
        state.key = form.elements.key.value;
        store('set', KEY_STORE, state.key);
        form.reset();
        resolve();
      };
      dlg.oncancel = function (ev) { ev.preventDefault(); };
      dlg.showModal();
    });
  }

  async function refresh() {
    // The page opens on a skeleton (in index.html). Apps Script can take a few
    // seconds to wake up, so after a while say so instead of looking stuck.
    state.loading = true;
    var slow = setTimeout(function () {
      var hint = $('load-hint');
      if (hint) hint.textContent = 'Still working. The sheet can take a few seconds to wake up.';
    }, 5000);
    try {
      var json = await withAuth(function () { return call('list'); });
      state.people = json.birthdays || [];
      say('');
    } catch (e) {
      say(e.message || 'Could not load birthdays.', true);
    }
    clearTimeout(slow);
    state.loading = false;
    $('dial').removeAttribute('aria-busy');
    $('list').removeAttribute('aria-busy');
    render();
    document.body.classList.add('loaded');
    setTimeout(function () { document.body.classList.remove('loaded'); }, 600);
  }

  /* ---------- dial ---------- */
  // A radial "day ring": 365 thin spokes, one per day, each growing outward by one
  // segment per birthday. It stays readable with hundreds of people, because a busy
  // day just gets a longer spoke instead of a pile of overlapping dots.
  var MONTH_TONES = ['#ff6b9a', '#ffb020', '#3fd0a5', '#5aa9ff'];
  var R_IN = 104, R_OUT = 168, R_LABEL = 184;

  function pt(frac, r) {
    var a = frac * 2 * Math.PI - Math.PI / 2;
    return [200 + r * Math.cos(a), 200 + r * Math.sin(a)];
  }

  function arcPath(f0, f1, r0, r1) {
    var a = pt(f0, r1), b = pt(f1, r1), c = pt(f1, r0), d = pt(f0, r0);
    var large = (f1 - f0) > 0.5 ? 1 : 0;
    return 'M' + a + ' A' + r1 + ' ' + r1 + ' 0 ' + large + ' 1 ' + b +
      ' L' + c + ' A' + r0 + ' ' + r0 + ' 0 ' + large + ' 0 ' + d + ' Z';
  }

  function dayIndex(day, month) { return Math.round(D.dialFraction(day, month) * 365); }

  function selectMonth(m) {
    state.month = state.month === m ? 0 : m;
    render();
    var el = document.querySelector('#dial .month[data-m="' + m + '"]');
    if (el) el.focus({ preventScroll: true });
  }

  function renderDial(people) {
    var host = $('dial');
    host.textContent = '';
    var t = today();
    var todayIdx = dayIndex(t.getDate(), t.getMonth() + 1);
    var sel = state.month || 0;

    var root = svg('svg', { viewBox: '0 0 400 400', role: 'group', 'aria-label': 'Year dial with ' + people.length + ' birthdays. Choose a month to see who is in it.' });

    // Bucket people by day of the year.
    var byDay = [], byMonth = [], maxDay = 1;
    people.forEach(function (p) {
      var i = dayIndex(p.day, p.month);
      (byDay[i] = byDay[i] || []).push(p);
      (byMonth[p.month] = byMonth[p.month] || []).push(p);
      maxDay = Math.max(maxDay, byDay[i].length);
    });

    // Each birthday adds a segment; segments shrink once a day gets crowded.
    var band = R_OUT - R_IN - 6;
    var seg = Math.min(20, band / maxDay);

    root.appendChild(svg('circle', { cx: 200, cy: 200, r: R_IN - 4, class: 'ring' }));

    for (var m = 1; m <= 12; m++) {
      var f0 = D.dialFraction(1, m), f1 = m === 12 ? 1 : D.dialFraction(1, m + 1);
      var count = (byMonth[m] || []).length;
      var g = svg('g', {
        'data-m': m, class: 'month' + (sel === m ? ' on' : '') + (sel && sel !== m ? ' dim' : ''),
        tabindex: 0, role: 'button', 'aria-pressed': String(sel === m),
        'aria-label': D.MONTHS[m - 1] + ', ' + count + (count === 1 ? ' birthday' : ' birthdays')
      });
      g.appendChild(svg('path', { d: arcPath(f0 + 0.0015, f1 - 0.0015, R_IN - 2, R_OUT + 2), class: 'wedge' }));
      (function (mm) {
        g.addEventListener('click', function () { selectMonth(mm); });
        g.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectMonth(mm); }
        });
      })(m);

      var s0 = pt(f0, R_OUT - 4), s1 = pt(f0, R_OUT + 6);
      g.appendChild(svg('line', { x1: s0[0], y1: s0[1], x2: s1[0], y2: s1[1], class: 'sep' }));
      var mid = pt((f0 + f1) / 2, R_LABEL);
      var label = svg('text', { x: mid[0], y: mid[1], class: 'month-label' });
      label.textContent = D.MONTHS[m - 1].slice(0, 3).toUpperCase();
      g.appendChild(label);
      root.appendChild(g);
    }

    // Spokes. Days already gone this year are drawn quieter than the ones ahead.
    var spokes = svg('g', { class: 'spokes', 'aria-hidden': 'true' });
    for (var d = 0; d < 365; d++) {
      var f = (d + 0.5) / 365;
      var a = pt(f, R_IN), b = pt(f, R_IN + 3);
      spokes.appendChild(svg('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'grain' }));
      var list = byDay[d];
      if (!list) continue;
      var monthOf = list[0].month;
      var ahead = (d - todayIdx + 365) % 365;
      var cls = 'spoke' + (ahead === 0 ? ' now' : ahead <= 30 ? ' soon' : '') +
        (sel && sel !== monthOf ? ' dim' : '');
      for (var k = 0; k < list.length; k++) {
        var r0 = R_IN + 6 + k * seg, r1 = r0 + Math.max(seg - 2, 1.2);
        var p0 = pt(f, r0), p1 = pt(f, r1);
        spokes.appendChild(svg('line', {
          x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], class: cls,
          stroke: ahead === 0 ? '#ffffff' : MONTH_TONES[(monthOf - 1) % 4]
        }));
      }
    }
    root.appendChild(spokes);

    // Today's hand: a short needle across the band, never into the centre text.
    var deg = ((todayIdx + 0.5) / 365) * 360;
    var tip = pt(0, R_OUT + 6), base = pt(0, R_IN - 1);
    var hand = svg('g', { class: 'hand-group', 'aria-hidden': 'true' });
    hand.appendChild(svg('line', { x1: base[0], y1: base[1], x2: tip[0], y2: tip[1], class: 'hand' }));
    hand.appendChild(svg('circle', { cx: base[0], cy: base[1], r: 3.5, class: 'hand-cap' }));
    root.appendChild(hand);
    host.appendChild(root);

    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (state.swept || reduce) {
      hand.style.transform = 'rotate(' + deg + 'deg)';
    } else {
      state.swept = true;
      hand.style.transform = 'rotate(0deg)';
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          hand.classList.add('sweep');
          hand.style.transform = 'rotate(' + deg + 'deg)';
        });
      });
    }

    host.appendChild(sel ? monthCenter(sel, byMonth[sel] || []) : nextCenter(people));
  }

  function nextCenter(people) {
    var center = h('div', { class: 'dial-center' });
    if (!people.length) {
      center.appendChild(h('div', { class: 'who', text: 'No birthdays yet' }));
      center.appendChild(h('div', { class: 'when', text: 'Add them in your sheet.' }));
      return center;
    }
    var soonest = people.slice().sort(function (a, b) { return a.occ.daysUntil - b.occ.daysUntil; });
    var n = soonest[0].occ.daysUntil;
    var same = soonest.filter(function (p) { return p.occ.daysUntil === n; });
    var names = same.map(function (p) { return p.name; });
    var label = names.length > 2 ? names.slice(0, 2).join(', ') + ' +' + (names.length - 2) : names.join(' and ');
    var o = soonest[0].occ;
    center.appendChild(h('div', { class: 'eyebrow', text: n === 0 ? 'Celebrate' : 'Next up' }));
    center.appendChild(h('div', { class: 'who', text: label }));
    center.appendChild(h('div', { class: 'badge' + (n === 0 ? ' today' : ''), text: n === 0 ? 'Today' : D.describeDays(n) }));
    center.appendChild(h('div', { class: 'when', text: D.weekday(o.year, o.month, o.day) + ' ' + o.day + ' ' + D.MONTHS[o.month - 1] }));
    var month = soonest.filter(function (p) { return p.occ.daysUntil <= 30; }).length;
    center.appendChild(h('div', { class: 'tally', text: month + ' in the next 30 days · ' + people.length + ' total' }));
    return center;
  }

  function monthCenter(m, list) {
    var center = h('div', { class: 'dial-center month-detail' });
    center.appendChild(h('div', { class: 'eyebrow', text: list.length + (list.length === 1 ? ' birthday' : ' birthdays') }));
    center.appendChild(h('div', { class: 'who', text: D.MONTHS[m - 1] }));
    var sorted = list.slice().sort(function (a, b) { return a.day - b.day || a.name.localeCompare(b.name); });
    var MAX = 4;
    if (sorted.length) {
      var ul = h('ul', { class: 'mini' });
      sorted.slice(0, MAX).forEach(function (p) {
        ul.appendChild(h('li', null, h('b', { text: String(p.day) }), h('span', { text: p.name })));
      });
      center.appendChild(ul);
    } else {
      center.appendChild(h('div', { class: 'when', text: 'No birthdays this month.' }));
    }
    var more = sorted.length > MAX ? '+' + (sorted.length - MAX) + ' more · ' : '';
    center.appendChild(h('button', { type: 'button', class: 'clear', text: more + 'Close', 'aria-label': 'Close ' + D.MONTHS[m - 1], onclick: function () { selectMonth(m); } }));
    return center;
  }

  /* ---------- list ---------- */
  function row(p, whenText, chipMode) {
    var chip = h('div', { class: 'chip', style: 'background:' + p.color },
      h('b', { text: String(p.day) }),
      chipMode === 'month' ? null : h('span', { text: D.MONTHS[p.month - 1].slice(0, 3) }));
    var main = h('div', null, h('div', { class: 'name', text: p.name }), h('div', { class: 'sub', text: sub(p) }));
    var until = h('div', { class: 'until' + (p.occ.daysUntil === 0 ? ' today' : ''), text: whenText });
    var btn = h('div', { class: 'row' }, chip, main, until);
    return h('li', null, btn);
  }

  function renderList(people) {
    if (state.loading) return; // keep the skeleton until the data is in
    var host = $('list');
    host.textContent = '';
    var q = state.query.trim().toLowerCase();
    var shown = q ? people.filter(function (p) { return p.name.toLowerCase().indexOf(q) !== -1; }) : people;
    if (state.month) {
      var mm = state.month;
      shown = shown.filter(function (p) { return p.month === mm; });
      host.appendChild(h('p', { class: 'filter-note' },
        'Showing ' + D.MONTHS[mm - 1] + ' only. ',
        h('button', { type: 'button', class: 'link', text: 'Show everyone', onclick: function () { selectMonth(mm); } })));
    }

    if (!shown.length) {
      host.appendChild(h('p', { class: 'empty', text: q ? 'No one matches that name.' : state.month ? 'No birthdays in ' + D.MONTHS[state.month - 1] + '.' : 'No birthdays yet. Add them in the Birthdays tab of your Google Sheet.' }));
      return;
    }

    if (state.view === 'upcoming') {
      var order = ['Today', 'This week', 'This month', 'Next month', 'Later'], groups = {}, now = today();
      shown.slice().sort(function (a, b) { return a.occ.daysUntil - b.occ.daysUntil; }).forEach(function (p) {
        var g = D.groupFor(p.occ.daysUntil, p.occ, now);
        (groups[g] = groups[g] || []).push(p);
      });
      order.forEach(function (g) {
        if (!groups[g]) return;
        var ul = h('ul', { class: 'rows' });
        groups[g].forEach(function (p) { ul.appendChild(row(p, D.describeDays(p.occ.daysUntil))); });
        host.appendChild(h('div', { class: 'group' }, h('h2', { text: g }), ul));
      });
    } else if (state.view === 'months') {
      for (var m = 1; m <= 12; m++) {
        var inMonth = shown.filter(function (p) { return p.month === m; }).sort(function (a, b) { return a.day - b.day; });
        if (!inMonth.length) continue;
        var ul2 = h('ul', { class: 'rows month-rows' });
        inMonth.forEach(function (p) { ul2.appendChild(row(p, D.describeDays(p.occ.daysUntil), 'month')); });
        host.appendChild(h('div', { class: 'group' }, h('h2', { text: D.MONTHS[m - 1] }), ul2));
      }
    } else {
      var ul3 = h('ul', { class: 'rows' });
      shown.slice().sort(function (a, b) { return a.name.localeCompare(b.name); })
        .forEach(function (p) { ul3.appendChild(row(p, D.describeDays(p.occ.daysUntil))); });
      host.appendChild(h('div', { class: 'group' }, ul3));
    }
  }

  function render() {
    var people = state.people.map(enrich);
    renderDial(people);
    renderList(people);
  }

  /* ---------- 8 am notifications ---------- */
  // The page only subscribes this browser and saves the subscription in the sheet.
  // The sending happens in .github/workflows/notify.yml, so it works with the page closed.
  var PUSH_OK = !DEMO && !!cfg.vapidPublicKey && 'serviceWorker' in navigator &&
    'PushManager' in window && 'Notification' in window;
  var PUSH_STORE = 'birthday-tracker:push-endpoint';

  function keyBytes(b64) {
    var s = (b64 + '===='.slice(b64.length % 4 || 4)).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(s), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function sameKey(buf, bytes) {
    if (!buf) return true; // browser doesn't expose it; assume fine
    var a = new Uint8Array(buf);
    if (a.length !== bytes.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== bytes[i]) return false;
    return true;
  }

  function deviceName() {
    var ua = navigator.userAgent;
    var os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Mac/.test(ua) ? 'Mac' :
      /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'Device';
    var br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    return br + ' on ' + os;
  }

  async function currentSub() {
    var reg = await navigator.serviceWorker.getRegistration();
    return reg ? reg.pushManager.getSubscription() : null;
  }

  async function notifyState() {
    if (Notification.permission === 'denied') return 'blocked';
    var sub = Notification.permission === 'granted' ? await currentSub() : null;
    return sub ? 'on' : 'off';
  }

  function paintNotify(st, busy) {
    var b = $('notify');
    b.hidden = false;
    b.disabled = !!busy || st === 'blocked';
    b.className = 'btn notify ' + st;
    b.textContent = busy ? 'Working…' : st === 'on' ? 'Reminders on' : st === 'blocked' ? 'Notifications blocked' : 'Get 8 am reminders';
    b.title = st === 'on' ? 'You get a notification at 8 am on birthdays. Click to turn it off for this browser.' :
      st === 'blocked' ? 'Allow notifications for this site in your browser settings, then reload.' :
      'Get a notification at 8 am when it is someone\'s birthday, even with this page closed.';
    if (st === 'blocked') b.removeAttribute('aria-pressed'); else b.setAttribute('aria-pressed', String(st === 'on'));
  }

  async function turnOn() {
    var perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      paintNotify(perm === 'denied' ? 'blocked' : 'off');
      say('Notifications were not allowed.', true);
      return;
    }
    var reg = await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    var sub = await reg.pushManager.getSubscription() ||
      await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(cfg.vapidPublicKey) });
    try {
      await withAuth(function () { return call('subscribe', { subscription: sub.toJSON(), device: deviceName() }); });
    } catch (e) {
      await sub.unsubscribe(); // keep the button honest: on only when the sheet has it
      throw e;
    }
    store('set', PUSH_STORE, sub.endpoint);
    paintNotify('on');
    say('Reminders are on for this browser.');
  }

  async function turnOff() {
    var sub = await currentSub();
    if (sub) {
      var endpoint = sub.endpoint;
      await sub.unsubscribe();
      try { await call('unsubscribe', { endpoint: endpoint }); } catch (e) { /* the job prunes dead ones anyway */ }
    }
    store('del', PUSH_STORE);
    paintNotify('off');
    say('Reminders are off for this browser.');
  }

  async function initNotify() {
    if (!PUSH_OK) return;
    var st = await notifyState();
    paintNotify(st);
    $('notify').addEventListener('click', async function () {
      var was = $('notify').classList.contains('on');
      paintNotify(was ? 'on' : 'off', true);
      try { await (was ? turnOff() : turnOn()); }
      catch (e) { say(e.message || 'Could not change reminders.', true); paintNotify(await notifyState()); }
    });
    // Browsers occasionally rotate a subscription; quietly re-save it if it changed.
    if (st === 'on') {
      var sub = await currentSub();
      // If the VAPID key in config.js was changed, the old subscription can't receive pushes
      // any more. Swap it for one made with the new key (permission is already granted).
      if (sub && !sameKey(sub.options.applicationServerKey, keyBytes(cfg.vapidPublicKey))) {
        var oldEndpoint = sub.endpoint;
        try {
          await sub.unsubscribe();
          var reg = await navigator.serviceWorker.getRegistration();
          sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(cfg.vapidPublicKey) });
          store('del', PUSH_STORE); // forces the save below
          try { await call('unsubscribe', { endpoint: oldEndpoint }); } catch (e) { /* the job prunes it later */ }
        } catch (e) {
          paintNotify(await notifyState());
          return;
        }
      }
      if (sub && store('get', PUSH_STORE) !== sub.endpoint) {
        try {
          await call('subscribe', { subscription: sub.toJSON(), device: deviceName() });
          store('set', PUSH_STORE, sub.endpoint);
        } catch (e) { /* try again next visit */ }
      }
    }
  }

  /* ---------- boot ---------- */
  function init() {
    $('banner').hidden = !DEMO;
    if (FORCED_DEMO) {
      $('banner-text').textContent = 'You are viewing the demo. These sample birthdays live only in this page and never touch your sheet.';
      $('exit-demo').setAttribute('href', location.pathname); // same page, without ?demo=1
      $('exit-demo').hidden = false;
      document.title += ' (demo)';
    }
    state.key = store('get', KEY_STORE) || '';

    $('search').addEventListener('input', function (e) { state.query = e.target.value; renderList(state.people.map(enrich)); });
    document.querySelectorAll('.tabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.view = b.getAttribute('data-view');
        document.querySelectorAll('.tabs button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        renderList(state.people.map(enrich));
      });
    });
    refresh().then(initNotify);
  }

  init();
})();
