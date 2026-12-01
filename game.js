// ================================================================
//  VIDEO POKER — PewPlay
//  @bg #101a3a
//  @accent #ffcf3f
//  @files art.js cards.js
//  Jacks or Better e Bonus Poker con crediti per gioco (nessun soldo
//  vero): puntata da 1 a 5, tieni le carte, cambia le altre.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp } = PP;
  const A = PP.art, C = window.Cards;

  const GAME_ID = 'video-poker';
  const VARIANTS = [
    { label: 'Jacks or Better', desc: 'The classic 9/6 pay table' },
    { label: 'Bonus Poker', desc: 'Extra pays for four of a kind' },
  ];
  const START = 200;

  let variant = 0;
  let credits, bet, hand, held, phase, result, deck, dealT, best, wins, flash, lastWin;
  let geo = {}, btns = {};

  function table() {
    const jb = variant === 0;
    return [
      { k: 'royal', name: 'Royal Flush', pay: 250 },
      { k: 'sf', name: 'Straight Flush', pay: 50 },
      ...(jb ? [{ k: '4k', name: 'Four of a Kind', pay: 25 }] : [{ k: '4a', name: 'Four Aces', pay: 80 }, { k: '4l', name: 'Four 2s, 3s, 4s', pay: 40 }, { k: '4k', name: 'Four 5s – Ks', pay: 25 }]),
      { k: 'fh', name: 'Full House', pay: jb ? 9 : 8 },
      { k: 'fl', name: 'Flush', pay: jb ? 6 : 5 },
      { k: 'st', name: 'Straight', pay: 4 },
      { k: '3k', name: 'Three of a Kind', pay: 3 },
      { k: '2p', name: 'Two Pair', pay: 2 },
      { k: 'jb', name: 'Jacks or Better', pay: 1 },
    ];
  }
  const payFor = (row, b) => (row.k === 'royal' && b === 5 ? 4000 : row.pay * b);

  function evaluate(h) {
    const counts = {}; h.forEach(c => { counts[c.r] = (counts[c.r] || 0) + 1; });
    const groups = Object.entries(counts).map(([r, n]) => ({ r: +r, n })).sort((a, b) => b.n - a.n || b.r - a.r);
    const flush = h.every(c => c.s === h[0].s);
    const rs = h.map(c => c.r).sort((a, b) => a - b);
    const uniq = new Set(rs).size === 5;
    const wheel = rs.join() === '1,2,3,4,5';
    const broadway = rs.join() === '1,10,11,12,13';
    const straight = uniq && (rs[4] - rs[0] === 4 || wheel || broadway);
    if (straight && flush) return broadway ? 'royal' : 'sf';
    if (groups[0].n === 4) {
      if (variant === 0) return '4k';
      const r = groups[0].r;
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

  function start() {
    credits = store.get('credits', START);
    if (credits < 1) credits = START;
    bet = store.get('bet', 5);
    hand = []; held = [false, false, false, false, false]; phase = 'bet'; result = null; flash = 0; lastWin = 0;
    best = store.get('best', START); wins = store.get('bigwins', 0);
  }
  function save() { store.set('credits', credits); store.set('bet', bet); if (credits > best) { best = credits; store.set('best', best); } }

  function deal() {
    if (phase === 'deal') return drawCards();
    if (credits < bet) { if (credits <= 0) return broke(); bet = credits; }
    credits -= bet; save();
    deck = [];
    for (let s = 0; s < 4; s++) for (let k = 1; k <= 13; k++) deck.push({ r: k, s });
    PP.shuffle(deck);
    hand = deck.splice(0, 5);
    held = [false, false, false, false, false];
    dealT = [0, 1, 2, 3, 4].map(i => -i * 0.08);
    phase = 'deal'; result = evaluate(hand); lastWin = 0;
    sfx.tone(380, 0.05, 'triangle', 0.08);
    autoHold();
  }
  // suggerimento leggero: evidenzia le carte che fanno già una combinazione
  function autoHold() {
    if (!store.get('autohold', true)) return;
    const r = result;
    if (!r) return;
    const counts = {}; hand.forEach(c => { counts[c.r] = (counts[c.r] || 0) + 1; });
    if (['royal', 'sf', 'fh', 'fl', 'st', '4k', '4a', '4l'].includes(r)) held = held.map(() => true);
    else held = hand.map(c => counts[c.r] >= 2);
  }
  function drawCards() {
    hand = hand.map((c, i) => (held[i] ? c : deck.pop()));
    dealT = hand.map((_, i) => (held[i] ? 1 : -i * 0.08));
    result = evaluate(hand);
    const row = table().find(r => r.k === result);
    const win = row ? payFor(row, bet) : 0;
    credits += win; lastWin = win; save();
    phase = 'bet';
    if (win) {
      flash = 1.6;
      setTimeout(() => sfx.tone(660, 0.1, 'triangle', 0.1), 250);
      setTimeout(() => sfx.tone(880, 0.12, 'triangle', 0.1), 380);
      if (win >= bet * 25) { wins++; store.set('bigwins', wins); setTimeout(() => sfx.win(), 500); PP.burst(PP.W / 2, geo.cy, ['#ffcf3f', '#fff', '#ff6b8b', '#6ad0ff'], 70, 460, 5, 1.6, 300); }
    } else setTimeout(() => sfx.tone(220, 0.12, 'sine', 0.05, 160), 260);
    if (credits <= 0) setTimeout(broke, 1200);
  }
  function broke() {
    PP.game.overDelay = 300;
    PP.result({ title: 'Out of credits', score: best, label: 'highest balance', text: 'Credits are just for fun. Start again with a fresh stack.',
      buttons: [] });
    credits = START; save();
  }

  // ── GEOMETRIA ───────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, top = 58;
    // telefono in orizzontale: tabella a sinistra, carte a destra
    if (W / H > 1.6 && H < 560) {
      const ptW = Math.min(W * 0.42, 420), rx = 12 + ptW + 16, rw = W - rx - 12;
      const cw = Math.min(rw / 5.4, (H - top - 120) / 1.4, 140), ch = cw * 1.4, gap = cw * 0.1;
      const cy = top + 26 + ch / 2;
      geo = { W, H, top, side: true, ptX: 12, ptW, ptH: H - top - 12, cw, ch, gap, cy, x0: rx + rw / 2 - (5 * cw + 4 * gap) / 2, y0: cy - ch / 2, by: Math.min(H - 56, cy + ch / 2 + 44), bx: rx + rw / 2 };
      return;
    }
    const wide = W / H > 1.3;
    const ptH = wide ? Math.min(H * 0.34, 230) : Math.min(H * 0.3, 250);
    const cw = Math.min((W - 30) / 5.4, (H - top - ptH - 150) / 1.4, 150), ch = cw * 1.4, gap = cw * 0.1;
    const t0 = Math.max(top, (H - (ptH + 36 + ch + 120)) / 2 + 20);
    const cy = t0 + ptH + 36 + ch / 2;
    const pw = Math.min(W - 24, 760);
    geo = { W, H, top: t0, ptX: W / 2 - pw / 2, ptW: pw, ptH, cw, ch, gap, cy, x0: W / 2 - (5 * cw + 4 * gap) / 2, y0: cy - ch / 2, by: Math.min(H - 60, cy + ch / 2 + 48), bx: W / 2 };
  }

  // ── DISEGNO ─────────────────────────────────────
  function draw(ctx, W, H) {
    layout();
    // fondo: velluto blu scuro con luce dall'alto
    ctx.fillStyle = '#0d1636'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = A.pat(ctx, 'felt', { color: '#16245a', scale: 0.5 }); ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W / 2, 0, 0, W / 2, 0, H); g.addColorStop(0, 'rgba(120,150,255,.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    A.vignette(ctx, W, H, 0.6);
    if (credits === undefined) return;
    paytable(ctx);
    const { cw, ch, gap, x0, y0 } = geo;
    for (let i = 0; i < 5; i++) {
      const x = x0 + i * (cw + gap);
      const t = hand.length ? clamp(dealT[i], 0, 1) : 0;
      ctx.save(); ctx.translate(x + cw / 2, y0 + ch / 2);
      const k = Math.abs(Math.cos(t * Math.PI));
      ctx.scale(Math.max(0.04, hand.length ? k : 1), 1);
      if (!hand.length || t < 0.5) C.back(ctx, -cw / 2, -ch / 2, cw, ch, '#b3263a');
      else {
        const winning = phase === 'bet' && lastWin && flash > 0;
        C.face(ctx, -cw / 2, -ch / 2, cw, ch, hand[i], held[i] && phase === 'deal' ? 'sel' : winning ? 'hint' : null);
      }
      ctx.restore();
      if (phase === 'deal' && held[i]) {
        const bw = Math.min(cw * 0.8, 80);
        ctx.fillStyle = '#ffcf3f'; ctx.beginPath(); ctx.roundRect(x + cw / 2 - bw / 2, y0 - 30, bw, 24, 8); ctx.fill();
        PP.text('HELD', x + cw / 2, y0 - 17.5, 13, '#2a1a00', 'center', 900);
      }
    }
    // risultato
    const row = table().find(r => r.k === result);
    if (hand.length) {
      const msg = phase === 'deal' ? (row ? row.name : 'Choose cards to hold') : row ? `${row.name}  +${lastWin}` : 'No win';
      const pulse = phase === 'bet' && row ? 1 + Math.sin(PP.time * 8) * 0.04 * Math.min(1, flash) : 1;
      PP.text(msg, geo.bx, y0 + ch + 22, 18 * pulse, row ? '#ffcf3f' : 'rgba(255,255,255,.7)', 'center', 850);
    } else PP.text('Press Deal to play', geo.bx, y0 + ch + 22, 17, 'rgba(255,255,255,.7)', 'center', 750);
    // pulsantiera
    const by = geo.by, bh = 46;
    const bwSmall = Math.min(110, ((geo.side ? W - geo.ptW - 40 : W) - 40) / 4.2), bx = geo.bx;
    btns.one = A.button(ctx, bx - bwSmall * 2.1, by, bwSmall, bh, 'Bet one', { disabled: phase === 'deal' });
    btns.max = A.button(ctx, bx - bwSmall * 1.0, by, bwSmall, bh, 'Bet max', { disabled: phase === 'deal' });
    btns.deal = A.button(ctx, bx + bwSmall * 0.1, by, bwSmall * 2, bh, phase === 'deal' ? 'Draw' : 'Deal', { primary: true, color: '#ffcf3f' });
    // crediti
    PP.text(`${credits}`, 14, 24, 22, '#ffcf3f', 'left', 900);
    PP.text(`credits · bet ${bet}`, 14, 45, 11.5, 'rgba(255,255,255,.75)', 'left', 650);
    PP.drawFx();
    A.grain(ctx, W, H, 0.04);
  }

  function paytable(ctx) {
    const { W, top, ptH } = geo;
    const rows = table();
    const pw = geo.ptW, px = geo.ptX;
    A.panel(ctx, px, top, pw, ptH, 14, '#1b2a6b', { depth: 4 });
    const pad = 10, rh = (ptH - pad * 2) / rows.length;
    const nameW = pw * (pw < 520 ? 0.42 : 0.36), colW = (pw - nameW - pad * 2) / 5;
    // colonna della puntata attuale
    ctx.fillStyle = 'rgba(255,207,63,.16)';
    ctx.fillRect(px + pad + nameW + (bet - 1) * colW, top + pad - 2, colW, ptH - pad * 2 + 4);
    const fs = Math.min(clamp(rh * 0.62, 8, 15), colW * 0.3, nameW / 9.5);
    rows.forEach((r, i) => {
      const y = top + pad + i * rh + rh / 2;
      const hit = r.k === result && hand.length;
      if (hit) { ctx.fillStyle = phase === 'deal' ? 'rgba(255,255,255,.12)' : `rgba(255,207,63,${0.25 + 0.2 * Math.sin(PP.time * 10)})`; ctx.fillRect(px + 4, y - rh / 2, pw - 8, rh); }
      PP.text(r.name.toUpperCase(), px + pad + 4, y, fs, hit ? '#fff' : '#ffe9a8', 'left', 850);
      for (let b = 1; b <= 5; b++) PP.text(`${payFor(r, b)}`, px + pad + nameW + (b - 0.5) * colW, y, fs, b === bet ? '#fff' : 'rgba(255,233,168,.7)', 'center', 800);
    });
  }

  // ── INPUT ───────────────────────────────────────
  function toggle(i) { if (phase !== 'deal') return; held[i] = !held[i]; sfx.tone(held[i] ? 640 : 420, 0.04, 'sine', 0.07); }
  function pointerDown(p) {
    if (credits === undefined) return;
    if (A.hit(p, btns.deal)) return deal();
    if (A.hit(p, btns.one)) { bet = bet % 5 + 1; sfx.tone(500 + bet * 40, 0.04, 'triangle', 0.07); save(); return; }
    if (A.hit(p, btns.max)) { bet = 5; save(); return deal(); }
    const { cw, ch, gap, x0, y0 } = geo;
    for (let i = 0; i < 5; i++) { const x = x0 + i * (cw + gap); if (p.x >= x && p.x <= x + cw && p.y >= y0 - 30 && p.y <= y0 + ch) return toggle(i); }
  }
  function keyDown(code) {
    if (/^Digit[1-5]$/.test(code)) toggle(+code.slice(5) - 1);
    else if (code === 'Enter' || code === 'Space') deal();
    else if (code === 'KeyB' && phase === 'bet') { bet = bet % 5 + 1; save(); }
  }
  function update(dt) {
    if (dealT) for (let i = 0; i < 5; i++) dealT[i] = Math.min(1, dealT[i] + dt * 4.5);
    flash = Math.max(0, flash - dt);
  }

  function demo(n) {
    start();
    credits = [0, 240, 315, 180][n];
    if (n === 0) return;
    deal();
    const fixed = {
      1: [{ r: 11, s: 1 }, { r: 11, s: 0 }, { r: 4, s: 2 }, { r: 9, s: 3 }, { r: 2, s: 1 }],
      2: [{ r: 10, s: 2 }, { r: 11, s: 2 }, { r: 12, s: 2 }, { r: 13, s: 2 }, { r: 1, s: 2 }],
      3: [{ r: 7, s: 0 }, { r: 7, s: 1 }, { r: 7, s: 3 }, { r: 5, s: 2 }, { r: 5, s: 0 }],
    }[n];
    hand = fixed; result = evaluate(hand); autoHold(); dealT = [1, 1, 1, 1, 1];
    if (n >= 2) { phase = 'bet'; const row = table().find(r => r.k === result); lastWin = payFor(row, bet); flash = 99; }
  }

  function icon(c, S) {
    c.fillStyle = '#0d1636'; c.fillRect(0, 0, S, S);
    c.fillStyle = A.pat(c, 'felt', { color: '#16245a', scale: 1 }); c.fillRect(0, 0, S, S);
    A.vignette(c, S, S, 0.6);
    const w = S * 0.19, h = w * 1.4;
    [10, 11, 12, 13, 1].forEach((r, i) => C.face(c, S * 0.035 + i * w * 1.02, S * 0.4, w, h, { r, s: 1 }, i === 4 ? null : null));
    c.fillStyle = '#ffcf3f'; c.beginPath(); c.roundRect(S * 0.18, S * 0.16, S * 0.64, S * 0.15, S * 0.04); c.fill();
    c.fillStyle = '#2a1a00'; c.font = `900 ${S * 0.085}px ${PP.FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ROYAL', S / 2, S * 0.237);
  }

  PP.run({
    id: GAME_ID,
    title: 'Video Poker',
    intro: 'Hold the cards you want, draw new ones and make the best poker hand.\nCredits are just for fun — no real money.',
    stats: () => [{ label: 'Credits', value: store.get('credits', START), hi: true }, { label: 'Best', value: store.get('best', START) }, { label: 'Big wins', value: store.get('bigwins', 0) }],
    choices: () => [{ label: 'Game', style: 'cards', value: variant, options: VARIANTS, onChange: i => { variant = i; store.set('variant', i); } }],
    menuButtons: () => (store.get('credits', START) !== START ? [{ label: 'Reset credits', onClick: () => { store.set('credits', START); PP.showMain(); } }] : []),
    pauseText: () => `${credits} credits`,
    init() { variant = store.get('variant', 0); },
    start, update, draw, pointerDown, keyDown, demo, icon,
  });
})();
