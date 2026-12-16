/* Fishing Game — original PewPlay game, written from scratch, deep visual
   rework: zero-bar dock-sign HUD (mode top-left, big score top-centre, red
   fullscreen + pause/sound top-right, also in the menu), full-bleed lake
   with sky, dock and water continuing past the fight column. Hold anywhere,
   no touch buttons. Gameplay, modes and saves unchanged.
   One button: hold to lift the dashed catch hoop, release to let it sink.
   Keep the darting fish inside the hoop until the meter fills to 100%.
   Graphics and sounds are generated in code; no external assets or network. */
(function () {
  'use strict';

  var W = 960, H = 600;
  var COL = { x: 600, w: 190, top: 176, bot: 556 };   // fight column in the water
  var METER = { x: 826, w: 34, top: 176, bot: 556 };
  var FISH_X = COL.x + COL.w / 2;

  var MODES = {
    gentle:  { label: 'Gentle',      hoop: 92, drain: 0.055, fishSpeed: 0.78, mult: 1,   escape: false },
    classic: { label: 'Classic',     hoop: 76, drain: 0.075, fishSpeed: 1.0,  mult: 1,   escape: true },
    trophy:  { label: 'Trophy ×1.5', hoop: 60, drain: 0.10, fishSpeed: 1.28, mult: 1.5, escape: true }
  };

  /* Eight original species. Shape + pattern + name, never colour alone. */
  var SPECIES = [
    { id: 'minnow',   name: 'Pebble Minnow',  rarity: 1, weight: [0.1, 0.4],  points: 20,  len: 74,  body: '#9fb7c9', fin: '#6e8ca3', pattern: 'dots',     speed: 150, dart: 0.5, fill: 0.41, depth: [0.25, 0.8] },
    { id: 'perch',    name: 'Sunny Perch',    rarity: 1, weight: [0.3, 0.9],  points: 30,  len: 92,  body: '#f2b544', fin: '#d97b2f', pattern: 'stripes',  speed: 175, dart: 0.7, fill: 0.38, depth: [0.15, 0.65] },
    { id: 'carp',     name: 'Bubble Carp',    rarity: 2, weight: [0.8, 2.2],  points: 45,  len: 104, body: '#e88ca0', fin: '#c25b78', pattern: 'rings',    speed: 145, dart: 0.45, fill: 0.35, depth: [0.45, 0.95] },
    { id: 'pike',     name: 'Reed Pike',      rarity: 2, weight: [1.0, 3.0],  points: 60,  len: 128, body: '#5da86b', fin: '#3c7a48', pattern: 'chevrons', speed: 230, dart: 1.1, fill: 0.32, depth: [0.2, 0.8] },
    { id: 'koi',      name: 'Coral Koi',      rarity: 3, weight: [0.6, 1.8],  points: 90,  len: 108, body: '#f6f0e6', fin: '#ff7a66', pattern: 'patches',  speed: 200, dart: 0.9, fill: 0.30, depth: [0.1, 0.6] },
    { id: 'eel',      name: 'Dusk Eel',       rarity: 3, weight: [0.5, 1.6],  points: 110, len: 138, body: '#7a6fd0', fin: '#54479e', pattern: 'wave',     speed: 255, dart: 1.3, fill: 0.28, depth: [0.35, 1.0] },
    { id: 'trout',    name: 'Star Trout',     rarity: 4, weight: [0.9, 2.6],  points: 160, len: 112, body: '#39a7c7', fin: '#22708c', pattern: 'stars',    speed: 285, dart: 1.5, fill: 0.26, depth: [0.05, 0.55] },
    { id: 'sturgeon', name: 'Moon Sturgeon',  rarity: 5, weight: [4.0, 9.5],  points: 300, len: 146, body: '#c9d4e8', fin: '#8fa3c4', pattern: 'crescent', speed: 320, dart: 1.7, fill: 0.23, depth: [0.3, 0.95] }
  ];
  var CHEST = { id: 'chest', name: 'Sunken Treasure Chest', rarity: 4, weight: [2, 2], points: 150, len: 96, body: '#b07a3f', fin: '#8a5a33', pattern: 'chest', speed: 120, dart: 0.35, fill: 0.46, depth: [0.7, 1.0] };

  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var viewK = 1, viewOX = 0, viewOY = 0, dpr = 1;
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = window.innerWidth, h = window.innerHeight;
    if (!w || !h) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    /* the lake lives below the HUD signs; sky and water fill the rest */
    var sb = $('scoreboard');
    var hudTop = (state !== 'menu' && sb && !sb.classList.contains('hidden'))
      ? sb.getBoundingClientRect().bottom + 8
      : (w <= 640 ? 150 : h <= 520 ? 88 : 108);
    var availH = Math.max(180, h - hudTop);
    viewK = Math.min(w / W, availH / H);
    viewOX = (w - W * viewK) / 2;
    viewOY = hudTop + (availH - H * viewK) * (h > w ? 0.22 : 0.5);
  }
  window.addEventListener('resize', resize);

  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- saves (prefixed) ---------- */
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('fishing:' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('fishing:' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  };
  var mode = MODES[store.get('mode', 'classic')] ? store.get('mode', 'classic') : 'classic';
  var muted = !!store.get('muted', false);
  var collection = store.get('collection', {});       // id -> {count, best}
  var totalCaught = store.get('totalCaught', 0);
  var fastest = store.get('fastest', null);          // seconds
  var bestScore = store.get('bestScore', {});        // mode -> score

  /* ---------- audio (WebAudio, from code) ---------- */
  var AC = null;
  function audio() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
    if (AC && AC.state === 'suspended') AC.resume();
    return AC;
  }
  function tone(freq, dur, type, vol, slideTo, delay) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var t = ac.currentTime + (delay || 0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
    g.gain.setValueAtTime(vol || 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function sfx(name) {
    if (name === 'splash') { tone(420, 0.22, 'sine', 0.10, 140); tone(760, 0.14, 'triangle', 0.06, 300, 0.03); }
    else if (name === 'tick') tone(880, 0.05, 'triangle', 0.035);
    else if (name === 'catch') { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.11, null, i * 0.09); }); }
    else if (name === 'perfect') { [784, 988, 1175, 1568].forEach(function (f, i) { tone(f, 0.26, 'sine', 0.11, null, i * 0.08); }); }
    else if (name === 'escape') tone(392, 0.5, 'sine', 0.10, 130);
    else if (name === 'click') tone(620, 0.06, 'triangle', 0.06);
  }

  /* ---------- state ---------- */
  var state = 'menu';            // menu | ready | fighting | paused | panel
  var prevState = 'ready';
  var score = 0, caughtSession = 0, casts = 0, streak = 0;
  var fish = null, fishY = 0, fishVel = 0, fishTarget = 0, fishTimer = 0, fishPhase = 0;
  var zoneY = 0, zoneVel = 0, hold = false;
  var meter = 0.35, minMeter = 0.35, fightTime = 0, tickAt = 0;
  var demo = false, bannerTimer = 0, bubbles = [], splashes = [];
  var lastCatch = null;

  function M() { return MODES[mode]; }
  function depthY(f) { return COL.top + f * (COL.bot - COL.top); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function pickSpecies() {
    if (Math.random() < 0.07) return CHEST;
    var weights = [30, 24, 16, 12, 8, 5, 3.4, 1.6], sum = 0, i;
    for (i = 0; i < weights.length; i++) sum += weights[i];
    var r = Math.random() * sum;
    for (i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) return SPECIES[i]; }
    return SPECIES[0];
  }

  function newCast(forced) {
    fish = forced || pickSpecies();
    casts++;
    var f = fish.depth[0] + Math.random() * (fish.depth[1] - fish.depth[0]);
    fishY = depthY(f); fishVel = 0; fishTarget = fishY; fishTimer = 0.4;
    zoneY = depthY(0.72); zoneVel = 0;
    meter = 0.35; minMeter = 0.35; fightTime = 0; hold = false;
    state = 'ready';
    banner('Something is biting… hold!');
    announce('A fish is biting. Hold to lift the hoop and start the fight.');
    updateHud();
  }

  function startSession() {
    score = 0; caughtSession = 0; casts = 0; streak = 0; demo = false;
    $('start').classList.add('hidden');
    $('hud-mode').classList.remove('hidden');
    $('scoreboard').classList.remove('hidden');
    $('btn-pause').classList.remove('hidden');
    hidePanel();
    resize();
    newCast();
    sfx('splash');
  }

  function toMenu() {
    state = 'menu'; hold = false; demo = false;
    if (score > (bestScore[mode] || 0)) { bestScore[mode] = score; store.set('bestScore', bestScore); }
    hidePanel();
    $('hud-mode').classList.add('hidden');
    $('scoreboard').classList.add('hidden');
    $('btn-pause').classList.add('hidden');
    banner('');
    $('start').classList.remove('hidden');
    renderRecord();
  }

  /* ---------- fight simulation, fixed step 120/s ---------- */
  function step(dt) {
    if (state !== 'fighting' && state !== 'ready') return;
    if (demo) return;
    if (state === 'ready') {
      if (!hold) return;
      state = 'fighting';
      banner('');
      sfx('splash');
    }
    fightTime += dt;

    /* hoop physics: lift while held, sink on release, bounce off the ends */
    var accel = hold ? -2700 : 1550;
    zoneVel += accel * dt;
    zoneVel *= Math.pow(0.32, dt);                    // water drag
    zoneVel = clamp(zoneVel, -920, 920);
    zoneY += zoneVel * dt;
    var half = M().hoop / 2;
    if (zoneY < COL.top + half) { zoneY = COL.top + half; zoneVel = Math.abs(zoneVel) * 0.35; }
    if (zoneY > COL.bot - half) { zoneY = COL.bot - half; zoneVel = -Math.abs(zoneVel) * 0.45; }

    /* fish: steers to a new depth every so often, darts by species temper */
    fishTimer -= dt;
    if (fishTimer <= 0) {
      var f = fish.depth[0] + Math.random() * (fish.depth[1] - fish.depth[0]);
      fishTarget = depthY(f);
      fishTimer = (0.55 + Math.random() * 1.15) / (0.6 + fish.dart * 0.55);
    }
    var maxV = fish.speed * M().fishSpeed;
    var want = clamp((fishTarget - fishY) * 3.2, -maxV, maxV);
    fishVel += clamp(want - fishVel, -1400 * dt * (0.7 + fish.dart * 0.5), 1400 * dt * (0.7 + fish.dart * 0.5));
    fishY += fishVel * dt;
    fishY = clamp(fishY, COL.top + 26, COL.bot - 26);
    fishPhase += dt * (4 + Math.abs(fishVel) * 0.02);

    var inside = Math.abs(fishY - zoneY) <= half;
    if (inside) {
      meter += fish.fill * dt;
      if (fightTime - tickAt > 0.28) { tickAt = fightTime; sfx('tick'); }
    } else {
      meter -= M().drain * dt;
    }
    meter = clamp(meter, 0, 1);
    if (meter < minMeter) minMeter = meter;

    if (meter >= 1) landFish();
    else if (meter <= 0 && M().escape && fightTime > 1.2) fishEscapes();
    if (!M().escape && meter < 0.02) meter = 0.02;   // Gentle: never escapes
    updateHud();
  }

  function landFish() {
    var perfect = minMeter >= 0.30;
    var weight = fish.weight[0] + Math.random() * (fish.weight[1] - fish.weight[0]);
    var timeBonus = Math.max(0, Math.round(60 - fightTime * 4));
    var pts = Math.round((fish.points + timeBonus) * M().mult);
    if (perfect) { streak++; pts += 25 * streak; } else streak = 0;
    score += pts; caughtSession++; totalCaught++;
    var rec = collection[fish.id] || { count: 0, best: 0 };
    var isNew = rec.count === 0;
    rec.count++; if (weight > rec.best) rec.best = Math.round(weight * 10) / 10;
    collection[fish.id] = rec;
    store.set('collection', collection);
    store.set('totalCaught', totalCaught);
    if (fastest === null || fightTime < fastest) { fastest = Math.round(fightTime * 10) / 10; store.set('fastest', fastest); }
    lastCatch = { fish: fish, weight: weight, pts: pts, perfect: perfect, isNew: isNew, time: fightTime };
    state = 'panel'; hold = false;
    sfx(perfect ? 'perfect' : 'catch');
    splash(FISH_X, 168, 26);
    banner(perfect ? '★ PERFECT! ★' : 'Nice catch!');
    announce('Caught a ' + fish.name + ', ' + weight.toFixed(1) + ' kilograms, ' + pts + ' points' + (perfect ? ', perfect catch' : '') + '.');
    showPanel(
      (perfect ? '★ Perfect catch ★' : 'Nice catch!'),
      fish.name + '  ' + stars(fish.rarity),
      weight.toFixed(1) + ' kg · landed in ' + fightTime.toFixed(1) + 's · +' + pts + ' points' +
        (isNew ? ' · NEW species in your log!' : ' · caught ×' + rec.count + ' so far') +
        (perfect ? ' · Perfect streak ★' + streak : '') +
        '. Score ' + score + '.',
      'Fish again', 'Main menu');
    updateHud();
  }

  function fishEscapes() {
    streak = 0;
    state = 'panel'; hold = false;
    sfx('escape');
    banner('It slipped away…');
    announce('The fish escaped. The meter drained to zero.');
    showPanel('It slipped away…', 'The ' + fish.name + ' escaped',
      'The meter drained to 0%. Feather the hold to hover the hoop instead of holding it flat out. Score ' + score + '.',
      'Cast again', 'Main menu');
    updateHud();
  }

  function stars(n) { var s = ''; for (var i = 0; i < 5; i++) s += i < n ? '★' : '☆'; return s; }

  /* ---------- HUD / panels ---------- */
  var hudCache = '';
  function updateHud() {
    var key = [mode, score, caughtSession, streak, fightTime.toFixed(1)].join('|');
    if (key === hudCache) return;
    hudCache = key;
    $('hud-mode-name').textContent = M().label;
    $('hud-mode-sub').textContent = mode === 'gentle' ? 'Big hoop · never escapes'
      : mode === 'trophy' ? 'Small hoop · wild fish · 1.5× points'
      : 'Drain to 0% and it escapes';
    $('stat-score').textContent = score;
    $('stat-caught').textContent = caughtSession;
    $('stat-streak').textContent = streak;
    $('stat-time').textContent = fightTime.toFixed(1) + 's';
  }
  function announce(msg) { $('live').textContent = msg; }
  function banner(msg) {
    var b = $('banner');
    b.textContent = msg;
    b.classList.toggle('show', !!msg);
    bannerTimer = msg ? 1.6 : 0;
  }
  function showPanel(eyebrow, name, text, primary, secondary) {
    $('ov-title').textContent = eyebrow;
    $('ov-name').textContent = name;
    $('ov-text').textContent = text;
    $('ov-primary').textContent = primary;
    $('ov-secondary').textContent = secondary;
    $('overlay').classList.remove('hidden');
    $('ov-primary').focus();
  }
  function hidePanel() { $('overlay').classList.add('hidden'); }

  function pauseGame() {
    if (state !== 'fighting' && state !== 'ready') return;
    prevState = state; state = 'paused'; hold = false;
    showPanel('Paused', 'Fishing Game',
      'Score ' + score + ' · caught ' + caughtSession + ' this session · best ' + M().label + ' score ' + (bestScore[mode] || 0) + '.',
      'Resume', 'Main menu');
  }
  function resumeGame() {
    if (state !== 'paused') return;
    state = prevState; hidePanel();
  }

  function renderRecord() {
    var kinds = SPECIES.filter(function (s) { return collection[s.id] && collection[s.id].count > 0; }).length;
    var bits = [];
    bits.push('Species log: ' + kinds + '/' + SPECIES.length);
    bits.push('fish landed: ' + totalCaught);
    if (fastest !== null) bits.push('fastest catch: ' + fastest.toFixed(1) + 's');
    if (bestScore[mode]) bits.push('best ' + M().label + ' score: ' + bestScore[mode]);
    $('record').textContent = bits.join(' · ');
    document.querySelectorAll('[data-mode]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-mode') === mode ? 'true' : 'false');
      b.classList.toggle('sel', b.getAttribute('data-mode') === mode);
    });
  }

  /* ---------- drawing ---------- */
  function dark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function splash(x, y, n) {
    if (reduced) n = Math.min(n, 6);
    for (var i = 0; i < n; i++) {
      splashes.push({ x: x + (Math.random() - 0.5) * 70, y: y, vx: (Math.random() - 0.5) * 260, vy: -120 - Math.random() * 240, life: 0.7 + Math.random() * 0.4 });
    }
  }

  function drawFish(x, y, sp, t, flip) {
    var L = sp.len, hgt = L * (sp.id === 'eel' ? 0.30 : sp.id === 'carp' ? 0.58 : 0.46);
    ctx.save(); ctx.translate(x, y); if (flip) ctx.scale(-1, 1);
    var wag = Math.sin(t * 9) * 0.16;
    if (sp.pattern === 'chest') {
      ctx.fillStyle = sp.body; rr(-L / 2, -hgt / 2, L, hgt, 10); ctx.fill();
      ctx.fillStyle = sp.fin; rr(-L / 2, -hgt / 2, L, hgt * 0.34, 10); ctx.fill();
      ctx.strokeStyle = '#5b3a1e'; ctx.lineWidth = 4; rr(-L / 2, -hgt / 2, L, hgt, 10); ctx.stroke();
      ctx.fillStyle = '#ffd166'; rr(-11, -12, 22, 26, 5); ctx.fill();
      ctx.fillStyle = '#5b3a1e'; ctx.beginPath(); ctx.arc(0, 0, 5, 0, 7); ctx.fill();
      ctx.restore(); return;
    }
    /* tail */
    ctx.save(); ctx.translate(-L / 2 + 4, 0); ctx.rotate(wag);
    ctx.fillStyle = sp.fin;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-L * 0.30, -hgt * 0.62); ctx.lineTo(-L * 0.24, 0); ctx.lineTo(-L * 0.30, hgt * 0.62); ctx.closePath(); ctx.fill();
    ctx.restore();
    /* body */
    var grad = ctx.createLinearGradient(0, -hgt / 2, 0, hgt / 2);
    grad.addColorStop(0, sp.body); grad.addColorStop(1, sp.fin);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-L / 2, 0);
    ctx.quadraticCurveTo(-L * 0.1, -hgt * 0.62, L * 0.28, -hgt * 0.34);
    ctx.quadraticCurveTo(L / 2, -hgt * 0.1, L / 2, 0);
    ctx.quadraticCurveTo(L / 2, hgt * 0.1, L * 0.28, hgt * 0.34);
    ctx.quadraticCurveTo(-L * 0.1, hgt * 0.62, -L / 2, 0);
    ctx.fill();
    ctx.strokeStyle = 'rgba(10,40,60,.35)'; ctx.lineWidth = 2.5; ctx.stroke();
    /* dorsal fin */
    ctx.fillStyle = sp.fin;
    ctx.beginPath(); ctx.moveTo(-L * 0.12, -hgt * 0.42); ctx.quadraticCurveTo(L * 0.05, -hgt * 0.85, L * 0.2, -hgt * 0.36); ctx.closePath(); ctx.fill();
    /* patterns — shape language per species (colourblind-safe) */
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-L / 2, 0);
    ctx.quadraticCurveTo(-L * 0.1, -hgt * 0.62, L * 0.28, -hgt * 0.34);
    ctx.quadraticCurveTo(L / 2, -hgt * 0.1, L / 2, 0);
    ctx.quadraticCurveTo(L / 2, hgt * 0.1, L * 0.28, hgt * 0.34);
    ctx.quadraticCurveTo(-L * 0.1, hgt * 0.62, -L / 2, 0);
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.strokeStyle = 'rgba(255,255,255,.9)';
    var i, px, py;
    if (sp.pattern === 'dots') {
      for (i = 0; i < 9; i++) { px = -L * 0.34 + (i % 3) * L * 0.24; py = (Math.floor(i / 3) - 1) * hgt * 0.26; ctx.beginPath(); ctx.arc(px, py, 4.6, 0, 7); ctx.fill(); }
    } else if (sp.pattern === 'stripes') {
      ctx.lineWidth = 7;
      for (i = 0; i < 4; i++) { px = -L * 0.3 + i * L * 0.19; ctx.beginPath(); ctx.moveTo(px, -hgt / 2); ctx.lineTo(px - 8, hgt / 2); ctx.stroke(); }
    } else if (sp.pattern === 'rings') {
      ctx.lineWidth = 4;
      for (i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(-L * 0.26 + i * L * 0.2, (i % 2 ? -1 : 1) * hgt * 0.14, 9, 0, 7); ctx.stroke(); }
    } else if (sp.pattern === 'chevrons') {
      ctx.lineWidth = 5; ctx.lineCap = 'round';
      for (i = 0; i < 4; i++) { px = -L * 0.32 + i * L * 0.2; ctx.beginPath(); ctx.moveTo(px - 8, -hgt * 0.3); ctx.lineTo(px + 6, 0); ctx.lineTo(px - 8, hgt * 0.3); ctx.stroke(); }
    } else if (sp.pattern === 'patches') {
      ctx.fillStyle = '#ff7a66';
      [[-0.28, -0.14, 17], [0.02, 0.16, 21], [0.26, -0.18, 13]].forEach(function (p) {
        ctx.beginPath(); ctx.ellipse(p[0] * L, p[1] * hgt, p[2], p[2] * 0.72, 0.4, 0, 7); ctx.fill();
      });
    } else if (sp.pattern === 'wave') {
      ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.beginPath();
      for (i = 0; i <= 24; i++) { px = -L * 0.42 + (i / 24) * L * 0.8; py = Math.sin(i / 24 * Math.PI * 3) * hgt * 0.2; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
      ctx.stroke();
    } else if (sp.pattern === 'stars') {
      ctx.fillStyle = '#fff3b0';
      [[-0.3, -0.12], [-0.08, 0.16], [0.14, -0.16], [0.3, 0.1]].forEach(function (p) {
        px = p[0] * L; py = p[1] * hgt; ctx.beginPath();
        for (var k = 0; k < 10; k++) { var a = k * Math.PI / 5 - Math.PI / 2, rad = k % 2 ? 4 : 9; var sx = px + Math.cos(a) * rad, sy = py + Math.sin(a) * rad; k ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); }
        ctx.closePath(); ctx.fill();
      });
    } else if (sp.pattern === 'crescent') {
      ctx.fillStyle = '#fff7d6';
      ctx.beginPath(); ctx.arc(-L * 0.05, 0, hgt * 0.34, 0, 7); ctx.fill();
      ctx.fillStyle = sp.body;
      ctx.beginPath(); ctx.arc(L * 0.03, -hgt * 0.08, hgt * 0.3, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff7d6';
      ctx.beginPath(); ctx.arc(L * 0.24, -hgt * 0.2, 4, 0, 7); ctx.fill();
    }
    ctx.restore();
    /* eye + gill + mouth */
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(L * 0.34, -hgt * 0.12, 7, 0, 7); ctx.fill();
    ctx.fillStyle = '#123a5e'; ctx.beginPath(); ctx.arc(L * 0.36, -hgt * 0.12, 3.6, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(10,40,60,.45)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(L * 0.2, 0, hgt * 0.3, -1.1, 1.1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(L * 0.44, hgt * 0.1); ctx.quadraticCurveTo(L * 0.5, hgt * 0.16, L * 0.44, hgt * 0.22); ctx.stroke();
    ctx.restore();
  }

  function draw(t) {
    var dk = dark();
    var B = 2600; // scene continues past the world on every side: full-bleed lake
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = dk ? '#081f33' : '#14506e';
    ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
    ctx.translate(viewOX, viewOY);
    ctx.scale(viewK, viewK);
    /* sky */
    var sky = ctx.createLinearGradient(0, -B, 0, 168);
    if (dk) { sky.addColorStop(0, '#0a1226'); sky.addColorStop(1, '#274067'); }
    else { sky.addColorStop(0, '#7cc3e8'); sky.addColorStop(1, '#e8f6ee'); }
    ctx.fillStyle = sky; ctx.fillRect(-B, -B, W + 2 * B, 168 + B);
    /* clouds + dawn birds */
    ctx.fillStyle = dk ? 'rgba(200,220,245,.16)' : 'rgba(255,255,255,.88)';
    [[120, 52, 1], [430, 34, 0.75], [700, 84, 0.9], [-260, 70, 1.1], [1120, 46, 1], [60, -120, 1.3], [820, -160, 1.2]].forEach(function (c) {
      var cx = c[0] + (reduced ? 0 : Math.sin(t * 0.12 + c[0]) * 10);
      ctx.beginPath();
      ctx.ellipse(cx, c[1], 52 * c[2], 17 * c[2], 0, 0, 7);
      ctx.ellipse(cx + 34 * c[2], c[1] - 12 * c[2], 36 * c[2], 15 * c[2], 0, 0, 7);
      ctx.ellipse(cx - 38 * c[2], c[1] - 6 * c[2], 30 * c[2], 12 * c[2], 0, 0, 7);
      ctx.fill();
    });
    ctx.strokeStyle = dk ? 'rgba(220,235,255,.6)' : 'rgba(18,58,94,.55)';
    ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    [[300, 66], [352, 48], [560, 92], [-140, 44], [1040, 74]].forEach(function (b, i) {
      var flap = reduced ? 0 : Math.sin(t * 5 + i * 1.7) * 4;
      ctx.beginPath();
      ctx.moveTo(b[0] - 13, b[1] + flap); ctx.quadraticCurveTo(b[0] - 4, b[1] - 6, b[0], b[1]);
      ctx.quadraticCurveTo(b[0] + 4, b[1] - 6, b[0] + 13, b[1] + flap); ctx.stroke();
    });
    /* sun / moon */
    ctx.fillStyle = dk ? '#f4ecd2' : '#ffd166';
    ctx.beginPath(); ctx.arc(872, 58, 30, 0, 7); ctx.fill();
    if (dk) { ctx.fillStyle = '#101830'; ctx.beginPath(); ctx.arc(886, 50, 26, 0, 7); ctx.fill(); }
    else { ctx.fillStyle = 'rgba(255,209,102,.35)'; ctx.beginPath(); ctx.arc(872, 58, 46, 0, 7); ctx.fill(); }
    /* hills */
    ctx.fillStyle = dk ? '#1d2c4a' : '#8fd0b2';
    ctx.beginPath(); ctx.moveTo(-B, 168);
    ctx.quadraticCurveTo(-900, 84, -420, 146); ctx.quadraticCurveTo(-120, 196, 180, 132);
    ctx.quadraticCurveTo(420, 88, 640, 146); ctx.quadraticCurveTo(860, 196, 1120, 126);
    ctx.quadraticCurveTo(1500, 70, 1900, 142); ctx.lineTo(B, 168); ctx.closePath(); ctx.fill();
    /* pine silhouettes on the far shore */
    ctx.fillStyle = dk ? '#14233d' : '#4d9a76';
    [-520, -430, -90, 250, 1180, 1280, 1620].forEach(function (px, i) {
      var ph = 44 + (i % 3) * 14, py = 158 - (i % 2) * 12;
      ctx.beginPath(); ctx.moveTo(px, py - ph); ctx.lineTo(px - 17, py); ctx.lineTo(px + 17, py); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(px, py - ph - 22); ctx.lineTo(px - 12, py - ph + 16); ctx.lineTo(px + 12, py - ph + 16); ctx.closePath(); ctx.fill();
    });

    /* water */
    var wat = ctx.createLinearGradient(0, 168, 0, H);
    if (dk) { wat.addColorStop(0, '#14425f'); wat.addColorStop(1, '#081f33'); }
    else { wat.addColorStop(0, '#2b93b8'); wat.addColorStop(1, '#14506e'); }
    ctx.fillStyle = wat; ctx.fillRect(-B, 168, W + 2 * B, H - 168 + B);
    /* light rays */
    ctx.fillStyle = dk ? 'rgba(160,200,255,.05)' : 'rgba(255,255,220,.10)';
    for (var i = 0; i < 4; i++) {
      var rx = 120 + i * 230 + Math.sin(t * 0.4 + i) * 14;
      ctx.beginPath(); ctx.moveTo(rx, 168); ctx.lineTo(rx + 60, 168); ctx.lineTo(rx + 150, H + B); ctx.lineTo(rx + 40, H + B); ctx.closePath(); ctx.fill();
    }
    /* surface waves */
    ctx.strokeStyle = dk ? 'rgba(200,230,255,.5)' : 'rgba(255,255,255,.75)';
    ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath();
    for (var x = -B; x <= W + B; x += 16) { var y = 168 + Math.sin(x * 0.03 + t * 2.2) * 3; x > -B ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
    /* lake bed + weeds + rocks */
    ctx.fillStyle = dk ? '#0b2a3f' : '#0f4460';
    ctx.beginPath(); ctx.moveTo(-B, H + B); ctx.lineTo(-B, 560);
    ctx.quadraticCurveTo(-600, 596, 0, 566); ctx.quadraticCurveTo(300, 540, 560, 568);
    ctx.quadraticCurveTo(800, 592, 960, 562); ctx.quadraticCurveTo(1500, 600, B, 556);
    ctx.lineTo(B, H + B); ctx.closePath(); ctx.fill();
    /* extra weeds + rocks in the water past the world edges (portrait depth) */
    ctx.strokeStyle = dk ? '#1f7a63' : '#2e9f8a'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    [-420, -300, 1060, 1180, 240, 700].forEach(function (wx, k) {
      var base = k < 4 ? 592 : 880 + (k % 2) * 160;
      ctx.beginPath(); ctx.moveTo(wx, base);
      ctx.quadraticCurveTo(wx + Math.sin(t * 1.4 + k * 2) * 12, base - 52, wx + Math.sin(t * 1.4 + k * 2 + 1) * 16, base - 94 - (k % 3) * 22);
      ctx.stroke();
    });
    ctx.fillStyle = dk ? '#274b63' : '#3d7d9e';
    [[-360, 582, 52], [1120, 586, 46], [180, 900, 60], [760, 1040, 70]].forEach(function (r) {
      ctx.beginPath(); ctx.ellipse(r[0], r[1], r[2], r[2] * 0.45, 0, Math.PI, 0); ctx.fill();
    });
    ctx.strokeStyle = dk ? '#1f7a63' : '#2e9f8a'; ctx.lineWidth = 7;
    [70, 108, 470, 512, 905].forEach(function (wx, k) {
      ctx.beginPath(); ctx.moveTo(wx, 592);
      ctx.quadraticCurveTo(wx + Math.sin(t * 1.4 + k * 2) * 12, 540, wx + Math.sin(t * 1.4 + k * 2 + 1) * 16, 498 - (k % 3) * 22);
      ctx.stroke();
    });
    ctx.fillStyle = dk ? '#274b63' : '#3d7d9e';
    [[180, 578, 44], [330, 586, 30], [880, 580, 38]].forEach(function (r) {
      ctx.beginPath(); ctx.ellipse(r[0], r[1], r[2], r[2] * 0.45, 0, Math.PI, 0); ctx.fill();
    });
    /* deep-water life far below the column (fills portrait depth) */
    ctx.fillStyle = dk ? 'rgba(120,180,220,.16)' : 'rgba(10,60,90,.20)';
    [[180, 760, 44], [700, 900, 56], [380, 1120, 64], [860, 1280, 48], [120, 1420, 58]].forEach(function (f, i) {
      var fx = f[0] + (reduced ? 0 : Math.sin(t * 0.3 + i * 2) * 26);
      ctx.beginPath(); ctx.ellipse(fx, f[1], f[2], f[2] * 0.4, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.moveTo(fx - f[2] * 0.92, f[1]); ctx.lineTo(fx - f[2] * 1.5, f[1] - f[2] * 0.44); ctx.lineTo(fx - f[2] * 1.5, f[1] + f[2] * 0.44); ctx.closePath(); ctx.fill();
    });
    ctx.strokeStyle = dk ? '#1a6a54' : '#27876f'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    [60, 300, 560, 820].forEach(function (wx, k) {
      var base = 1560;
      ctx.beginPath(); ctx.moveTo(wx, base);
      ctx.quadraticCurveTo(wx + Math.sin(t * 1.2 + k * 2) * 18, base - 160, wx + Math.sin(t * 1.2 + k * 2 + 1) * 26, base - 300 - (k % 3) * 70);
      ctx.stroke();
    });
    ctx.fillStyle = 'rgba(255,255,255,.4)';
    for (i = 0; i < 16; i++) {
      var bx2 = 90 + (i * 173) % 820, by2 = 700 + ((i * 211 + (reduced ? 0 : t * 22)) % 760);
      ctx.beginPath(); ctx.arc(bx2, by2, 2.6 + (i % 3), 0, 7); ctx.fill();
    }
    /* background silhouette fish */
    ctx.fillStyle = dk ? 'rgba(120,180,220,.20)' : 'rgba(10,60,90,.22)';
    for (i = 0; i < 3; i++) {
      var bx = ((t * (14 + i * 7) + i * 340) % 1150) - 90, by = 250 + i * 105 + Math.sin(t + i * 2) * 12;
      ctx.beginPath(); ctx.ellipse(bx, by, 30, 12, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.moveTo(bx - 28, by); ctx.lineTo(bx - 46, by - 13); ctx.lineTo(bx - 46, by + 13); ctx.closePath(); ctx.fill();
    }
    /* bubbles */
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    bubbles.forEach(function (b) { ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.fill(); });

    /* dock */
    ctx.fillStyle = dk ? '#5b3a1e' : '#8a5a33';
    ctx.fillRect(-B, 152, 330 + B, 16);
    ctx.fillStyle = dk ? '#4a2f18' : '#6f4525';
    [-520, -380, -240, -110, 36, 150, 282].forEach(function (px) { ctx.fillRect(px, 168, 16, 92); });
    ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 2;
    for (x = -B + 20; x < 330; x += 44) { ctx.beginPath(); ctx.moveTo(x, 152); ctx.lineTo(x, 168); ctx.stroke(); }
    /* reeds + lily pads by the dock, crate and lantern on the planks */
    ctx.strokeStyle = dk ? '#1f7a63' : '#2e9f8a'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    [356, 378, 402, -180, -150].forEach(function (rx2, k) {
      ctx.beginPath(); ctx.moveTo(rx2, 196);
      ctx.quadraticCurveTo(rx2 + Math.sin(t * 1.6 + k) * 6, 158, rx2 + Math.sin(t * 1.6 + k + 1) * 9, 124 - (k % 3) * 12);
      ctx.stroke();
    });
    ctx.fillStyle = dk ? '#1f7a63' : '#3fae7d';
    [[430, 184, 26], [478, 196, 19], [-260, 188, 24]].forEach(function (lp) {
      ctx.beginPath(); ctx.ellipse(lp[0], lp[1] + Math.sin(t * 2 + lp[0]) * 2, lp[2], lp[2] * 0.34, 0, 0.4, 6.6); ctx.fill();
    });
    ctx.fillStyle = '#b07a3f'; ctx.fillRect(24, 116, 40, 36);
    ctx.strokeStyle = '#7a5227'; ctx.lineWidth = 3; ctx.strokeRect(24, 116, 40, 36);
    ctx.beginPath(); ctx.moveTo(24, 116); ctx.lineTo(64, 152); ctx.moveTo(64, 116); ctx.lineTo(24, 152); ctx.stroke();
    var lg = ctx.createRadialGradient(306, 128, 3, 306, 128, 46);
    lg.addColorStop(0, 'rgba(255,209,102,.55)'); lg.addColorStop(1, 'rgba(255,209,102,0)');
    ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(306, 128, 46, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffd166'; rr(297, 114, 18, 26, 4); ctx.fill();
    ctx.strokeStyle = '#5b3a1e'; ctx.lineWidth = 2.6; rr(297, 114, 18, 26, 4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(300, 114); ctx.quadraticCurveTo(306, 102, 312, 114); ctx.stroke();
    /* bucket with caught fish tally */
    ctx.fillStyle = '#e5484d'; ctx.beginPath();
    ctx.moveTo(252, 118); ctx.lineTo(296, 118); ctx.lineTo(290, 152); ctx.lineTo(258, 152); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '800 19px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(String(caughtSession), 274, 143);

    /* angler: round teal friend with coral scarf */
    var ax = 168, ay = 104, bob = reduced ? 0 : Math.sin(t * 2) * 2;
    ctx.fillStyle = 'rgba(0,0,0,.18)';
    ctx.beginPath(); ctx.ellipse(ax, 154, 40, 7, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ff7a66';
    ctx.beginPath(); ctx.moveTo(ax - 24, ay + 26 + bob); ctx.lineTo(ax - 66, ay + 44 + bob + Math.sin(t * 3) * 3); ctx.lineTo(ax - 20, ay + 44 + bob); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2e9f8a';
    ctx.beginPath(); ctx.arc(ax, ay + bob, 34, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.moveTo(ax - 30, ay - 22 + bob); ctx.quadraticCurveTo(ax, ay - 52 + bob, ax + 30, ay - 22 + bob); ctx.closePath(); ctx.fill();
    ctx.fillRect(ax - 38, ay - 26 + bob, 76, 8);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(ax + 12, ay - 6 + bob, 9, 0, 7); ctx.fill();
    ctx.fillStyle = '#123a5e'; ctx.beginPath(); ctx.arc(ax + 15, ay - 6 + bob, 4.2, 0, 7); ctx.fill();
    ctx.strokeStyle = '#123a5e'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(ax + 14, ay + 8 + bob, 9, 0.15, 1.5); ctx.stroke();
    ctx.fillStyle = 'rgba(255,122,102,.65)'; ctx.beginPath(); ctx.arc(ax + 26, ay + 8 + bob, 6, 0, 7); ctx.fill();

    /* rod + line to the bobber over the column */
    var tipX = 470, tipY = 62 + bob * 0.6;
    ctx.strokeStyle = dk ? '#d8c9a8' : '#5b3a1e'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(ax + 26, ay + 18 + bob);
    ctx.quadraticCurveTo(330, 66 + bob, tipX, tipY); ctx.stroke();
    ctx.fillStyle = '#e5484d'; ctx.beginPath(); ctx.arc(ax + 40, ay + 26 + bob, 10, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.4; ctx.stroke();
    var bobY = 168 + Math.sin(t * 2.6) * 3;
    ctx.strokeStyle = dk ? 'rgba(255,255,255,.8)' : 'rgba(18,58,94,.65)';
    ctx.lineWidth = 2; ctx.setLineDash([5, 5]);
    ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.quadraticCurveTo(600, 120, FISH_X, bobY); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#e5484d'; ctx.beginPath(); ctx.arc(FISH_X, bobY, 9, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(FISH_X, bobY - 3, 9, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(FISH_X, bobY + 6, 26 + Math.sin(t * 3) * 5, 6, 0, 0, 7); ctx.stroke();

    if (state === 'menu') return;

    /* fight column */
    ctx.fillStyle = dk ? 'rgba(255,255,255,.07)' : 'rgba(255,255,255,.16)';
    rr(COL.x, COL.top, COL.w, COL.bot - COL.top, 18); ctx.fill();
    ctx.strokeStyle = dk ? 'rgba(200,230,255,.35)' : 'rgba(255,255,255,.55)';
    ctx.lineWidth = 2.4; rr(COL.x, COL.top, COL.w, COL.bot - COL.top, 18); ctx.stroke();
    /* depth ticks with labels (not colour alone) */
    ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = '700 13px system-ui, sans-serif'; ctx.textAlign = 'left';
    [0, 0.25, 0.5, 0.75, 1].forEach(function (f) {
      var y = depthY(f);
      ctx.fillRect(COL.x + 8, y - 1.5, 16, 3);
      ctx.fillText(Math.round(f * 10) + 'm', COL.x + 30, y + 4);
    });

    var half = M().hoop / 2;
    var inside = fish && Math.abs(fishY - zoneY) <= half && (state === 'fighting' || state === 'ready' || demo);

    /* catch hoop: dashed band with arrows, green tick when the fish is in */
    ctx.fillStyle = inside ? 'rgba(84,214,140,.30)' : 'rgba(255,209,102,.22)';
    rr(COL.x + 10, zoneY - half, COL.w - 20, M().hoop, 14); ctx.fill();
    ctx.strokeStyle = inside ? '#54d68c' : '#ffd166';
    ctx.lineWidth = 4; ctx.setLineDash([11, 8]);
    rr(COL.x + 10, zoneY - half, COL.w - 20, M().hoop, 14); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = inside ? '#54d68c' : '#ffd166';
    ctx.beginPath(); ctx.moveTo(FISH_X, zoneY - half - 16); ctx.lineTo(FISH_X - 10, zoneY - half - 2); ctx.lineTo(FISH_X + 10, zoneY - half - 2); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(FISH_X, zoneY + half + 16); ctx.lineTo(FISH_X - 10, zoneY + half + 2); ctx.lineTo(FISH_X + 10, zoneY + half + 2); ctx.closePath(); ctx.fill();
    if (inside) {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(COL.x + COL.w - 44, zoneY); ctx.lineTo(COL.x + COL.w - 34, zoneY + 10); ctx.lineTo(COL.x + COL.w - 18, zoneY - 12); ctx.stroke();
    }

    /* the fish (gentle sway, flips with vertical direction of travel) */
    if (fish) {
      var sway = reduced ? 0 : Math.sin(t * 1.8) * 10;
      drawFish(FISH_X + sway, fishY, fish, fishPhase, false);
      /* direction chevron: where the fish is heading */
      if (state === 'fighting' && Math.abs(fishVel) > 60) {
        var dir = fishVel > 0 ? 1 : -1;
        ctx.fillStyle = 'rgba(255,255,255,.9)';
        ctx.beginPath();
        ctx.moveTo(FISH_X + sway + fish.len / 2 + 16, fishY + dir * 14);
        ctx.lineTo(FISH_X + sway + fish.len / 2 + 4, fishY - dir * 2);
        ctx.lineTo(FISH_X + sway + fish.len / 2 + 28, fishY - dir * 2);
        ctx.closePath(); ctx.fill();
      }
    }

    /* meter: labelled bar with % and danger stripes near empty */
    ctx.fillStyle = dk ? 'rgba(8,24,40,.75)' : 'rgba(10,50,80,.55)';
    rr(METER.x, METER.top, METER.w, METER.bot - METER.top, 14); ctx.fill();
    var mh = (METER.bot - METER.top - 10) * meter;
    var mGrad = ctx.createLinearGradient(0, METER.bot, 0, METER.top);
    mGrad.addColorStop(0, '#ff7a66'); mGrad.addColorStop(0.45, '#ffd166'); mGrad.addColorStop(1, '#54d68c');
    ctx.fillStyle = mGrad;
    if (mh > 4) { rr(METER.x + 5, METER.bot - 5 - mh, METER.w - 10, mh, 9); ctx.fill(); }
    /* start-level marker: stay above it for a Perfect */
    var startY = METER.bot - 5 - (METER.bot - METER.top - 10) * 0.30;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.moveTo(METER.x - 8, startY); ctx.lineTo(METER.x + METER.w + 8, startY); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; ctx.font = '800 15px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(Math.round(meter * 100) + '%', METER.x + METER.w / 2, METER.top - 14);
    ctx.save();
    ctx.translate(METER.x + METER.w + 26, (METER.top + METER.bot) / 2);
    ctx.rotate(Math.PI / 2);
    ctx.font = '700 13px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillText('CATCH METER · dashed = Perfect', 0, 0);
    ctx.restore();
    if (meter < 0.18 && state === 'fighting' && M().escape) {
      ctx.fillStyle = '#ff7a66'; ctx.font = '900 22px system-ui, sans-serif';
      ctx.fillText('!', METER.x + METER.w / 2, METER.bot + 28);
    }

    /* splashes */
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    splashes.forEach(function (s) { ctx.beginPath(); ctx.arc(s.x, s.y, 3.4, 0, 7); ctx.fill(); });
  }

  /* ---------- main loop ---------- */
  var last = 0, acc = 0, elapsed = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    if (!last) last = ts;
    var dt = Math.min(0.1, (ts - last) / 1000); last = ts;
    elapsed += dt;
    acc += dt;
    var stepDt = 1 / 120;
    while (acc >= stepDt) { step(stepDt); acc -= stepDt; }
    if (bannerTimer > 0) { bannerTimer -= dt; if (bannerTimer <= 0 && state !== 'panel') banner(''); }
    /* ambient bubbles */
    if (!reduced && Math.random() < dt * 6 && bubbles.length < 40) {
      bubbles.push({ x: 40 + Math.random() * 880, y: 590, r: 2 + Math.random() * 4, v: 26 + Math.random() * 40 });
    }
    bubbles = bubbles.filter(function (b) { b.y -= b.v * dt; return b.y > 176; });
    splashes = splashes.filter(function (s) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 900 * dt; s.life -= dt; return s.life > 0;
    });
    if (state === 'fighting' || state === 'ready') fishPhase += dt * 2;
    draw(elapsed);
  }
  requestAnimationFrame(frame);

  /* ---------- input ---------- */
  function setHold(v) {
    if (state !== 'fighting' && state !== 'ready') { hold = false; return; }
    hold = v;
  }
  canvas.addEventListener('pointerdown', function (e) { e.preventDefault(); audio(); setHold(true); });
  window.addEventListener('pointerup', function () { setHold(false); });
  window.addEventListener('pointercancel', function () { setHold(false); });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      if (state === 'fighting' || state === 'ready') { e.preventDefault(); if (!e.repeat) { audio(); setHold(true); } }
    } else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (e.code === 'Escape' && fsElement()) return; // Esc leaves fullscreen, no pause
      if (state === 'paused') resumeGame(); else pauseGame();
    } else if (e.code === 'KeyM') {
      toggleSound();
    } else if (e.code === 'Enter' && state === 'panel') {
      $('ov-primary').click();
    }
  });
  document.addEventListener('keyup', function (e) {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') setHold(false);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) pauseGame();
  });

  function toggleSound() {
    muted = !muted;
    store.set('muted', muted);
    var b = $('btn-sound');
    b.classList.toggle('muted', muted);
    b.setAttribute('aria-pressed', muted ? 'false' : 'true');
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
    if (!muted) sfx('click');
  }
  $('btn-sound').addEventListener('click', toggleSound);
  $('btn-pause').addEventListener('click', function () { state === 'paused' ? resumeGame() : pauseGame(); });
  if (muted) { $('btn-sound').classList.add('muted'); $('btn-sound').setAttribute('aria-pressed', 'false'); $('btn-sound').setAttribute('aria-label', 'Sound off'); }

  document.querySelectorAll('[data-mode]').forEach(function (b) {
    b.addEventListener('click', function () {
      mode = b.getAttribute('data-mode');
      store.set('mode', mode);
      renderRecord(); sfx('click');
    });
  });
  $('btn-play').addEventListener('click', function () { audio(); startSession(); });
  $('ov-primary').addEventListener('click', function () {
    if (state === 'paused') { resumeGame(); return; }
    hidePanel(); banner(''); newCast(); sfx('splash');
  });
  $('ov-secondary').addEventListener('click', function () { toMenu(); });

  /* fullscreen: red button in-game, also in the menu. iPhone Safari has no
     element fullscreen: button hidden. Refused request hides it too. */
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
    audio();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
    btnFs.blur();
  });

  renderRecord();
  updateHud();
  resize();

  /* ---------- hooks for screenshots and headless tests ---------- */
  function arrange(kind) {
    demo = true;
    $('start').classList.add('hidden');
    $('hud-mode').classList.remove('hidden');
    $('scoreboard').classList.remove('hidden');
    $('btn-pause').classList.remove('hidden');
    resize();
    hidePanel(); banner('');
    score = 240; caughtSession = 3; streak = 2; casts = 4;
    if (kind === 'sturgeon') {
      fish = SPECIES[7]; fishY = depthY(0.62); zoneY = fishY - 8; meter = 0.58;
    } else if (kind === 'catch') {
      fish = SPECIES[4]; fishY = depthY(0.4); zoneY = fishY; meter = 1;
      lastCatch = { fish: fish, weight: 1.4, pts: 165, perfect: true, isNew: true, time: 6.2 };
      state = 'panel';
      banner('★ PERFECT! ★');
      showPanel('★ Perfect catch ★', 'Coral Koi  ★★★☆☆',
        '1.4 kg · landed in 6.2s · +165 points · NEW species in your log! · Perfect streak ★2. Score 240.',
        'Fish again', 'Main menu');
      updateHud();
      return;
    } else {
      fish = SPECIES[4]; fishY = depthY(0.42); zoneY = fishY + 6; meter = 0.72;
    }
    fishVel = 0; zoneVel = 0; minMeter = 0.35; fightTime = 5.4;
    state = 'fighting';
    updateHud();
  }

  window.Fishing = {
    arrange: arrange,
    start: function (m) { if (m && MODES[m]) { mode = m; store.set('mode', mode); } startSession(); },
    setHold: setHold,
    forceMeter: function (v) { meter = v; },
    newCast: function (id) {
      var sp = SPECIES.filter(function (s) { return s.id === id; })[0] || (id === 'chest' ? CHEST : null);
      newCast(sp || undefined);
    },
    snapshot: function () {
      return {
        state: state, mode: mode, score: score, caught: caughtSession, casts: casts,
        streak: streak, meter: meter, minMeter: minMeter, fightTime: fightTime,
        fishId: fish ? fish.id : null, fishY: fishY, zoneY: zoneY, hold: hold,
        inside: fish ? Math.abs(fishY - zoneY) <= M().hoop / 2 : false,
        totalCaught: totalCaught, fastest: fastest,
        speciesKnown: SPECIES.filter(function (s) { return collection[s.id] && collection[s.id].count > 0; }).length
      };
    }
  };
})();
