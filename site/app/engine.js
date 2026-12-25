/* PokerAdvisor engine: a direct port of HandEvaluator.java, PokerEngine.java and Advisor.java.
   Card id = rank * 4 + suit. rank 0..12 = 2..A, suit 0..3 = spades, hearts, diamonds, clubs. */
(function (root) {
  'use strict';
  var rc = new Int32Array(13), sc = new Int32Array(4), sm = new Int32Array(4);

  function straightHigh(m) {
    var x = (m << 1) | ((m >> 12) & 1);           // bit 0 = ace played low
    for (var h = 13; h >= 4; h--) if (((x >> (h - 4)) & 31) === 31) return h - 1;
    return -1;
  }

  /* Returns a comparable score: (category << 20) | kickers. Higher is better. */
  function evaluate(c, len) {
    var i, r, s, v, sh, k, mask = 0;
    for (i = 0; i < 13; i++) rc[i] = 0;
    for (i = 0; i < 4; i++) { sc[i] = 0; sm[i] = 0; }
    for (i = 0; i < len; i++) {
      r = c[i] >> 2; s = c[i] & 3;
      rc[r]++; sc[s]++; sm[s] |= 1 << r; mask |= 1 << r;
    }
    for (s = 0; s < 4; s++) {
      if (sc[s] >= 5) {
        var sf = straightHigh(sm[s]);
        if (sf >= 0) return (8 << 20) | (sf << 16);
        v = 5 << 20; sh = 16;
        for (r = 12; r >= 0 && sh >= 0; r--) if (sm[s] & (1 << r)) { v |= r << sh; sh -= 4; }
        return v;
      }
    }
    var q = -1, t1 = -1, t2 = -1, p1 = -1, p2 = -1;
    for (r = 12; r >= 0; r--) {
      var n = rc[r];
      if (n === 4) q = r;
      else if (n === 3) { if (t1 < 0) t1 = r; else if (t2 < 0) t2 = r; }
      else if (n === 2) { if (p1 < 0) p1 = r; else if (p2 < 0) p2 = r; }
    }
    if (q >= 0) {
      k = 0;
      for (r = 12; r >= 0; r--) if (r !== q && rc[r] > 0) { k = r; break; }
      return (7 << 20) | (q << 16) | (k << 12);
    }
    if (t1 >= 0 && (t2 >= 0 || p1 >= 0)) return (6 << 20) | (t1 << 16) | (Math.max(t2, p1) << 12);
    var st = straightHigh(mask);
    if (st >= 0) return (4 << 20) | (st << 16);
    if (t1 >= 0) {
      v = (3 << 20) | (t1 << 16); sh = 12;
      for (r = 12; r >= 0 && sh >= 8; r--) if (r !== t1 && rc[r] > 0) { v |= r << sh; sh -= 4; }
      return v;
    }
    if (p2 >= 0) {
      k = 0;
      for (r = 12; r >= 0; r--) if (r !== p1 && r !== p2 && rc[r] > 0) { k = r; break; }
      return (2 << 20) | (p1 << 16) | (p2 << 12) | (k << 8);
    }
    if (p1 >= 0) {
      v = (1 << 20) | (p1 << 16); sh = 12;
      for (r = 12; r >= 0 && sh >= 4; r--) if (r !== p1 && rc[r] > 0) { v |= r << sh; sh -= 4; }
      return v;
    }
    v = 0; sh = 16;
    for (r = 12; r >= 0 && sh >= 0; r--) if (rc[r] > 0) { v |= r << sh; sh -= 4; }
    return v;
  }

  /* ---------- starting hand strength (Chen formula) ---------- */
  function chenPoints(r) { return r === 12 ? 10 : r === 11 ? 8 : r === 10 ? 7 : r === 9 ? 6 : (r + 2) / 2; }
  function chen(c1, c2) {
    var r1 = c1 >> 2, r2 = c2 >> 2, t;
    if (r1 < r2) { t = r1; r1 = r2; r2 = t; }
    var s = chenPoints(r1);
    if (r1 === r2) return Math.ceil(Math.max(5, s * 2));
    if ((c1 & 3) === (c2 & 3)) s += 2;
    var gap = r1 - r2 - 1;
    s -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
    if (gap <= 1 && r1 < 10) s += 1;
    return Math.ceil(s);
  }
  var CHEN = new Int32Array(52 * 52), SORTED = [];
  for (var a = 0; a < 52; a++) for (var b = 0; b < 52; b++) if (a !== b) {
    CHEN[a * 52 + b] = chen(a, b);
    if (a < b) SORTED.push(CHEN[a * 52 + b]);
  }
  SORTED.sort(function (x, y) { return y - x; });

  function rangeThreshold(pct) {
    return pct >= 1 ? -1e9 : SORTED[Math.max(0, Math.ceil(pct * SORTED.length) - 1)];
  }
  function handTopPercent(c1, c2) {
    var v = CHEN[c1 * 52 + c2];
    return SORTED.filter(function (x) { return x >= v; }).length / SORTED.length;
  }

  /* ---------- Monte Carlo ---------- */
  function simulate(hero, board, opps, rangePct, maxIters, budgetMs) {
    var deck = [], i, j, k, m, x, y, t;
    for (i = 0; i < 52; i++) if (hero.indexOf(i) < 0 && board.indexOf(i) < 0) deck.push(i);
    deck = Int32Array.from(deck);
    var D = deck.length, thr = rangeThreshold(rangePct), work = new Int32Array(D),
      hand = new Int32Array(7), oh = new Int32Array(7), fb = new Int32Array(5), oc = new Int32Array(opps * 2),
      cats = new Float64Array(9), wins = 0, ties = 0, n = 0, eq = 0, t0 = Date.now(), bl = board.length;
    for (i = 0; i < bl; i++) fb[i] = board[i];
    hand[0] = hero[0]; hand[1] = hero[1];

    while (n < maxIters) {
      if ((n & 1023) === 0 && n > 0 && Date.now() - t0 > budgetMs) break;
      work.set(deck);
      m = D;
      // Opponents first, so the range filter is applied before the board runs out
      for (k = 0; k < opps; k++) {
        var tries = 0;
        while (true) {
          j = (Math.random() * m) | 0; x = work[j]; work[j] = work[m - 1]; work[m - 1] = x; m--;
          j = (Math.random() * m) | 0; y = work[j]; work[j] = work[m - 1]; work[m - 1] = y; m--;
          if (CHEN[x * 52 + y] >= thr || ++tries > 80) break;
          m += 2;                                   // put both cards back and redraw
        }
        oc[2 * k] = x; oc[2 * k + 1] = y;
      }
      for (k = bl; k < 5; k++) {
        j = (Math.random() * m) | 0;
        t = work[j]; work[j] = work[m - 1]; work[m - 1] = t; m--;
        fb[k] = t;
      }
      for (k = 0; k < 5; k++) { hand[k + 2] = fb[k]; oh[k + 2] = fb[k]; }
      var hv = evaluate(hand, 7), lose = false, tc = 0;
      cats[hv >> 20]++;
      for (k = 0; k < opps; k++) {
        oh[0] = oc[2 * k]; oh[1] = oc[2 * k + 1];
        var ov = evaluate(oh, 7);
        if (ov > hv) { lose = true; break; }
        if (ov === hv) tc++;
      }
      if (!lose) { if (tc === 0) { wins++; eq += 1; } else { ties++; eq += 1 / (tc + 1); } }
      n++;
    }
    return { n: n, win: wins / n, tie: ties / n, equity: eq / n, cats: Array.from(cats, function (v) { return v / n; }) };
  }

  /* ---------- advice ---------- */
  function advise(equity, opps, pot, toCall, boardCount) {
    var a = { equity: equity, opps: opps, fair: 1 / (opps + 1) };
    var strong = equity >= a.fair + (1 - a.fair) * 0.25;
    if (toCall > 0) {
      a.need = toCall / (pot + toCall);
      a.ev = equity * (pot + toCall) - toCall;
      if (equity < a.need) {
        a.action = 'fold';
        a.reason = (a.need - equity < 0.06 && (boardCount === 3 || boardCount === 4)) ? 'fold_close' : 'fold';
      } else if (strong) { a.action = 'raise'; a.reason = 'raise_sized'; a.size = toCall * 3; }
      else { a.action = 'call'; a.reason = 'call'; }
      return a;
    }
    if (strong) {
      if (boardCount === 0) { a.action = 'raise'; a.reason = 'raise'; }
      else {
        a.action = 'bet';
        if (pot > 0) { a.size = pot * 2 / 3; a.reason = 'bet_sized'; } else a.reason = 'bet';
      }
    } else if (equity > a.fair * 1.15) { a.action = 'check'; a.reason = 'check_above'; }
    else if (equity >= a.fair * 0.9) { a.action = 'check'; a.reason = 'check'; }
    else { a.action = 'check_fold'; a.reason = 'check_fold'; }
    return a;
  }

  root.Poker = { evaluate: evaluate, simulate: simulate, advise: advise, handTopPercent: handTopPercent };
})(typeof self !== 'undefined' ? self : globalThis);
