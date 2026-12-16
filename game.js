// ================================================================
//  VIDEO POKER — PewPlay (originale PewPlay, revisionato 15/12/2026)
//  Mantenuti: Jacks or Better 9/6 e Bonus Poker (quattro Assi 80,
//  quattro 2-4 40, quattro 5-K 25, full 8, colore 5), puntata
//  1-5 con Royal Flush 4000 a puntata massima, crediti per gioco
//  da 200 con reset e ricarica a zero, tabella pagamenti con
//  colonna puntata e riga evidenziata, carte da codice
//  (cards.js invariato), chiavi vecchie video-poker:credits/bet/
//  best/bigwins/variant/autohold/muted con gli stessi formati.
//  Nuovi: guscio pp-start/pp-panel, tema chiaro/scuro, Continue
//  a meta' mano (mano, tenute e mazzo salvati), Hint e auto-hold
//  con valore atteso ESATTO di tutte le 32 scelte (enumerazione
//  delle carte restanti, Royal 800/coin a puntata 5), statistiche
//  mani giocate/vinte, tastiera completa, pausa vera.
//  Zero-bar HUD: variant+best top-left, big credits top-centre
//  (bet/Royal rule), red fullscreen + pause/sound top-right, also
//  in menu, floating action buttons. Tap cards to hold directly.
//  Fix: Bet one/Bet max durante la mano erano disegnati disattivi
//  ma rispondevano al tocco (Bet max cambiava la puntata a mano
//  gia' pagata); auto-hold originale teneva solo le combinazioni
//  gia' fatte e niente con quattro carte a colore/scala o carte
//  alte; a crediti finiti il reset avveniva dietro il pannello.
// ================================================================
(function () {
  'use strict';
  var C = window.Cards;
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var startEl = $('start'), overlayEl = $('overlay'), hudModeEl = $('hud-mode'),
      scoreEl = $('scoreboard'), btnPause = $('btn-pause'),
      barEl = $('bar'), msgEl = $('msg'), srEl = $('sr-status');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var VARIANTS = [
    { label: 'Jacks or Better', desc: 'The classic 9/6 pay table' },
    { label: 'Bonus Poker', desc: 'Extra pays for four of a kind' }
  ];
  var START = 200;
  var SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
  var SUIT_SYM = ['♠', '♥', '♦', '♣'];
  var RANKS = ['', 'Ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Jack', 'Queen', 'King'];
  var RANK_SHORT = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var cardName = function (c) { return RANKS[c.r] + ' of ' + SUITS[c.s]; };
  var cardShort = function (c) { return RANK_SHORT[c.r] + SUIT_SYM[c.s]; };

  // ── salvataggi (prefisso gioco; vecchie chiavi intatte) ──
  var store = {
    get: function (k, fb) {
      try { var v = localStorage.getItem('video-poker:' + k); return v === null ? fb : JSON.parse(v); }
      catch (e) { return fb; }
    },
    set: function (k, v) { try { localStorage.setItem('video-poker:' + k, JSON.stringify(v)); } catch (e) { /* pieno */ } },
    del: function (k) { try { localStorage.removeItem('video-poker:' + k); } catch (e) { /* ok */ } }
  };
  var muted = !!store.get('muted', false);

  // ── audio da codice ──
  var ac = null;
  function tone(freq, dur, type, vol, slideTo, delay) {
    if (muted) return;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume();
      var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + (delay || 0);
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(vol || 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur);
    } catch (e) { /* niente audio */ }
  }
  function winSound(big) {
    [660, 880].forEach(function (f, i) { tone(f, 0.14, 'triangle', 0.1, null, i * 0.13); });
    if (big) [523, 659, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.24, 'triangle', 0.1, null, 0.25 + i * 0.12); });
  }

  // ── stato ──
  var variant = clamp(store.get('variant', 0), 0, 1);
  var credits = store.get('credits', START);
  if (!(credits >= 0)) credits = START;
  var bet = clamp(store.get('bet', 5), 1, 5);
  var best = Math.max(store.get('best', START), credits);
  var bigwins = store.get('bigwins', 0);
  var played = store.get('played', 0), won = store.get('won', 0);
  var autohold = store.get('autohold', true) !== false;
  var hand = [], held = [false, false, false, false, false], deck = [];
  var phase = 'bet'; // bet | deal
  var result = null, lastWin = 0, dealT = [1, 1, 1, 1, 1], flash = 0;
  var state = 'menu'; // menu | playing | paused | over
  var particles = [], geo = {}, W = 0, H = 0, msgTimer = 0;
  var evToken = 0, evBusy = false, userTouched = false, suppressSave = false, handSeq = 0;
  var timeNow = 0;

  // ── tabella pagamenti (originale) ──
  function table() {
    var jb = variant === 0;
    var rows = [
      { k: 'royal', name: 'Royal Flush', pay: 250 },
      { k: 'sf', name: 'Straight Flush', pay: 50 }
    ];
    if (jb) rows.push({ k: '4k', name: 'Four of a Kind', pay: 25 });
    else rows.push(
      { k: '4a', name: 'Four Aces', pay: 80 },
      { k: '4l', name: 'Four 2s, 3s, 4s', pay: 40 },
      { k: '4k', name: 'Four 5s – Ks', pay: 25 });
    rows.push(
      { k: 'fh', name: 'Full House', pay: jb ? 9 : 8 },
      { k: 'fl', name: 'Flush', pay: jb ? 6 : 5 },
      { k: 'st', name: 'Straight', pay: 4 },
      { k: '3k', name: 'Three of a Kind', pay: 3 },
      { k: '2p', name: 'Two Pair', pay: 2 },
      { k: 'jb', name: 'Jacks or Better', pay: 1 });
    return rows;
  }
  var payFor = function (row, b) { return row.k === 'royal' && b === 5 ? 4000 : row.pay * b; };
  var rowFor = function (k) { return table().filter(function (r) { return r.k === k; })[0] || null; };

  function evaluate(h) {
    var counts = {};
    h.forEach(function (c) { counts[c.r] = (counts[c.r] || 0) + 1; });
    var groups = Object.keys(counts).map(function (r) { return { r: +r, n: counts[r] }; })
      .sort(function (a, b) { return b.n - a.n || b.r - a.r; });
    var flush = h.every(function (c) { return c.s === h[0].s; });
    var rs = h.map(function (c) { return c.r; }).sort(function (a, b) { return a - b; });
    var uniq = new Set(rs).size === 5;
    var wheel = rs.join() === '1,2,3,4,5';
    var broadway = rs.join() === '1,10,11,12,13';
    var straight = uniq && (rs[4] - rs[0] === 4 || wheel || broadway);
    if (straight && flush) return broadway ? 'royal' : 'sf';
    if (groups[0].n === 4) {
      if (variant === 0) return '4k';
      var r = groups[0].r;
      return r === 1 ? '4a' : r <= 4 ? '4l' : '4k';
    }
    if (groups[0].n === 3 && groups[1].n === 2) return 'fh';
    if (flush) return 'fl';
    if (straight) return 'st';
    if (groups[0].n === 3) return '3k';
    if (groups[0].n === 2 && groups[1].n === 2) return '2p';
    if (groups[0].n === 2 && (groups[0].r >= 11 || groups[0].r === 1)) return 'jb';
    return null;
  }
  function handLabel(h) {
    var k = evaluate(h), row = k && rowFor(k);
    if (row) return row.name;
    var counts = {};
    h.forEach(function (c) { counts[c.r] = (counts[c.r] || 0) + 1; });
    var pair = Object.keys(counts).filter(function (r) { return counts[r] === 2; })[0];
    if (pair) return 'Pair of ' + RANKS[+pair] + 's (below Jacks: pays nothing)';
    return 'No made hand yet';
  }

  // ── valore atteso esatto delle 32 scelte ──
  // Enumerazione di tutti i completamenti dalle 47 carte restanti
  // (2.598.960 mani in tutto, a fette per non bloccare la pagina;
  // Royal vale 800/coin a puntata 5, 250 altrimenti).
  var straightTab = new Int8Array(8192);
  (function () {
    for (var m = 0; m < 8192; m++) {
      var bits = 0;
      for (var r = 0; r < 13; r++) if (m >> r & 1) bits++;
      if (bits !== 5) continue;
      if (m === (1 | 1 << 9 | 1 << 10 | 1 << 11 | 1 << 12)) straightTab[m] = 2;
      else for (var lo = 0; lo <= 8; lo++) if (m === (31 << lo)) straightTab[m] = 1;
    }
  })();

  // valutatore incrementale: add/rem di una carta (0..51), leaf()
  // paga la mano corrente di 5 carte in crediti per coin
  function evaluator(varnt, royalPay) {
    var cnt = new Int8Array(14), suit = new Int8Array(4);
    var pairs = 0, trips = 0, quads = 0, rankMask = 0, quadRank = 0;
    return {
      add: function (card) {
        var r = card % 13 + 1, n = ++cnt[r];
        suit[(card / 13) | 0]++;
        if (n === 1) rankMask |= 1 << (r - 1);
        else if (n === 2) pairs++;
        else if (n === 3) { pairs--; trips++; }
        else if (n === 4) { trips--; quads++; quadRank = r; }
      },
      rem: function (card) {
        var r = card % 13 + 1, n = cnt[r]--;
        suit[(card / 13) | 0]--;
        if (n === 1) rankMask &= ~(1 << (r - 1));
        else if (n === 2) pairs--;
        else if (n === 3) { pairs++; trips--; }
        else if (n === 4) { trips++; quads--; }
      },
      leaf: function () {
        var st = straightTab[rankMask];
        var flush = suit[0] === 5 || suit[1] === 5 || suit[2] === 5 || suit[3] === 5;
        if (st && flush) return st === 2 ? royalPay : 50;
        if (quads) return !varnt ? 25 : quadRank === 1 ? 80 : quadRank <= 4 ? 40 : 25;
        if (trips && pairs) return varnt ? 8 : 9;
        if (flush) return varnt ? 5 : 6;
        if (st) return 4;
        if (trips) return 3;
        if (pairs === 2) return 2;
        if (pairs === 1) {
          for (var r = 1; r <= 13; r++) if (cnt[r] === 2) return (r >= 11 || r === 1) ? 1 : 0;
        }
        return 0;
      }
    };
  }
  function restCards(handCards) {
    var inHand = {}, rest = [];
    handCards.forEach(function (c) { inHand[c.s * 13 + (c.r - 1)] = true; });
    for (var c = 0; c < 52; c++) if (!inHand[c]) rest.push(c);
    return rest;
  }
  // totale (somma pagamenti per coin) e conteggio per una maschera
  function evMaskTotal(handCards, mask, varnt, royalPay) {
    var rest = restCards(handCards);
    var ev = evaluator(varnt, royalPay);
    var heldN = 0;
    for (var i = 0; i < 5; i++) if (mask >> i & 1) { ev.add(handCards[i].s * 13 + (handCards[i].r - 1)); heldN++; }
    var k = 5 - heldN, total = 0, count = 0;
    if (k === 0) { total = ev.leaf(); count = 1; }
    else {
      (function rec(start, depth) {
        if (depth === k) { total += ev.leaf(); count++; return; }
        for (var j = start; j <= rest.length - (k - depth); j++) {
          ev.add(rest[j]); rec(j + 1, depth + 1); ev.rem(rest[j]);
        }
      })(0, 0);
    }
    return { total: total, count: count };
  }
  // fetta della maschera 0 (scarta tutto): combinazioni la cui prima
  // carta ha indice in [aFrom, aTo) tra le 47 restanti
  function evDiscardChunk(handCards, varnt, royalPay, aFrom, aTo) {
    var rest = restCards(handCards);
    var ev = evaluator(varnt, royalPay);
    var total = 0, count = 0;
    for (var a = aFrom; a < aTo && a <= rest.length - 5; a++) {
      ev.add(rest[a]);
      (function rec(start, depth) {
        if (depth === 4) { total += ev.leaf(); count++; return; }
        for (var j = start; j <= rest.length - (4 - depth); j++) {
          ev.add(rest[j]); rec(j + 1, depth + 1); ev.rem(rest[j]);
        }
      })(a + 1, 0);
      ev.rem(rest[a]);
    }
    return { total: total, count: count };
  }

  // EV di tutte le maschere, a fette per non bloccare la pagina.
  // cb(evs) con evs[mask] in crediti per coin; annullabile con token.
  function computeEVs(handCards, varnt, betN, cb) {
    var token = ++evToken;
    var royalPay = betN === 5 ? 800 : 250;
    var evs = new Array(32), totals = new Array(32);
    // prima le maschere con piu' carte tenute (economiche)
    var order = [];
    for (var m = 1; m < 32; m++) order.push(m);
    order.sort(function (a, b) {
      var pa = 0, pb = 0, i;
      for (i = 0; i < 5; i++) { pa += a >> i & 1; pb += b >> i & 1; }
      return pb - pa;
    });
    var idx = 0, aIdx = 0, total0 = 0, count0 = 0;
    evBusy = true;
    (function slice() {
      if (token !== evToken) return; // annullato
      var t0 = Date.now();
      while (idx < order.length && Date.now() - t0 < 24) {
        var mask = order[idx++];
        var r = evMaskTotal(handCards, mask, varnt, royalPay);
        totals[mask] = r.total;
        evs[mask] = r.total / r.count;
      }
      // maschera 0: 1.533.939 mani, a fette sulla prima carta
      while (idx >= order.length && aIdx <= 42 && Date.now() - t0 < 24) {
        var chunk = evDiscardChunk(handCards, varnt, royalPay, aIdx, aIdx + 2);
        total0 += chunk.total; count0 += chunk.count;
        aIdx += 2;
      }
      if (idx < order.length || aIdx <= 42) { setTimeout(slice, 0); return; }
      evs[0] = total0 / count0;
      evBusy = false;
      cb(evs);
    })();
    return token;
  }
  function bestMask(evs) {
    var bm = 0;
    for (var m = 1; m < 32; m++) if (evs[m] > evs[bm] + 1e-12) bm = m;
    return bm;
  }
  var heldMask = function () {
    var m = 0;
    held.forEach(function (h, i) { if (h) m |= 1 << i; });
    return m;
  };
  var maskLabel = function (mask) {
    if (mask === 0) return 'discard everything';
    if (mask === 31) return 'hold all five cards';
    var names = [];
    hand.forEach(function (c, i) { if (mask >> i & 1) names.push(cardShort(c)); });
    return 'hold ' + names.join(' ');
  };

  // ── salvataggi di partita ──
  function saveCredits() {
    store.set('credits', credits);
    store.set('bet', bet);
    if (credits > best) { best = credits; store.set('best', best); }
  }
  function saveMidHand() {
    if (suppressSave) return;
    if (phase === 'deal' && hand.length === 5) {
      store.set('save', { variant: variant, bet: bet, hand: hand, held: held, deck: deck });
    } else store.del('save');
  }
  function savedHand() {
    var s = store.get('save', null);
    if (!s || !s.hand || s.hand.length !== 5 || !s.deck || s.deck.length !== 47) return null;
    return s;
  }

  // ── messaggi ──
  function showMsg(text, ms) {
    msgEl.textContent = text;
    msgEl.classList.remove('hidden');
    srEl.textContent = text;
    clearTimeout(msgTimer);
    msgTimer = setTimeout(function () { msgEl.classList.add('hidden'); }, ms || 4200);
  }
  function announce(text) { srEl.textContent = text; }

  // ── flusso di gioco ──
  function enterGame() {
    state = 'playing';
    startEl.classList.add('hidden');
    overlayEl.classList.add('hidden');
    hudModeEl.classList.remove('hidden');
    scoreEl.classList.remove('hidden');
    btnPause.classList.remove('hidden');
    barEl.classList.remove('hidden');
    updateHud();
  }
  function toMenu() {
    evToken++;
    state = 'menu';
    overlayEl.classList.add('hidden');
    hudModeEl.classList.add('hidden');
    scoreEl.classList.add('hidden');
    btnPause.classList.add('hidden');
    barEl.classList.add('hidden');
    msgEl.classList.add('hidden');
    startEl.classList.remove('hidden');
    refreshStart();
  }
  function newSession(v) {
    handSeq++;
    variant = v;
    store.set('variant', v);
    hand = []; held = [false, false, false, false, false]; deck = [];
    phase = 'bet'; result = null; lastWin = 0; flash = 0; particles = [];
    if (credits < 1) credits = START;
    saveCredits();
    enterGame();
    showMsg(VARIANTS[variant].label + ' — bet ' + bet + ', press Deal. Credits are just for fun.', 3600);
  }
  function continueHand() {
    handSeq++;
    var s = savedHand();
    if (!s) return;
    variant = clamp(s.variant, 0, 1);
    bet = clamp(s.bet, 1, 5);
    hand = s.hand; held = s.held.slice(); deck = s.deck.slice();
    phase = 'deal'; result = evaluate(hand); lastWin = 0; flash = 0;
    dealT = [1, 1, 1, 1, 1]; userTouched = true;
    enterGame();
    showMsg('Hand restored: ' + handLabel(hand) + '. Tap cards to hold or release, then Draw.', 4200);
  }

  function deal() {
    handSeq++;
    if (state !== 'playing') return;
    if (phase === 'deal') return drawCards();
    if (credits < 1) return broke();
    if (credits < bet) {
      bet = credits;
      showMsg('Only ' + credits + ' credits left: bet lowered to ' + bet + '.', 3600);
    }
    credits -= bet;
    played++; store.set('played', played);
    saveCredits();
    deck = [];
    for (var s = 0; s < 4; s++) for (var k = 1; k <= 13; k++) deck.push({ r: k, s: s });
    for (var i = deck.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = deck[i];
      deck[i] = deck[j]; deck[j] = t;
    }
    hand = deck.splice(0, 5);
    held = [false, false, false, false, false];
    dealT = reduced ? [1, 1, 1, 1, 1] : [0, 1, 2, 3, 4].map(function (i2) { return -i2 * 0.08; });
    phase = 'deal'; result = evaluate(hand); lastWin = 0; flash = 0;
    userTouched = false;
    tone(380, 0.05, 'triangle', 0.08);
    saveMidHand();
    updateHud();
    announce('Dealt: ' + hand.map(cardName).join(', ') + '. ' + handLabel(hand) + '.');
    if (autohold) applyBestHold(true);
  }
  function applyBestHold(isAuto) {
    var handSnapshot = hand.slice(), varSnapshot = variant, betSnapshot = bet, seqSnapshot = handSeq;
    computeEVs(handSnapshot, varSnapshot, betSnapshot, function (evs) {
      if (state !== 'playing' || phase !== 'deal' || seqSnapshot !== handSeq) return;
      if (isAuto && userTouched) return; // il giocatore ha gia' scelto
      var bm = bestMask(evs), cur = heldMask();
      var curEV = evs[cur], bestEV = evs[bm];
      held = [0, 1, 2, 3, 4].map(function (i) { return !!(bm >> i & 1); });
      saveMidHand();
      updateHud();
      if (isAuto) {
        showMsg('Auto-hold: ' + maskLabel(bm) + ' (best hold, worth ' + bestEV.toFixed(2) +
          ' per coin). Tap cards to change, then Draw.', 4200);
      } else if (bm === cur) {
        showMsg('Hint: ' + maskLabel(bm) + ' is already the best hold — worth ' +
          bestEV.toFixed(2) + ' credits per coin on average.', 5200);
      } else {
        showMsg('Hint: ' + maskLabel(bm) + ' — worth ' + bestEV.toFixed(2) +
          ' per coin, against ' + curEV.toFixed(2) + ' for your hold. Applied: tap to change.', 5600);
      }
      announce('Best hold: ' + maskLabel(bm) + ', worth ' + bestEV.toFixed(2) + ' per coin.');
    });
  }
  function drawCards() {
    handSeq++;
    evToken++; evBusy = false;
    hand = hand.map(function (c, i) { return held[i] ? c : deck.pop(); });
    dealT = reduced ? [1, 1, 1, 1, 1] : hand.map(function (_, i) { return held[i] ? 1 : -i * 0.08; });
    result = evaluate(hand);
    var row = result && rowFor(result);
    var win = row ? payFor(row, bet) : 0;
    credits += win; lastWin = win;
    if (win > 0) { won++; store.set('won', won); }
    phase = 'bet';
    saveCredits();
    saveMidHand();
    updateHud();
    tone(380, 0.05, 'triangle', 0.08);
    if (win) {
      flash = reduced ? 0 : 1.6;
      winSound(win >= bet * 25);
      if (win >= bet * 25) {
        bigwins++; store.set('bigwins', bigwins);
        if (!reduced) burst();
      }
      showMsg(row.name + ' — you win ' + win + ' credits. Balance ' + credits + '.', 4200);
    } else {
      tone(220, 0.12, 'sine', 0.05, 160, 0.26);
      showMsg((result ? '' : 'No win. ') + 'Balance ' + credits + ' credits. Press Deal for the next hand.', 3600);
    }
    announce('Final hand: ' + hand.map(cardName).join(', ') + '. ' +
      (row ? row.name + ', win ' + win + ' credits.' : 'No win.') + ' Balance ' + credits + '.');
    if (credits < 1) setTimeout(function () { if (state === 'playing' && phase === 'bet') broke(); }, reduced ? 400 : 1400);
  }
  function broke() {
    state = 'over';
    btnPause.classList.add('hidden');
    $('ov-title').textContent = 'Out of credits';
    $('ov-name').textContent = 'Fresh stack?';
    $('ov-text').textContent = 'Credits are just for fun and have no real value. ' +
      'Your highest balance is ' + best + ' credits, with ' + bigwins + ' big win' +
      (bigwins === 1 ? '' : 's') + ' in ' + played + ' hands. Start again with ' + START + ' credits.';
    $('ov-primary').textContent = 'Fresh ' + START + ' credits';
    overlayEl.classList.remove('hidden');
    $('ov-primary').focus();
  }
  function toggle(i) {
    if (state !== 'playing') return;
    if (phase !== 'deal') {
      showMsg('Press Deal first: you choose which cards to hold after the deal.', 3000);
      return;
    }
    userTouched = true;
    held[i] = !held[i];
    tone(held[i] ? 640 : 420, 0.04, 'sine', 0.07);
    saveMidHand();
    announce(cardName(hand[i]) + (held[i] ? ' held.' : ' released.'));
  }
  function betOne() {
    if (state !== 'playing') return;
    if (phase === 'deal') {
      showMsg('The bet is locked for this hand (' + bet + '). You can change it after the draw.', 3400);
      return;
    }
    bet = bet % 5 + 1;
    tone(500 + bet * 40, 0.04, 'triangle', 0.07);
    saveCredits(); updateHud();
    if (bet === 5) showMsg('Bet 5: the Royal Flush now pays the full 4,000 credits.', 3400);
  }
  function betMax() {
    if (state !== 'playing') return;
    if (phase === 'deal') {
      showMsg('The bet is locked for this hand (' + bet + '). Bet max works before the deal.', 3400);
      return;
    }
    bet = 5;
    saveCredits(); updateHud();
    deal();
  }
  function hint() {
    if (state !== 'playing') return;
    if (phase !== 'deal') {
      showMsg('Deal a hand first: the hint works out the exact best hold for your five cards.', 3600);
      return;
    }
    if (evBusy) { showMsg('Working out the best hold…', 2000); return; }
    userTouched = true;
    showMsg('Working out the best hold…', 2000);
    applyBestHold(false);
  }

  // ── HUD / schermata iniziale ──
  function updateHud() {
    $('sb-score').textContent = credits;
    $('sb-rule').textContent = bet === 5 ? 'Bet 5 · Royal 4,000' : 'Bet ' + bet + ' · Bet 5 for Royal 4,000';
    $('hud-mode-name').textContent = VARIANTS[variant].label;
    $('hud-mode-sub').textContent = 'Best ' + Math.max(best, credits) + ' · ' + played + (played === 1 ? ' hand' : ' hands');
    $('btn-deal').textContent = phase === 'deal' ? 'Draw' : 'Deal';
    $('btn-bet-one').disabled = phase === 'deal';
    $('btn-bet-max').disabled = phase === 'deal';
    $('btn-hint').disabled = phase !== 'deal';
  }
  function refreshStart() {
    var s = savedHand();
    var cont = $('btn-continue');
    if (s) {
      cont.textContent = 'Continue ' + VARIANTS[clamp(s.variant, 0, 1)].label +
        ' hand — bet ' + s.bet + ', ' + credits + ' credits';
      cont.classList.remove('hidden');
    } else cont.classList.add('hidden');
    $('btn-autohold').setAttribute('aria-pressed', autohold ? 'true' : 'false');
    $('btn-autohold').textContent = autohold ? 'Auto-hold: best hold' : 'Auto-hold: off';
    $('btn-reset').classList.toggle('hidden', credits === START && !s);
    $('record').textContent =
      'Credits: ' + credits + ' · Highest balance: ' + best +
      ' · Big wins: ' + bigwins + ' · Hands: ' + played +
      (played ? ' (' + won + ' paid)' : '') +
      ' · Play credits only, no real money.';
  }
  function paintSound() {
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', muted ? 'false' : 'true');
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }

  // ── pausa ──
  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    $('ov-title').textContent = 'Paused';
    $('ov-name').textContent = 'Video Poker';
    $('ov-text').textContent = VARIANTS[variant].label + ' · ' + credits + ' credits · bet ' + bet +
      ' · highest balance ' + best + ' · ' + played + ' hands, ' + won + ' paid, ' +
      bigwins + ' big wins.' +
      (phase === 'deal' ? ' Your hand is saved: Continue on the main menu restores it.' : '');
    $('ov-primary').textContent = 'Resume';
    overlayEl.classList.remove('hidden');
    $('ov-primary').focus();
  }
  function resume() {
    if (state === 'over') {
      credits = START;
      hand = []; phase = 'bet'; result = null; lastWin = 0;
      saveCredits(); saveMidHand();
      enterGame();
      showMsg('Fresh stack of ' + START + ' credits. Press Deal to play.', 3600);
      return;
    }
    if (state !== 'paused') return;
    state = 'playing';
    btnPause.classList.remove('hidden');
    overlayEl.classList.add('hidden');
  }

  // ── geometria: spazio in alto per modo/crediti/pulsanti, mai
  //    sovrapposti a tabella o carte; orizzontale tabella a sinistra ──
  function layout() {
    var portrait = W <= 640, shortLand = H <= 520 && W > 640;
    if (shortLand) {
      var top = 86, bottom = H - 80;
      var ptW = Math.min(320, W * 0.38), rx = 22 + ptW + 18, rw = W - rx - 22;
      var cw = Math.min(rw / 5.4, (bottom - top - 64) / 1.4, 118), ch = cw * 1.4, gap = cw * 0.1;
      var cy = top + (bottom - top) / 2 - 8;
      geo = { side: true, ptX: 22, ptY: top, ptW: ptW, ptH: bottom - top, cw: cw, ch: ch, gap: gap,
              cy: cy, x0: rx + rw / 2 - (5 * cw + 4 * gap) / 2, y0: cy - ch / 2, bx: rx + rw / 2 };
      return;
    }
    var top2 = portrait ? 178 : 118, bottom2 = H - (portrait ? 152 : 144);
    var avail = bottom2 - top2;
    var ptH = portrait ? Math.min(302, avail * 0.58) : Math.min(clamp(H * 0.3, 160, 238), avail * 0.48);
    var cw2 = Math.min((W - 44) / 5.4, (avail - ptH - 88) / 1.4, 148);
    cw2 = Math.max(cw2, 40);
    var ch2 = cw2 * 1.4, gap2 = cw2 * 0.1;
    var block = ptH + 42 + ch2 + 38;
    var t0 = top2 + Math.max(0, (avail - block) / 2);
    var pw = Math.min(W - 44, 780);
    geo = { side: false, ptX: W / 2 - pw / 2, ptY: t0, ptW: pw, ptH: ptH, cw: cw2, ch: ch2, gap: gap2,
            cy: t0 + ptH + 42 + ch2 / 2, x0: W / 2 - (5 * cw2 + 4 * gap2) / 2,
            y0: t0 + ptH + 42, bx: W / 2 };
  }

  // ── disegno ──
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function text(str, x, y, size, color, align, weight) {
    ctx.fillStyle = color;
    ctx.font = (weight || 800) + ' ' + size + 'px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }
  function burst() {
    var cols = ['#ffcf3f', '#ffffff', '#ff6b8b', '#6ad0ff'];
    for (var i = 0; i < 80; i++) {
      var a = Math.random() * Math.PI * 2, sp = 120 + Math.random() * 340;
      particles.push({ x: geo.bx, y: geo.cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 160,
                       life: 1.2 + Math.random() * 0.6, col: cols[i % 4], r: 2 + Math.random() * 3 });
    }
  }
  function chipStack(x, y, color, n) {
    for (var i = 0; i < n; i++) {
      var cy = y - i * 7;
      ctx.beginPath(); ctx.ellipse(x, cy, 30, 10, 0, 0, 7);
      ctx.fillStyle = color; ctx.fill();
      ctx.strokeStyle = 'rgba(255,253,248,.85)'; ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.ellipse(x, cy, 17, 5.5, 0, 0, 7);
      ctx.strokeStyle = 'rgba(255,253,248,.55)'; ctx.lineWidth = 1.4; ctx.stroke();
    }
  }
  function draw() {
    layout();
    var light = document.documentElement.getAttribute('data-theme') === 'light';
    // panno blu notte (chiaro: blu pallido), luce dall'alto, rombi tenui
    ctx.fillStyle = light ? '#d7e0f5' : '#0d1636';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.strokeStyle = light ? 'rgba(27,42,107,.07)' : 'rgba(120,150,255,.08)';
    ctx.lineWidth = 1;
    var step = 44;
    ctx.beginPath();
    for (var k = -H; k < W + H; k += step) {
      ctx.moveTo(k, 0); ctx.lineTo(k + H, H);
      ctx.moveTo(k + H, 0); ctx.lineTo(k, H);
    }
    ctx.stroke();
    ctx.restore();
    var g = ctx.createRadialGradient(W / 2, 0, 0, W / 2, 0, H);
    g.addColorStop(0, light ? 'rgba(255,255,255,.5)' : 'rgba(120,150,255,.25)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // cornice del tavolo: legno scuro + filo oro, dentro i bordi
    rr(9, 9, W - 18, H - 18, 18);
    ctx.strokeStyle = light ? 'rgba(122,84,40,.55)' : 'rgba(90,58,28,.9)';
    ctx.lineWidth = 7; ctx.stroke();
    rr(15, 15, W - 30, H - 30, 14);
    ctx.strokeStyle = light ? 'rgba(201,143,0,.5)' : 'rgba(255,207,63,.45)';
    ctx.lineWidth = 1.6; ctx.stroke();
    if (W >= 900 && H > 560) { // pile di fiches negli angoli liberi
      chipStack(64, H - 58, '#b3263a', 4);
      chipStack(118, H - 50, '#2a4a9e', 3);
      chipStack(W - 64, H - 58, '#c98f00', 5);
      chipStack(W - 118, H - 50, '#2f7a4a', 3);
    }

    paytable(light);

    var cw = geo.cw, ch = geo.ch, gap = geo.gap, x0 = geo.x0, y0 = geo.y0;
    for (var i = 0; i < 5; i++) {
      var x = x0 + i * (cw + gap);
      var t = hand.length ? clamp(dealT[i], 0, 1) : 0;
      ctx.save();
      ctx.translate(x + cw / 2, y0 + ch / 2);
      var kk = Math.abs(Math.cos(t * Math.PI));
      ctx.scale(Math.max(0.04, hand.length ? kk : 1), 1);
      if (!hand.length || t < 0.5) C.back(ctx, -cw / 2, -ch / 2, cw, ch, '#b3263a');
      else {
        var winning = phase === 'bet' && lastWin && flash > 0;
        C.face(ctx, -cw / 2, -ch / 2, cw, ch, hand[i],
               held[i] && phase === 'deal' ? 'sel' : winning ? 'hint' : null);
      }
      ctx.restore();
      if (phase === 'deal' && held[i] && hand.length) {
        var bw = Math.min(cw * 0.82, 82);
        ctx.fillStyle = '#ffcf3f';
        rr(x + cw / 2 - bw / 2, y0 - 31, bw, 24, 5); ctx.fill();
        text('HELD', x + cw / 2, y0 - 18.5, 13, '#2a1a00', 'center', 900);
      }
    }
    // risultato sotto le carte
    var row = result && rowFor(result);
    var ink = light ? '#1b2a6b' : 'rgba(255,255,255,.75)';
    var msgOverResult = H <= 520 && W > 640 && !msgEl.classList.contains('hidden');
    if (msgOverResult) { /* il messaggio occupa la riga del risultato */ }
    else if (hand.length) {
      var msg = phase === 'deal'
        ? (row ? row.name : 'Choose cards to hold')
        : row ? row.name + '  +' + lastWin : 'No win';
      var pulse = phase === 'bet' && row && !reduced ? 1 + Math.sin(timeNow * 8) * 0.04 * Math.min(1, flash) : 1;
      text(msg, geo.bx, y0 + ch + 20, 18 * pulse, row ? (light ? '#9a6a00' : '#ffcf3f') : ink, 'center', 850);
    } else {
      text('Press Deal to play', geo.bx, y0 + ch + 20, 17, ink, 'center', 750);
    }
    // particelle
    particles.forEach(function (p) {
      ctx.globalAlpha = clamp(p.life, 0, 1);
      ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
  }
  function paytable(light) {
    var rows = table();
    var px = geo.ptX, py = geo.ptY, pw = geo.ptW, ptH = geo.ptH;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.35)';
    ctx.shadowBlur = 14; ctx.shadowOffsetY = 4;
    rr(px, py, pw, ptH, 14);
    ctx.fillStyle = '#1b2a6b'; ctx.fill();
    ctx.restore();
    rr(px + 1, py + 1, pw - 2, ptH - 2, 13);
    ctx.strokeStyle = 'rgba(255,207,63,.55)'; ctx.lineWidth = 1.5; ctx.stroke();
    var pad = 10, headH = Math.min(24, ptH * 0.11);
    var rh = (ptH - pad * 2 - headH) / rows.length;
    var nameW = pw * (pw < 520 ? 0.42 : 0.36), colW = (pw - nameW - pad * 2) / 5;
    ctx.fillStyle = 'rgba(255,207,63,.16)';
    ctx.fillRect(px + pad + nameW + (bet - 1) * colW, py + pad - 2, colW, ptH - pad * 2 + 4);
    var fs = Math.min(clamp(rh * 0.62, 8, 15), colW * 0.3, nameW / 9.5);
    // intestazione: colonne = puntata 1..5, quella attiva in oro
    var hy = py + pad + headH / 2;
    text('PAY TABLE', px + pad + 4, hy, Math.min(fs, 12), 'rgba(255,233,168,.75)', 'left', 900);
    for (var hb = 1; hb <= 5; hb++) {
      text(String(hb), px + pad + nameW + (hb - 0.5) * colW, hy, Math.min(fs, 12),
           hb === bet ? '#ffcf3f' : 'rgba(255,233,168,.6)', 'center', 900);
    }
    ctx.fillStyle = 'rgba(255,207,63,.45)';
    ctx.fillRect(px + pad, py + pad + headH - 1, pw - pad * 2, 1.4);
    rows.forEach(function (r, i) {
      var y = py + pad + headH + i * rh + rh / 2;
      var hit = r.k === result && hand.length;
      if (hit) {
        ctx.fillStyle = phase === 'deal' ? 'rgba(255,255,255,.12)'
          : 'rgba(255,207,63,' + (reduced ? 0.35 : 0.25 + 0.2 * Math.sin(timeNow * 10)) + ')';
        ctx.fillRect(px + 4, y - rh / 2, pw - 8, rh);
      }
      text(r.name.toUpperCase(), px + pad + 4, y, fs, hit ? '#ffffff' : '#ffe9a8', 'left', 850);
      for (var b = 1; b <= 5; b++) {
        text(String(payFor(r, b)), px + pad + nameW + (b - 0.5) * colW, y, fs,
             b === bet ? '#ffffff' : 'rgba(255,233,168,.7)', 'center', 800);
      }
    });
  }

  // ── input ──
  canvas.addEventListener('pointerdown', function (e) {
    if (state !== 'playing') return;
    var rect = canvas.getBoundingClientRect();
    var x = e.clientX - rect.left, y = e.clientY - rect.top;
    for (var i = 0; i < 5; i++) {
      var cx = geo.x0 + i * (geo.cw + geo.gap);
      if (x >= cx && x <= cx + geo.cw && y >= geo.y0 - 32 && y <= geo.y0 + geo.ch) {
        toggle(i);
        return;
      }
    }
  });
  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    if (e.code === 'KeyM' && tag !== 'INPUT') {
      muted = !muted; store.set('muted', muted); paintSound(); return;
    }
    if (state === 'paused' || state === 'over') {
      if (e.code === 'Escape' && fsElement()) return; // Esc esce dal fullscreen, niente ripresa
      if (e.code === 'Escape' || e.code === 'KeyP' || e.code === 'Enter') { e.preventDefault(); resume(); }
      return;
    }
    if (state !== 'playing') return;
    if (/^Digit[1-5]$/.test(e.code)) toggle(+e.code.slice(5) - 1);
    else if (e.code === 'Enter' || e.code === 'Space') {
      if (tag === 'BUTTON') return; // il pulsante a fuoco si attiva da solo
      e.preventDefault(); deal();
    }
    else if (e.code === 'KeyB') betOne();
    else if (e.code === 'KeyH') hint();
    else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (e.code === 'Escape' && fsElement()) return;
      pause();
    }
  });
  $('btn-deal').addEventListener('click', function () { this.blur(); deal(); });
  $('btn-bet-one').addEventListener('click', function () { this.blur(); betOne(); });
  $('btn-bet-max').addEventListener('click', function () { this.blur(); betMax(); });
  $('btn-hint').addEventListener('click', function () { this.blur(); hint(); });
  btnPause.addEventListener('click', function () {
    btnPause.blur();
    if (state === 'playing') pause(); else if (state === 'paused') resume();
  });
  $('btn-sound').addEventListener('click', function () {
    this.blur();
    muted = !muted; store.set('muted', muted); paintSound();
  });
  $('btn-variant-0').addEventListener('click', function () { newSession(0); });
  $('btn-variant-1').addEventListener('click', function () { newSession(1); });
  $('btn-continue').addEventListener('click', continueHand);
  $('btn-autohold').addEventListener('click', function () {
    autohold = !autohold;
    store.set('autohold', autohold);
    refreshStart();
  });
  $('btn-reset').addEventListener('click', function () {
    credits = START;
    store.del('save');
    hand = []; phase = 'bet';
    saveCredits();
    refreshStart();
  });
  $('ov-primary').addEventListener('click', resume);
  $('ov-menu').addEventListener('click', toMenu);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state === 'playing') pause();
  });
  window.addEventListener('blur', function () {
    if (state === 'playing') pause();
  });


  // ── fullscreen: pulsante rosso dentro il gioco, anche in menu ──
  // Safari iPhone non ha il fullscreen degli elementi: pulsante nascosto.
  // Se la richiesta viene rifiutata (iframe senza allowfullscreen) si nasconde.
  var btnFs = $('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    tone(520, 0.05, 'triangle', 0.05); btnFs.blur();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });

  // ── ciclo ──
  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  var lastTs = 0;
  function loop(ts) {
    requestAnimationFrame(loop);
    var dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
    lastTs = ts;
    if (state === 'paused' || state === 'over') { draw(); return; }
    timeNow += dt;
    for (var i = 0; i < 5; i++) dealT[i] = Math.min(1, dealT[i] + dt * 4.5);
    flash = Math.max(0, flash - dt);
    particles = particles.filter(function (p) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * dt;
      return p.life > 0;
    });
    draw();
  }

  // ── disposizioni per screenshot e prove ──
  function arrange(n) {
    handSeq++;
    suppressSave = true;
    evToken++; evBusy = false;
    particles = []; flash = 0; lastWin = 0;
    if (n === 1) { // Jacks or Better: coppia di Jack tenuta, si sceglie
      variant = 0; credits = 245; bet = 5;
      hand = [{ r: 11, s: 0 }, { r: 11, s: 1 }, { r: 4, s: 2 }, { r: 9, s: 3 }, { r: 2, s: 1 }];
      held = [true, true, false, false, false];
      phase = 'deal'; result = evaluate(hand);
    } else if (n === 2) { // Bonus Poker: quattro Assi pagati
      variant = 1; credits = 640; bet = 5;
      hand = [{ r: 1, s: 0 }, { r: 1, s: 1 }, { r: 1, s: 2 }, { r: 1, s: 3 }, { r: 9, s: 3 }];
      held = [true, true, true, true, false];
      phase = 'bet'; result = evaluate(hand); lastWin = 400; flash = 99;
    } else if (n === 3) { // quattro carte alla scala reale, hint applicato
      variant = 0; credits = 180; bet = 5;
      hand = [{ r: 10, s: 0 }, { r: 11, s: 0 }, { r: 12, s: 0 }, { r: 13, s: 0 }, { r: 4, s: 1 }];
      held = [true, true, true, true, false];
      phase = 'deal'; result = evaluate(hand);
    } else { // 4: crediti finiti · 5: mano da hint (quattro a colore + coppia bassa)
      variant = 0; bet = 5;
      if (n === 4) {
        credits = 0;
        hand = [{ r: 2, s: 0 }, { r: 5, s: 1 }, { r: 7, s: 2 }, { r: 9, s: 3 }, { r: 3, s: 0 }];
        held = [false, false, false, false, false];
        phase = 'bet'; result = null;
      } else {
        credits = 300;
        hand = [{ r: 5, s: 1 }, { r: 5, s: 0 }, { r: 9, s: 1 }, { r: 12, s: 1 }, { r: 2, s: 1 }];
        held = [false, false, false, false, false];
        phase = 'deal'; result = evaluate(hand);
      }
    }
    deck = [];
    for (var s = 0; s < 4; s++) for (var k = 1; k <= 13; k++) {
      var c = { r: k, s: s };
      if (!hand.some(function (h) { return h.r === c.r && h.s === c.s; })) deck.push(c);
    }
    dealT = [1, 1, 1, 1, 1];
    userTouched = true;
    enterGame();
    if (n === 3) {
      showMsg('Hint: hold 10♠ J♠ Q♠ K♠ — worth 19.60 per coin at bet 5, against 0.00 for holding everything. Applied: tap to change.', 60000);
    }
    suppressSave = false;
  }
  window.__videopoker = {
    arrange: arrange,
    state: function () {
      return {
        state: state, variant: variant, credits: credits, bet: bet, best: best,
        bigwins: bigwins, played: played, won: won, phase: phase,
        hand: hand.map(function (c) { return [c.r, c.s]; }),
        held: held.slice(), deck: deck.length, result: result, lastWin: lastWin,
        autohold: autohold, evBusy: evBusy
      };
    },
    cardXY: function (i) {
      return { x: geo.x0 + i * (geo.cw + geo.gap) + geo.cw / 2, y: geo.y0 + geo.ch / 2 };
    },
    // EV sincrono per le prove (stessa enumerazione dell'hint)
    evs: function (handCards, varnt, betN) {
      return new Promise(function (resolve) {
        computeEVs(handCards, varnt, betN, resolve);
      });
    },
    evaluate: function (handCards, varnt) {
      var old = variant; variant = varnt;
      var k = evaluate(handCards); variant = old;
      return k;
    }
  };

  // ── avvio ──
  resize();
  paintSound();
  refreshStart();
  updateHud();
  requestAnimationFrame(loop);
})();
