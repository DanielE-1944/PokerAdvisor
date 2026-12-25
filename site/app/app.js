(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  var SUIT_NAMES = { en: ['spades', 'hearts', 'diamonds', 'clubs'], he: ['עלה', 'לב', 'יהלום', 'תלתן'] };
  var RANGES = [1, 0.5, 0.3, 0.15];
  var COLORS = { fold: '#ff7b7b', call: '#8dbdff', raise: '#f2c14e', bet: '#f2c14e', check: '#d6d6d6', check_fold: '#d6d6d6' };
  var ICON = [
    '<path d="M12 2C9 6 3 9.5 3 14a4.5 4.5 0 0 0 7.6 3.3L9 22h6l-1.6-4.7A4.5 4.5 0 0 0 21 14c0-4.5-6-8-9-12z"/>',
    '<path d="M12 21C6 16.5 2 13 2 8.5A5.3 5.3 0 0 1 12 6a5.3 5.3 0 0 1 10 2.5C22 13 18 16.5 12 21z"/>',
    '<path d="M12 1.5 20 12l-8 10.5L4 12z"/>',
    '<path d="M12 2a4.7 4.7 0 0 0-4.1 7A4.7 4.7 0 1 0 10.7 17L9 22h6l-1.7-5a4.7 4.7 0 1 0 2.8-8A4.7 4.7 0 0 0 12 2z"/>'
  ].map(function (p) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + p + '</svg>'; });

  var store = {
    get: function (k) { try { return localStorage.getItem('pa.' + k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem('pa.' + k, v); } catch (e) { /* private mode */ } }
  };
  var want = new URLSearchParams(location.search).get('lang') || store.get('lang') || (/^(he|iw)/.test(navigator.language) ? 'he' : 'en');
  var lang = window.STR[want] ? want : 'en';
  store.set('lang', lang);
  if (location.search) history.replaceState(null, '', location.pathname);   // a reload keeps the chosen language
  var cards = [-1, -1, -1, -1, -1, -1, -1], active = 0, opps = 1, running = false, last = null, worker = null, job = 0;
  try {
    var s = JSON.parse(store.get('state'));
    if (s && s.cards.length === 7) { cards = s.cards; opps = s.opps; active = cards.indexOf(-1); }
  } catch (e) { /* start empty */ }

  function t() { return window.STR[lang]; }
  function ltr(x) { return '\u2066' + x + '\u2069'; }
  function pct(x) { return ltr((x * 100).toFixed(1) + '%'); }
  function num(x) { return ltr(x.toLocaleString('en-US', { maximumFractionDigits: 2 })); }
  function fmt(str) {
    var a = arguments;
    return str.replace(/%(\d)\$[sd]/g, function (m, i) { return a[+i]; }).replace(/%%/g, '%');
  }
  function amount(id) { var v = parseFloat($(id).value.trim().replace(',', '.')); return v > 0 && isFinite(v) ? v : 0; }
  function cardName(c) { return RANKS[c >> 2] + ' ' + SUIT_NAMES[lang][c & 3]; }

  /* ---------- cards ---------- */
  var slotBtns = [], slotLabels = [], cells = [];
  function make(tag, cls, parent) { var e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; }
  for (var i = 0; i < 7; i++) (function (i) {
    var box = make('div', 'slot' + (i >= 5 ? ' gap' : ''), $(i < 2 ? 'hero' : 'board')), b = make('button', '', box);
    b.type = 'button';
    b.onclick = function () { cards[i] = -1; active = i; changed(); };
    slotBtns.push(b);
    slotLabels.push(i < 2 ? null : make('div', '', box));
  })(i);
  for (var su = 0; su < 4; su++) for (var r = 12; r >= 0; r--) (function (c) {
    var b = make('button', 's' + (c & 3), $('picker'));
    b.type = 'button';
    b.innerHTML = RANKS[c >> 2] + ICON[c & 3];
    b.onclick = function () {
      if (active < 0 || cards.indexOf(c) >= 0) return;
      cards[active] = c;
      var next = -1;
      for (var k = 1; k <= 7; k++) if (cards[(active + k) % 7] < 0) { next = (active + k) % 7; break; }
      active = next;
      changed();
    };
    cells[c] = b;
  })(r * 4 + su);

  /* An answer belongs to the cards and numbers it was calculated for, so any change removes it */
  function changed() { last = null; job++; running = false; $('error').hidden = true; save(); render(); }
  function save() { store.set('state', JSON.stringify({ cards: cards, opps: opps })); }

  function render() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'he' ? 'rtl' : 'ltr';
    document.querySelectorAll('[data-t]').forEach(function (e) { e.textContent = t()[e.getAttribute('data-t')]; });
    $('home').href = lang === 'he' ? '/he/' : '/';
    $('lang').textContent = t().lang_switch;
    $('lang').setAttribute('aria-label', lang === 'he' ? 'English' : 'עברית');
    $('minus').setAttribute('aria-label', t().less);
    $('plus').setAttribute('aria-label', t().more);
    t().ranges.forEach(function (x, i) { $('range').options[i].textContent = x; });
    var names = [t().your_hand, t().your_hand, t().flop, t().flop, t().flop, t().turn, t().river];
    slotBtns.forEach(function (b, i) {
      var c = cards[i];
      b.className = (c >= 0 ? 'full s' + (c & 3) : '') + (i === active ? ' on' : '');
      b.innerHTML = c >= 0 ? RANKS[c >> 2] + ICON[c & 3] : '';
      b.setAttribute('aria-label', names[i] + ': ' + (c >= 0 ? cardName(c) : t().empty));
      if (slotLabels[i]) slotLabels[i].textContent = names[i];
    });
    cells.forEach(function (b, c) { b.disabled = cards.indexOf(c) >= 0; b.setAttribute('aria-label', cardName(c)); });
    $('opps').textContent = opps;
    $('minus').disabled = opps <= 1;
    $('plus').disabled = opps >= 8;
    $('analyze').textContent = running ? t().computing : t().analyze;
    $('analyze').disabled = running;
    renderResult();
  }

  /* ---------- analysis ---------- */
  function fail(msg) { $('error').textContent = msg; $('error').hidden = false; }

  function analyze() {
    if (running) return;
    if (document.activeElement) document.activeElement.blur();
    var hero = cards.slice(0, 2).filter(function (c) { return c >= 0; });
    var board = cards.slice(2).filter(function (c) { return c >= 0; });
    $('error').hidden = true;
    if (hero.length < 2) return fail(t().err_hero);
    if (board.length === 1 || board.length === 2) return fail(t().err_board);
    var q = { hero: hero, board: board, opps: opps, range: RANGES[$('range').value], pot: amount('pot'), call: amount('call') };
    var id = ++job;
    running = true; last = null; render();
    if (worker) worker.terminate();
    worker = new Worker('worker.js');
    worker.onmessage = function (e) {
      if (id !== job) return;
      running = false; last = { r: e.data, q: q }; render();
      $('result').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    worker.onerror = function () { if (id !== job) return; running = false; render(); fail(t().fail); };
    worker.postMessage(q);
  }

  function explain(a) {
    var S = t(), eq = pct(a.equity), n = a.opps === 1 ? 'one' : 'other';
    switch (a.reason) {
      case 'fold': return fmt(S.ex_fold, eq, pct(a.need), num(Math.abs(a.ev)));
      case 'fold_close': return fmt(S.ex_fold_close, eq, pct(a.need));
      case 'call': return fmt(S.ex_call, eq, pct(a.need), num(a.ev));
      case 'raise': return fmt(S.ex_raise[n], eq, a.opps);
      case 'raise_sized': return fmt(S.ex_raise_sized[n], eq, a.opps, num(a.size));
      case 'bet': return fmt(S.ex_bet, eq);
      case 'bet_sized': return fmt(S.ex_bet_sized, eq, num(a.size));
      case 'check_above': return fmt(S.ex_check_above, eq, pct(a.fair));
      case 'check': return fmt(S.ex_check, eq, pct(a.fair));
      default: return fmt(S.ex_check_fold, eq, pct(a.fair));
    }
  }

  function renderResult() {
    $('result').hidden = !last;
    if (!last) return;
    var r = last.r, q = last.q, S = t(), a = window.Poker.advise(r.equity, q.opps, q.pot, q.call, q.board.length);
    $('equity').textContent = pct(r.equity);
    $('action').textContent = S['act_' + a.action];
    $('advice').style.color = COLORS[a.action];
    $('why').textContent = explain(a);
    $('stats').textContent = '';
    function stat(v, l) { var d = make('div', '', $('stats')); make('b', '', d).textContent = v; d.appendChild(document.createTextNode(l)); }
    stat(pct(r.win), S.win);
    stat(pct(r.tie), S.tie);
    if (q.call > 0) { stat(pct(a.need), S.need); stat(num(a.ev), S.ev); }
    if (q.board.length >= 3) {
      var all = q.hero.concat(q.board);
      stat(S.hand_cats[window.Poker.evaluate(all, all.length) >> 20], S.current_hand);
    } else stat(fmt(S.top_pct, pct(window.Poker.handTopPercent(q.hero[0], q.hero[1]))), S.start_hand);
    stat(num(r.n), S.sims);
    $('dist').textContent = '';
    for (var i = 8; i >= 0; i--) if (r.cats[i] >= 0.001) {
      var row = make('div', 'bar', $('dist'));
      make('span', '', row).textContent = S.hand_cats[i];
      make('b', '', make('i', '', row)).style.width = r.cats[i] * 100 + '%';
      make('span', '', row).textContent = pct(r.cats[i]);
    }
    $('note').textContent = S.fair_note + ' ' + S.assume;
  }

  /* ---------- controls ---------- */
  RANGES.forEach(function (x, i) { $('range').add(new Option('', i)); });
  $('minus').onclick = function () { opps = Math.max(1, opps - 1); changed(); };
  $('plus').onclick = function () { opps = Math.min(8, opps + 1); changed(); };
  $('range').onchange = $('pot').oninput = $('call').oninput = changed;
  $('analyze').onclick = analyze;
  $('clear').onclick = function () {
    cards = [-1, -1, -1, -1, -1, -1, -1]; active = 0; $('pot').value = ''; $('call').value = '';
    changed(); scrollTo(0, 0);
  };
  $('lang').onclick = function () { lang = lang === 'he' ? 'en' : 'he'; store.set('lang', lang); $('error').hidden = true; render(); };

  /* ---------- Home Screen hint, Apple devices only ---------- */
  var ua = navigator.userAgent;
  var apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  $('install').hidden = !apple || installed || store.get('noInstall') === '1';
  $('hideInstall').onclick = function () { store.set('noInstall', '1'); $('install').hidden = true; };

  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
})();
