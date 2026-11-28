(function () {
  'use strict';

  var D = window.BDates;
  var cfg = window.BIRTHDAY_CONFIG || {};
  var DEMO = !cfg.apiUrl;
  var COLORS = ['#ffb020', '#ff6b9a', '#3fd0a5', '#5aa9ff', '#a58bff'];
  var KEY_STORE = 'birthday-tracker:key';

  var state = { people: [], view: 'upcoming', query: '', key: '', swept: false };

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
    say('Loading…');
    try {
      var json = await withAuth(function () { return call('list'); });
      state.people = json.birthdays || [];
      say('');
    } catch (e) {
      say(e.message || 'Could not load birthdays.', true);
    }
    render();
  }

  /* ---------- dial ---------- */
  function renderDial(people) {
    var host = $('dial');
    host.textContent = '';
    var root = svg('svg', { viewBox: '0 0 400 400', role: 'img', 'aria-label': 'Year dial with ' + people.length + ' birthdays' });
    var R = 150;
    root.appendChild(svg('circle', { cx: 200, cy: 200, r: R, class: 'ring' }));

    function pt(frac, r) {
      var a = frac * 2 * Math.PI - Math.PI / 2;
      return [200 + r * Math.cos(a), 200 + r * Math.sin(a)];
    }

    'JFMAMJJASOND'.split('').forEach(function (letter, i) {
      var start = D.dialFraction(1, i + 1);
      var a = pt(start, R - 8), b = pt(start, R + 8);
      root.appendChild(svg('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'tick' }));
      var next = i === 11 ? 1 : D.dialFraction(1, i + 2);
      var mid = pt((start + next) / 2, R + 30);
      var t = svg('text', { x: mid[0], y: mid[1], class: 'month-label' });
      t.textContent = letter;
      root.appendChild(t);
    });

    // Stagger dots that would overlap by moving them inward a level.
    var sorted = people.slice().sort(function (a, b) { return D.dialFraction(a.day, a.month) - D.dialFraction(b.day, b.month); });
    var lastAt = [-1, -1, -1], dots = [];
    sorted.forEach(function (p) {
      var f = D.dialFraction(p.day, p.month), level = 0;
      while (level < 2 && lastAt[level] >= 0 && f - lastAt[level] < 0.035) level++;
      lastAt[level] = f;
      dots.push({ p: p, f: f, r: R - level * 18 });
    });
    dots.forEach(function (d) {
      var xy = pt(d.f, d.r);
      var label = d.p.name + ', ' + d.p.day + ' ' + D.MONTHS[d.p.month - 1];
      var g = svg('g', {});
      var title = svg('title'); title.textContent = label;
      g.appendChild(title);
      g.appendChild(svg('circle', { cx: xy[0], cy: xy[1], r: 14, class: 'dot-hit' }));
      g.appendChild(svg('circle', { cx: xy[0], cy: xy[1], r: 8, fill: d.p.color, class: 'dot' }));
      root.appendChild(g);
    });

    // Today's hand
    var t = today();
    var frac = D.dialFraction(t.getDate(), t.getMonth() + 1);
    var deg = frac * 360;
    var tip = pt(0, R + 4);
    var hand = svg('g', { class: 'hand-group' });
    // A needle on the outer band only, so it never crosses the text in the middle.
    hand.appendChild(svg('line', { x1: 200, y1: 200 - (R - 36), x2: tip[0], y2: tip[1], class: 'hand' }));
    hand.appendChild(svg('circle', { cx: 200, cy: 200 - (R - 36), r: 5, class: 'hand-cap' }));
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

    // Centre: who is next
    var center = h('div', { class: 'dial-center' });
    if (!people.length) {
      center.appendChild(h('div', { class: 'who', text: 'No birthdays yet' }));
      center.appendChild(h('div', { class: 'when', text: 'Add them in your sheet.' }));
    } else {
      var soonest = people.slice().sort(function (a, b) { return a.occ.daysUntil - b.occ.daysUntil; });
      var n = soonest[0].occ.daysUntil;
      var same = soonest.filter(function (p) { return p.occ.daysUntil === n; });
      var names = same.map(function (p) { return p.name; });
      var label = names.length > 2 ? names.slice(0, 2).join(', ') + ' +' + (names.length - 2) : names.join(' and ');
      center.appendChild(h('div', { class: 'who', text: label }));
      var o = soonest[0].occ;
      center.appendChild(h('div', { class: 'badge' + (n === 0 ? ' today' : ''), text: n === 0 ? 'Today' : D.describeDays(n) }));
      center.appendChild(h('div', { class: 'when', text: D.weekday(o.year, o.month, o.day) + ' ' + o.day + ' ' + D.MONTHS[o.month - 1] }));
    }
    host.appendChild(center);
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
    var host = $('list');
    host.textContent = '';
    var q = state.query.trim().toLowerCase();
    var shown = q ? people.filter(function (p) { return p.name.toLowerCase().indexOf(q) !== -1; }) : people;

    if (!shown.length) {
      host.appendChild(h('p', { class: 'empty', text: q ? 'No one matches that name.' : 'No birthdays yet. Add them in the Birthdays tab of your Google Sheet.' }));
      return;
    }

    if (state.view === 'upcoming') {
      var order = ['Today', 'This week', 'This month', 'Later'], groups = {};
      shown.slice().sort(function (a, b) { return a.occ.daysUntil - b.occ.daysUntil; }).forEach(function (p) {
        var g = D.groupFor(p.occ.daysUntil);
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

  /* ---------- boot ---------- */
  function init() {
    $('banner').hidden = !DEMO;
    state.key = store('get', KEY_STORE) || '';

    $('search').addEventListener('input', function (e) { state.query = e.target.value; renderList(state.people.map(enrich)); });
    document.querySelectorAll('.tabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.view = b.getAttribute('data-view');
        document.querySelectorAll('.tabs button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        renderList(state.people.map(enrich));
      });
    });
    refresh();
  }

  init();
})();
