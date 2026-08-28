/* super harvard bros - game.js
   the whole game runs from this file, vanilla js + canvas.
   no libraries, i wanted to learn how this stuff actually works */
(function () {
  'use strict';

  /* numbers i tuned by hand - if the game feels off, mess with these */
  const TILE = 32;
  const VIEW_W = 960, VIEW_H = 540;
  const GROUND_ROW = 9;               // ground top row (9 * 32 = 288px)
  const KILL_Y = GROUND_ROW * TILE + 110;
  const GRAV = 0.5;
  const MOVE_ACC = 0.42, FRICTION = 0.80, MAX_SPD = 4.6, RUN_MULT = 1.35;
  const JUMP_V = -11.4;
  const COYOTE_FRAMES = 8, JUMP_BUF = 9;
  const BOSS_HP = 5;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  /* images */
  const IMG = {};
  const ASSETS = {
    playerIdle: '/static/img/player_idle.png',
    playerJump: '/static/img/player_jump.png',
    pset: '/static/img/enemy_pset.png',
    midterm: '/static/img/enemy_midterm.png',
    ghost: '/static/img/enemy_ghost.png',
    final: '/static/img/enemy_final.png',
    coin: '/static/img/coin_h.png',
    coffee: '/static/img/coffee.png',
    brick: '/static/img/brick.png',
    qblock: '/static/img/qblock.png',
    skyline: '/static/img/campus.jpg',
  };
  function loadAssets(done) {
    let pending = Object.keys(ASSETS).length, failed = false;
    Object.keys(ASSETS).forEach(function (k) {
      const im = new Image();
      im.onload = function () { if (--pending === 0 && !failed) done(); };
      im.onerror = function () { failed = true; if (--pending === 0) done(); };
      im.src = ASSETS[k];
      IMG[k] = im;
    });
    if (pending === 0 && !failed) done();
  }

  /* sound stuff - all generated with webaudio, zero audio files */
  const AudioSys = {
    ctx: null, musicGain: null, sfxGain: null, muted: false, musicOn: false,
    init() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = 0.16;
      this.musicGain.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain(); this.sfxGain.gain.value = 0.55;
      this.sfxGain.connect(this.ctx.destination);
    },
    resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); },
    setMuted(m) {
      this.muted = m;
      if (this.ctx) this.ctx.suspend().catch(() => {});
      if (!m) this.resume();
    },
    tone(type, f0, f1, dur, vol, when, dest) {
      if (!this.ctx) return;
      const t = when || this.ctx.currentTime;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(dest || this.sfxGain);
      o.start(t); o.stop(t + dur + 0.02);
    },
    noise(dur, vol, when) {
      if (!this.ctx) return;
      const t = when || this.ctx.currentTime;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource(); src.buffer = buf;
      const g = this.ctx.createGain(); g.gain.value = vol;
      src.connect(g); g.connect(this.sfxGain); src.start(t);
    },
  };

  const SFX = {
    jump() { AudioSys.tone('square', 320, 760, 0.16, 0.5); },
    coin() { AudioSys.tone('square', 988, 988, 0.08, 0.5); AudioSys.tone('square', 1319, 1319, 0.22, 0.5, AudioSys.ctx && AudioSys.ctx.currentTime + 0.08); },
    stomp() { AudioSys.tone('square', 300, 60, 0.14, 0.6); AudioSys.noise(0.07, 0.35); },
    brick() { AudioSys.noise(0.09, 0.5); AudioSys.tone('square', 180, 60, 0.1, 0.5); },
    bump() { AudioSys.tone('square', 140, 90, 0.08, 0.45); },
    powerup() { [523, 659, 784, 1046].forEach(function (f, i) { AudioSys.tone('square', f, f, 0.09, 0.5, AudioSys.ctx && AudioSys.ctx.currentTime + i * 0.07); }); },
    hurt() { AudioSys.tone('sawtooth', 420, 90, 0.3, 0.6); },
    die() { [660, 494, 330, 220, 110].forEach(function (f, i) { AudioSys.tone('square', f, f, 0.16, 0.55, AudioSys.ctx && AudioSys.ctx.currentTime + i * 0.14); }); },
    flag() { [523, 659, 784, 1046, 1319, 1568].forEach(function (f, i) { AudioSys.tone('square', f, f, 0.12, 0.5, AudioSys.ctx && AudioSys.ctx.currentTime + i * 0.09); }); },
    bossHit() { AudioSys.tone('square', 220, 60, 0.2, 0.7); AudioSys.noise(0.1, 0.4); },
    explode() { AudioSys.noise(0.4, 0.7); AudioSys.tone('sawtooth', 300, 40, 0.5, 0.6); },
    win() { [523, 523, 523, 659, 784, 784, 1046, 784, 1046, 1319].forEach(function (f, i) { AudioSys.tone('square', f, f, 0.14, 0.55, AudioSys.ctx && AudioSys.ctx.currentTime + i * 0.12); }); },
    select() { AudioSys.tone('square', 660, 990, 0.09, 0.4); },
  };

  /* music - wrote these note tables myself, one loop per level */
  const N = { C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, B3: 246.94,
              C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88,
              C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0, B5: 987.77,
              C6: 1046.5, D6: 1174.7, E6: 1318.5, R: 0 };
  const MELODY = [
    /* course 1 — cheerful campus walk */
    [['E5',1],['G5',1],['A5',2],['G5',1],['E5',1],['C5',2],['D5',1],['E5',1],['G5',1],['E5',1],['D5',1],['C5',2],['R',2]],
    [['E5',1],['F5',1],['G5',2],['A5',1],['G5',1],['E5',2],['G5',1],['A5',1],['C6',2],['G5',1],['A5',1],['G5',1],['E5',1],['R',1]],
    [['C5',1],['C5',1],['C5',1],['C5',1],['D5',2],['E5',2],['C5',2],['R',2],['E5',1],['E5',1],['D5',1],['D5',1],['C5',3],['R',1]],
    /* course 2 — upbeat library hop */
    [['C5',1],['D5',1],['E5',1],['G5',1],['E5',1],['G5',1],['C6',2],['R',2],['A5',1],['G5',1],['E5',1],['G5',1],['A5',2],['R',2]],
    [['A5',1],['B5',1],['C6',2],['B5',1],['A5',1],['G5',2],['E5',1],['G5',1],['E5',1],['C5',1],['D5',2],['R',2]],
    [['G4',1],['C5',1],['E5',1],['G5',1],['E5',1],['G5',1],['C6',2],['R',2],['D5',1],['E5',1],['F5',1],['D5',1],['C5',3],['R',1]],
    /* course 3 — thesis hell (darker) */
    [['A4',1],['C5',1],['E5',2],['D5',1],['C5',1],['A4',2],['G4',1],['A4',1],['C5',1],['A4',1],['G4',1],['A4',2],['R',2]],
    [['E5',1],['F5',1],['E5',1],['C5',1],['A4',2],['G4',2],['A4',1],['C5',1],['E5',2],['D5',1],['C5',1],['A4',2],['R',1]],
    [['A4',1],['A4',1],['C5',1],['C5',1],['E5',1],['E5',1],['G5',2],['R',2],['F5',1],['E5',1],['D5',1],['C5',3],['R',1]],
  ];
  const BASS = [
    [['C3',2],['G3',2],['C3',2],['G3',2],['F3',2],['C3',2],['G3',2],['G3',2]],
    [['C3',2],['C3',2],['F3',2],['G3',2],['A3',2],['G3',2],['C3',2],['G3',2]],
    [['A3',2],['A3',2],['F3',2],['G3',2],['A3',2],['G3',2],['F3',2],['E3',2]],
  ];
  const Music = {
    timer: null, nextTime: 0, step: 0, stepDur: 0.18, lvl: 0,
    start(lvl) {
      this.stop();
      if (!AudioSys.ctx || AudioSys.muted) return;
      this.lvl = lvl; this.step = 0;
      this.nextTime = AudioSys.ctx.currentTime + 0.1;
      this.timer = setInterval(this.tick.bind(this), 45);
      AudioSys.musicOn = true;
    },
    stop() {
      if (this.timer) clearInterval(this.timer);
      this.timer = null; AudioSys.musicOn = false;
    },
    tick() {
      if (!AudioSys.ctx || AudioSys.ctx.state !== 'running') return;
      const S = MELODY.length / 3;
      const mIdx = ((this.lvl - 1) * S) + (Math.floor(this.step / 32) % S);
      const bIdx = ((this.lvl - 1) * S) + (Math.floor(this.step / 32) % S);
      const melody = MELODY[mIdx % MELODY.length];
      const bass = BASS[bIdx % BASS.length];
      while (this.nextTime < AudioSys.ctx.currentTime + 0.16) {
        const ni = Math.floor(this.step / 2) % melody.length;
        const bi = Math.floor(this.step / 4) % bass.length;
        const [mn, md] = melody[ni];
        if (mn !== 'R') {
          const f = N[mn];
          AudioSys.tone('square', f, f, 0.12, 0.16, this.nextTime, AudioSys.musicGain);
        }
        if (this.step % 4 === 0) {
          const [bn, bd] = bass[bi];
          if (bn !== 'R') {
            const f = N[bn];
            AudioSys.tone('triangle', f, f, 0.30, 0.5, this.nextTime, AudioSys.musicGain);
          }
        }
        this.nextTime += this.stepDur; this.step++;
      }
    },
  };

  /* level data. the grid is 200 cols x 12 rows, row 0 is sky and row 9 is the ground.
     laying these out by hand took forever */
  const LEVELS = [
    {
      name: 'CS-1 · INTRO TO PLATFORMING', sub: 'Welcome Week', time: 320,
      ground: [[0, 60], [61, 30], [92, 50], [143, 57]],
      bricks: [[12,8],[13,8],[14,8],[20,8],[22,5],[23,5],[24,5],[33,8],[34,8],[35,8],[48,8],[60,8],[61,8],[74,8],[80,4],[81,4],[82,4],[98,8],[99,8],[112,8],[125,4],[126,4],[127,4],[140,8],[155,8],[156,8],[170,8],[171,8],[172,8]],
      qblocks: [[8,5,'coin'],[9,5,'coin'],[10,5,'coin'],[26,4,'coffee'],[40,5,'coin'],[55,5,'coffee'],[70,5,'coin'],[86,4,'coffee'],[104,5,'coin'],[105,5,'coin'],[120,6,'coffee'],[135,5,'coin'],[150,5,'coffee'],[165,5,'coin']],
      pipes: [[18,2],[30,3],[44,2],[58,3],[76,2],[95,2],[110,3],[130,2],[146,2],[160,3],[175,2],[188,2]],
      coins: [[11,7],[12,7],[13,7],[27,8],[28,8],[29,8],[41,7],[42,7],[43,7],[56,7],[57,7],[71,8],[72,8],[73,8],[87,8],[88,8],[89,8],[106,8],[107,8],[108,8],[121,8],[122,8],[123,8],[136,8],[137,8],[138,8],[151,8],[152,8],[153,8],[166,8],[167,8],[168,8],[181,8],[182,8],[183,8]],
      pset: [15, 36, 51, 66, 83, 101, 117, 133, 148, 163, 178, 191],
      midterm: [46, 96, 158],
      ghost: [25, 108, 185],
      bossCol: 194, flagCol: 198,
    },
    {
      name: 'CS-2 · STACKS & STOMPS', sub: 'Midterm Season', time: 320,
      ground: [[0, 44], [45, 38], [84, 42], [127, 48]],
      bricks: [[20,6],[21,6],[22,6],[30,7],[31,7],[32,7],[33,7],[55,6],[56,6],[57,6],[58,6],[70,7],[71,7],[72,7],[100,6],[101,6],[102,6],[103,6],[115,7],[116,7],[117,7],[118,7],[140,6],[141,6],[142,6],[10,8],[11,8],[24,8],[36,8],[46,8],[58,8],[74,8],[80,4],[90,8],[104,8],[118,8],[128,8],[138,8],[152,8],[160,8]],
      qblocks: [[14,5,'coin'],[18,4,'coffee'],[32,4,'coin'],[50,5,'coffee'],[64,5,'coin'],[82,4,'coin'],[94,5,'coffee'],[110,5,'coin'],[130,5,'coffee'],[144,5,'coin'],[158,4,'coffee']],
      pipes: [[12,2],[26,3],[38,2],[60,3],[76,2],[105,3],[120,2],[150,2],[162,3]],
      coins: [[15,8],[16,8],[17,8],[19,7],[34,8],[35,8],[36,8],[51,8],[52,8],[53,8],[65,8],[66,8],[67,8],[83,8],[84,8],[85,8],[95,8],[96,8],[97,8],[111,8],[112,8],[113,8],[131,8],[132,8],[133,8],[145,8],[146,8],[147,8],[159,7],[160,7],[161,7]],
      pset: [17, 33, 49, 66, 88, 106, 121, 136, 154, 166],
      midterm: [28, 62, 98, 146],
      ghost: [42, 81, 131],
      bossCol: 170, flagCol: 174,
    },
    {
      name: 'CS-3 · THESIS HELL', sub: 'Senior Spring', time: 340,
      ground: [[0, 80], [81, 44], [126, 34], [161, 39]],
      bricks: [[15,5],[16,5],[17,5],[18,5],[19,5],[27,5],[28,5],[29,5],[30,5],[31,5],[32,5],[40,5],[41,5],[42,5],[43,5],[44,5],[53,5],[54,5],[55,5],[56,5],[57,5],[58,5],[66,5],[67,5],[68,5],[69,5],[70,5],[79,5],[80,5],[81,5],[82,5],[83,5],[84,5],[92,5],[93,5],[94,5],[95,5],[96,5],[106,5],[107,5],[108,5],[109,5],[110,5],[111,5],[120,5],[121,5],[122,5],[123,5],[124,5],[134,5],[135,5],[136,5],[137,5],[138,5],[148,5],[149,5],[150,5],[151,5],[152,5],[162,5],[163,5],[164,5],[165,5],[166,5],[5,8],[6,8],[7,8],[8,8],[9,8],[10,8],[11,8],[12,8],[20,8],[21,8],[22,8],[23,8],[24,8],[25,8],[33,8],[34,8],[35,8],[36,8],[37,8],[45,8],[46,8],[47,8],[48,8],[49,8],[60,8],[61,8],[62,8],[63,8],[64,8],[65,8],[70,8],[71,8],[72,8],[73,8],[74,8],[84,8],[85,8],[86,8],[87,8],[88,8],[89,8],[97,8],[98,8],[99,8],[100,8],[101,8],[110,8],[111,8],[112,8],[113,8],[114,8],[124,8],[125,8],[126,8],[127,8],[138,8],[139,8],[140,8],[141,8],[142,8],[152,8],[153,8],[154,8],[155,8]],
      qblocks: [[12,4,'coffee'],[30,6,'coin'],[48,4,'coin'],[62,4,'coffee'],[74,6,'coin'],[96,4,'coffee'],[103,4,'coin'],[118,4,'coffee'],[126,6,'coin'],[145,4,'coffee'],[156,4,'coin'],[175,4,'coffee']],
      pipes: [[13,2],[26,3],[42,2],[66,3],[90,2],[115,3],[143,2],[170,3]],
      coins: [[14,7],[15,7],[31,8],[32,8],[49,7],[50,7],[63,7],[64,7],[75,8],[76,8],[97,7],[98,7],[104,8],[105,8],[119,7],[120,7],[129,8],[130,8],[146,7],[147,7],[157,8],[158,8],[176,7],[177,7]],
      pset: [8, 22, 36, 55, 68, 85, 100, 112, 128, 141, 150, 166, 180, 190],
      midterm: [18, 47, 78, 108, 132, 158],
      ghost: [30, 61, 93, 121, 149, 177],
      bossCol: 195, flagCol: 198,
    },
  ];

  /* small helpers */
  function rr(x, y, w, h) { return { x: x, y: y, w: w, h: h }; }
  function overlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  /* everything the game needs to remember lives here */
  const G = {
    running: false, paused: false, levelIdx: 0, level: null,
    cam: 0, shake: 0, flash: 0, time: 0, score: 0, coins: 0, lives: 3,
    enemies: [], items: [], solids: [], qblocks: [], bricks: [],
    particles: [], bubbles: [], popups: [], worldCoins: [],
    player: null, flag: null, boss: null, state: 'play', stateT: 0,
    stomped: 0, won: false, winStats: null, started: false,
    onWin: null, onDeath: null, onMuteChange: null, onQuit: null,
  };

  /* turns the level data above into actual objects */
  function buildLevel(idx) {
    const L = LEVELS[idx];
    const solids = [], qblocks = [], bricks = [], worldCoins = [];
    const enemies = [], items = [];
    let width = 0;

    L.ground.forEach(function (seg) {
      const [col, len] = seg;
      width = Math.max(width, col + len);
      for (let i = 0; i < len; i++) {
        solids.push({ x: (col + i) * TILE, y: GROUND_ROW * TILE, w: TILE, h: TILE, type: 'ground' });
      }
    });
    L.bricks.forEach(function (b) {
      bricks.push({ x: b[0] * TILE, y: b[1] * TILE, w: TILE, h: TILE, dead: false, bumpT: 0 });
      solids.push({ x: b[0] * TILE, y: b[1] * TILE, w: TILE, h: TILE, type: 'brick', ref: bricks[bricks.length - 1] });
    });
    L.qblocks.forEach(function (q) {
      const qb = { x: q[0] * TILE, y: q[1] * TILE, w: TILE, h: TILE, content: q[2], used: false, bumpT: 0 };
      qblocks.push(qb);
      solids.push({ x: qb.x, y: qb.y, w: TILE, h: TILE, type: 'q', ref: qb });
    });
    L.pipes.forEach(function (p) {
      const [col, h] = p;
      for (let i = 0; i < h; i++) {
        solids.push({ x: col * TILE, y: (GROUND_ROW - 1 - i) * TILE, w: TILE, h: TILE, type: 'pipe', lip: i === 0 });
      }
    });
    L.coins.forEach(function (c) {
      worldCoins.push({ x: c[0] * TILE + 6, y: c[1] * TILE + 6, w: 20, h: 20, taken: false, t: Math.random() * 6 });
    });
    const spawnY = GROUND_ROW * TILE - 40;
    L.pset.forEach(function (col) { enemies.push(mkEnemy('pset', col * TILE, spawnY)); });
    L.midterm.forEach(function (col) { enemies.push(mkEnemy('midterm', col * TILE, spawnY)); });
    L.ghost.forEach(function (col) { enemies.push(mkEnemy('ghost', col * TILE, spawnY - 70)); });
    enemies.push(mkEnemy('boss', L.bossCol * TILE, GROUND_ROW * TILE - 100));

    const flag = { x: L.flagCol * TILE + 8, y: GROUND_ROW * TILE - 9 * TILE, poleH: 9 * TILE };

    return {
      width: width * TILE, solids: solids, qblocks: qblocks, bricks: bricks,
      worldCoins: worldCoins, enemies: enemies, items: items, flag: flag,
      name: L.name, sub: L.sub, time: L.time,
    };
  }

  function mkEnemy(type, x, y) {
    const e = {
      type: type, x: x, y: y, w: 34, h: 38, vx: -1.1, vy: 0,
      dead: false, deadT: 0, baseY: y, phase: Math.random() * 7,
      onGround: false, invuln: 0, hp: BOSS_HP, x0: x, dir: -1,
    };
    if (type === 'midterm') { e.w = 36; e.h = 40; e.vx = -0.8; }
    if (type === 'ghost') { e.w = 40; e.h = 40; e.vx = -0.65; }
    if (type === 'boss') { e.w = 100; e.h = 96; e.vx = -0.7; }
    return e;
  }

  /* the player */
  const player = {
    x: 80, y: GROUND_ROW * TILE - 44, w: 30, h: 42,
    vx: 0, vy: 0, onGround: false, facing: 1,
    coyote: 0, jumpBuf: 0, jumpsLeft: 2, coffee: false,
    invuln: 0, dead: false, deadT: 0, walkT: 0,
  };
  function resetPlayer() {
    player.x = 80; player.y = GROUND_ROW * TILE - 44;
    player.vx = 0; player.vy = 0; player.onGround = false;
    player.coffee = false; player.invuln = 0; player.dead = false;
    player.facing = 1; player.jumpsLeft = 2;
  }

  /* keyboard input */
  const input = { left: false, right: false, jumpHeld: false, run: false, jumpPressed: false };
  const keys = {};
  window.addEventListener('keydown', function (e) {
    const k = e.key.toLowerCase();
    if (!G.started && !G.running) return;
    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k === ' ' ? ' ' : k)) e.preventDefault();
    if (!keys[k] && [' ', 'w', 'arrowup', 'z', 'k'].indexOf(k) !== -1) input.jumpPressed = true;
    keys[k] = true;
    if (k === 'm') { G.setMuted(!AudioSys.muted); }
    if ((k === 'p' || k === 'escape') && G.running) G.togglePause();
  });
  window.addEventListener('keyup', function (e) {
    keys[e.key.toLowerCase()] = false;
  });
  function pollInput() {
    input.left = !!keys['arrowleft'] || !!keys['a'];
    input.right = !!keys['arrowright'] || !!keys['d'];
    input.jumpHeld = !!keys[' '] || !!keys['w'] || !!keys['arrowup'] || !!keys['z'] || !!keys['k'];
    input.run = !!keys['shift'] || !!keys['x'] || !!keys['j'];
  }

  /* collision stuff - this part was the most annoying to get right */
  function solidAt(x, y, w, h, skip) {
    for (let i = 0; i < G.level.solids.length; i++) {
      const s = G.level.solids[i];
      if (s === skip) continue;
      if (x < s.x + s.w && x + w > s.x && y < s.y + s.h && y + h > s.y) return s;
    }
    return null;
  }

  function moveEntity(ent, isPlayer) {
    /* X axis */
    ent.x += ent.vx;
    if (ent.vx > 0) {
      const s = solidAt(ent.x + ent.w, ent.y, 1, ent.h);
      if (s) { ent.x = s.x - ent.w - 0.01; ent.vx = 0; ent.hitWall = 1; }
    } else if (ent.vx < 0) {
      const s = solidAt(ent.x, ent.y, 1, ent.h);
      if (s) { ent.x = s.x + s.w + 0.01; ent.vx = 0; ent.hitWall = -1; }
    }
    /* Y axis */
    ent.y += ent.vy;
    ent.onGround = false;
    if (ent.vy > 0) {
      const s = solidAt(ent.x, ent.y + ent.h, ent.w, 1);
      if (s) {
        ent.y = s.y - ent.h - 0.01; ent.vy = 0; ent.onGround = true;
        if (isPlayer) { player.jumpsLeft = 2; player.coyote = COYOTE_FRAMES; }
      }
    } else if (ent.vy < 0) {
      const s = solidAt(ent.x, ent.y, ent.w, 1);
      if (s) {
        ent.y = s.y + s.h + 0.01; ent.vy = 0; ent.hitHead = s;
        if (isPlayer) hitBlockFromBelow(s);
      }
    }
  }

  function hitBlockFromBelow(s) {
    if (s.type === 'q') {
      const qb = s.ref;
      if (qb.used) { SFX.bump(); return; }
      qb.used = true; qb.bumpT = 14;
      if (qb.content === 'coin') {
        G.coins++; addScore(100); SFX.coin();
        G.level.items.push({ kind: 'popCoin', x: qb.x + 6, y: qb.y - 20, t: 0 });
      } else {
        SFX.powerup();
        G.level.items.push({ kind: 'coffee', x: qb.x + 2, y: qb.y - 2, w: 28, h: 26, vx: 1.4, vy: -4, t: 0, popping: true });
        addBubble('ESPRESSO SHOT! ☕', qb.x - 60, qb.y - 46);
      }
    } else if (s.type === 'brick') {
      const b = s.ref;
      if (b.dead) { SFX.bump(); return; }
      b.dead = true; b.bumpT = 10;
      /* remove the solid so the broken brick no longer collides */
      const idx = G.level.solids.indexOf(s);
      if (idx !== -1) G.level.solids.splice(idx, 1);
      G.shake = 5; SFX.brick(); addScore(50);
      for (let i = 0; i < 6; i++) {
        G.particles.push({ x: b.x + 16, y: b.y + 16, vx: rnd(-3, 3), vy: rnd(-7, -2), life: 34, col: '#A51C30', size: rnd(3, 6) });
      }
    } else {
      SFX.bump();
    }
  }

  function addScore(n) { G.score += n; }
  function addPopup(x, y, txt) { G.popups.push({ x: x, y: y, txt: txt, t: 46 }); }
  function addBubble(txt, x, y) { G.bubbles.push({ x: x, y: y, txt: txt, t: 100 }); }

  /* update functions, called every frame */
  function updatePlayer() {
    if (player.dead) {
      player.deadT++;
      player.vy += GRAV; player.y += player.vy;
      if (player.deadT > 130) afterDeath();
      return;
    }
    if (G.state !== 'play') {
      /* win sequence: walk right */
      player.vx = 2.4; player.vy += GRAV;
      moveEntity(player, true);
      player.walkT = (player.walkT + 1) % 18;
      return;
    }

    const maxSpd = MAX_SPD * (input.run ? RUN_MULT : 1);
    if (input.left) { player.vx -= MOVE_ACC * (input.run ? 1.3 : 1); player.facing = -1; }
    else if (input.right) { player.vx += MOVE_ACC * (input.run ? 1.3 : 1); player.facing = 1; }
    else player.vx *= FRICTION;
    player.vx = clamp(player.vx, -maxSpd, maxSpd);

    // coyote time + input buffering here, makes jumps feel way better
    if (player.onGround) player.coyote = COYOTE_FRAMES;
    else player.coyote--;
    if (input.jumpPressed) { player.jumpBuf = JUMP_BUF; input.jumpPressed = false; }
    else player.jumpBuf--;

    if (player.jumpBuf > 0) {
      if (player.coyote > 0) {
        player.vy = JUMP_V; player.jumpBuf = 0; player.coyote = 0;
        player.jumpsLeft = 1; player.onGround = false; SFX.jump();
      } else if (player.jumpsLeft > 0 && player.coffee) {
        player.vy = JUMP_V * 0.95; player.jumpBuf = 0; player.jumpsLeft--;
        SFX.jump();
        for (let i = 0; i < 4; i++) G.particles.push({ x: player.x + 15, y: player.y + 40, vx: rnd(-2, 2), vy: rnd(1, 4), life: 18, col: '#E8C76A', size: 3 });
      }
    }
    if (!input.jumpHeld && player.vy < -4) player.vy = -4;  /* short hop */

    player.vy += GRAV;
    player.vy = Math.min(player.vy, 13);
    moveEntity(player, true);

    if (Math.abs(player.vx) > 0.6 && player.onGround) player.walkT = (player.walkT + 1) % 18;
    if (player.invuln > 0) player.invuln--;
    if (player.y > KILL_Y) hurtPlayer(true);
  }

  function updateEnemies() {
    // enemies just walk back and forth, nothing too smart
    // TODO someday: add a flying enemy that throws paper planes
    const solidHit = function (e) {
      if (e.hitWall !== 0) { e.vx = -e.vx; e.dir = -e.dir; e.hitWall = 0; }
    };
    G.level.enemies.forEach(function (e) {
      if (e.dead) {
        e.deadT++;
        if (e.deadT > 26) { e.gone = true; }
        return;
      }
      if (e.type === 'boss') {
        e.x += e.vx;
        if (e.x < e.x0 - 70 || e.x > e.x0 + 70) { e.vx = -e.vx; e.dir = -e.dir; }
        if (e.invuln > 0) e.invuln--;
        if (G.state === 'play' && !player.dead && overlap(player, e)) {
          if (player.vy > 0 && player.y + player.h - e.y < 26) {
            bossHit(e);
          } else if (player.invuln <= 0) hurtPlayer(false);
        }
        return;
      }
      if (e.type === 'ghost') {
        e.phase += 0.05;
        e.x += e.vx;
        if (e.x < 40) e.vx = Math.abs(e.vx);
        if (e.x > G.level.width - 80) e.vx = -Math.abs(e.vx);
        e.y = e.baseY + Math.sin(e.phase) * 22;
        if (G.state === 'play' && !player.dead && overlap(player, e)) {
          if (player.vy > 0 && player.y + player.h - e.y < 24) stompEnemy(e);
          else if (player.invuln <= 0) hurtPlayer(false);
        }
        return;
      }
      /* walking enemies */
      e.vy += GRAV; e.vy = Math.min(e.vy, 12);
      e.hitWall = 0;
      moveEntity(e, false);
      solidHit(e);

      if (G.state === 'play' && !player.dead && overlap(player, e)) {
        if (player.vy > 0 && player.y + player.h - e.y < 20) stompEnemy(e);
        else if (player.invuln <= 0) hurtPlayer(false);
      }
    });
  }

  function stompEnemy(e) {
    e.dead = true; e.deadT = 0;
    G.stomped++;
    const pts = e.type === 'midterm' ? 300 : 250;
    addScore(pts); SFX.stomp();
    addPopup(e.x + e.w / 2 - 24, e.y - 8, '+' + pts);
    player.vy = input.jumpHeld ? -10 : -7.5;
    for (let i = 0; i < 8; i++) G.particles.push({ x: e.x + e.w / 2, y: e.y + e.h / 2, vx: rnd(-3, 3), vy: rnd(-5, 1), life: 24, col: '#E8C76A', size: rnd(2, 5) });
  }

  function bossHit(e) {
    if (e.invuln > 0) return;
    e.invuln = 45; e.hp--;
    G.shake = 7; SFX.bossHit();
    player.vy = -9;
    for (let i = 0; i < 12; i++) G.particles.push({ x: e.x + e.w / 2, y: e.y + 20, vx: rnd(-4, 4), vy: rnd(-6, 2), life: 26, col: i % 2 ? '#E8C76A' : '#A51C30', size: rnd(2, 5) });
    if (e.hp <= 0) {
      e.dead = true; e.deadT = 0;
      addScore(5000); SFX.explode();
      G.shake = 14;
      addBubble('I ACCEPT DEFEAT... CONGRATS! 🎓', e.x - 140, e.y - 60);
      addPopup(e.x + 40, e.y - 20, '+5000');
      for (let i = 0; i < 40; i++) G.particles.push({ x: e.x + e.w / 2, y: e.y + e.h / 2, vx: rnd(-7, 7), vy: rnd(-9, 3), life: rnd(20, 50), col: ['#A51C30', '#E8C76A', '#F7F1E3'][i % 3], size: rnd(3, 7) });
    } else if (e.hp === 1) {
      addBubble('PLEASE... NO MORE! 😵', e.x - 80, e.y - 46);
    }
  }

  function hurtPlayer(fell) {
    if (player.dead) return;
    if (player.invuln > 0 && !fell) return;
    if (player.coffee) {
      player.coffee = false; player.invuln = 110; SFX.hurt(); G.shake = 6;
      addBubble('ESPRESSO WORE OFF! ☕💨', player.x - 60, player.y - 40);
      return;
    }
    G.lives--; SFX.die(); G.shake = 8;
    player.dead = true; player.deadT = 0;
    player.vy = -9; player.vx = 0;
  }

  function afterDeath() {
    if (G.lives > 0) {
      /* respawn from the start of the course */
      resetPlayer();
      G.cam = 0; G.time = Math.max(G.time, 110);
      player.invuln = 90;
    } else {
      G.state = 'over';
      stopMusic();
      if (G.onDeath) G.onDeath({ score: G.score, coins: G.coins, level: G.levelIdx + 1 });
    }
  }

  function updateItems() {
    G.level.items.forEach(function (it) {
      if (it.kind === 'popCoin') {
        it.t++; it.y -= 1.4;
        if (it.t > 26) it.done = true;
        return;
      }
      if (it.kind === 'coffee') {
        it.t++;
        if (it.popping) {
          it.y -= 1.1;
          if (it.t > 30) { it.popping = false; it.vy = 0; }
          return;
        }
        it.vy += GRAV * 0.8; it.vy = Math.min(it.vy, 9);
        const ph = { x: it.x, y: it.y, w: it.w, h: it.h, vx: it.vx, vy: it.vy, onGround: false };
        ph.hitWall = 0;
        moveEntity(ph, false);
        if (ph.hitWall !== 0) it.vx = -it.vx;
        it.x = ph.x; it.y = ph.y; it.vy = ph.vy;
        if (overlap(player, it)) {
          it.done = true; player.coffee = true; player.invuln = 60;
          addScore(1000); SFX.powerup();
          addPopup(it.x, it.y - 10, '+1000');
          addBubble('ESPRESSO: ARMOR + DOUBLE JUMP! ☕', player.x - 80, player.y - 44);
        }
        return;
      }
    });
    G.level.items = G.level.items.filter(function (it) { return !it.done; });
  }

  function updateCoins() {
    G.level.worldCoins.forEach(function (c) {
      if (c.taken) return;
      c.t += 0.12;
      if (overlap(player, c)) {
        c.taken = true; G.coins++; addScore(100); SFX.coin();
        addPopup(c.x - 4, c.y - 12, '+100');
        for (let i = 0; i < 5; i++) G.particles.push({ x: c.x + 10, y: c.y + 10, vx: rnd(-2, 2), vy: rnd(-4, 0), life: 20, col: '#E8C76A', size: 3 });
      }
    });
  }

  function updateFlag() {
    const f = G.level.flag;
    if (G.state === 'play' && player.x + player.w > f.x + 4) {
      G.state = 'win'; G.stateT = 0;
      player.x = f.x - 6;
      const groundY = GROUND_ROW * TILE - player.h;
      const jumpBonus = player.y < groundY - 260 ? 4000 : player.y < groundY - 170 ? 2000 : player.y < groundY - 90 ? 800 : 100;
      const timeBonus = Math.ceil(G.time) * 10;
      addScore(1000 + jumpBonus + timeBonus + G.lives * 200);
      SFX.flag();
      addBubble('GRADUATION DAY! 🎓', player.x - 130, player.y - 46);
    }
    if (G.state === 'win') {
      G.stateT++;
      const groundY = GROUND_ROW * TILE - player.h;
      if (player.y < groundY) {
        player.y = Math.min(player.y + 4.5, groundY);
        if (player.y >= groundY) SFX.win();
      }
      if (G.stateT > 130) {
        G.state = 'done';
        stopMusic();
        if (G.onWin) G.onWin({ score: G.score, coins: G.coins, level: G.levelIdx + 1, timeLeft: Math.ceil(G.time), stomped: G.stomped });
      }
      if (G.stateT % 3 === 0 && G.stateT < 120) {
        G.particles.push({ x: rnd(player.x - 40, player.x + 60), y: rnd(60, 300), vx: rnd(-1, 1), vy: rnd(1, 2.5), life: 70, col: ['#A51C30', '#E8C76A', '#F7F1E3', '#4E9F6B'][Math.floor(rnd(0, 4))], size: rnd(3, 6), confetti: true });
      }
    }
  }

  function updateFx() {
    G.particles.forEach(function (p) {
      p.x += p.vx; p.y += p.vy;
      if (p.confetti) p.vx += Math.sin(p.life * 0.2) * 0.25;
      else p.vy += 0.25;
      p.life--;
    });
    G.particles = G.particles.filter(function (p) { return p.life > 0; });
    G.popups.forEach(function (p) { p.y -= 0.9; p.t--; });
    G.popups = G.popups.filter(function (p) { return p.t > 0; });
    G.bubbles.forEach(function (b) { b.t--; });
    G.bubbles = G.bubbles.filter(function (b) { return b.t > 0; });
    if (G.flash > 0) G.flash--;
    if (G.shake > 0) G.shake *= 0.86;
    G.level.bricks.forEach(function (b) { if (b.bumpT > 0) b.bumpT--; });
    G.level.qblocks.forEach(function (q) { if (q.bumpT > 0) q.bumpT--; });
    G.level.enemies = G.level.enemies.filter(function (e) { return !e.gone; });
  }

  function updateTimer() {
    if (G.state !== 'play') return;
    G.time -= 1 / 60;
    if (G.time <= 0) {
      G.time = 0;
      if (!player.dead) hurtPlayer(true);
    }
  }

  /* drawing functions */
  function drawBackground() {
    /* sky */
    const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    sky.addColorStop(0, '#2a0a18');
    sky.addColorStop(0.5, '#4a1226');
    sky.addColorStop(0.82, '#6e1a2c');
    sky.addColorStop(1, '#8a2a33');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    /* stars (top) */
    ctx.fillStyle = 'rgba(255,235,200,0.5)';
    for (let i = 0; i < 26; i++) {
      const sx = (i * 173 + 40) % VIEW_W, sy = (i * 97 + 30) % 140;
      const tw = 0.4 + 0.5 * Math.abs(Math.sin(G.time * 0.7 + i));
      ctx.globalAlpha = tw; ctx.fillRect(sx, sy, 2, 2); ctx.globalAlpha = 1;
    }

    /* moon */
    ctx.fillStyle = '#F7E7C2';
    ctx.beginPath(); ctx.arc(800, 80, 34, 0, 7); ctx.fill();
    ctx.fillStyle = '#4a1226';
    ctx.beginPath(); ctx.arc(786, 72, 28, 0, 7); ctx.fill();

    /* hills parallax */
    ctx.fillStyle = '#3d0d1d';
    ctx.beginPath(); ctx.moveTo(0, 330);
    for (let x = 0; x <= VIEW_W; x += 24) {
      const wx = x + G.cam * 0.3;
      ctx.lineTo(x, 330 - Math.abs(Math.sin(wx * 0.008)) * 55 - Math.abs(Math.sin(wx * 0.021 + 2)) * 22);
    }
    ctx.lineTo(VIEW_W, 340); ctx.lineTo(0, 340); ctx.fill();

    /* campus skyline (parallax 0.12) */
    if (IMG.skyline && IMG.skyline.width) {
      const skyH = 300, skyW = 1100;
      const gy = GROUND_ROW * TILE;
      const off = -((G.cam * 0.12) % skyW);
      ctx.save();
      ctx.globalAlpha = 0.85;
      for (let x = off - skyW; x < VIEW_W + skyW; x += skyW) {
        ctx.drawImage(IMG.skyline, Math.floor(x), gy - skyH, skyW, skyH);
      }
      ctx.restore();
      /* darken for contrast */
      ctx.fillStyle = 'rgba(24,2,12,0.35)';
      ctx.fillRect(0, gy - skyH, VIEW_W, skyH);
    }
  }

  function drawGround() {
    const gy = GROUND_ROW * TILE;
    /* dirt below */
    ctx.fillStyle = '#33150c';
    ctx.fillRect(0, gy, VIEW_W, VIEW_H - gy);
    ctx.fillStyle = '#4a1e10';
    ctx.fillRect(0, gy, VIEW_W, 10);
    /* brick pattern on ground top */
    const bw = 32, bh = 32;
    const start = Math.floor(G.cam / bw);
    for (let i = start; i < start + Math.ceil(VIEW_W / bw) + 1; i++) {
      const x = i * bw - G.cam;
      ctx.fillStyle = '#7c2d24';
      ctx.fillRect(x, gy, bw, bh);
      ctx.fillStyle = '#5d1d18';
      ctx.fillRect(x, gy, bw, 4);
      ctx.strokeStyle = 'rgba(232,220,192,0.35)';
      ctx.strokeRect(x + 0.5, gy + 0.5, bw - 1, bh - 1);
      ctx.beginPath();
      ctx.moveTo(x + bw / 2, gy + 4); ctx.lineTo(x + bw / 2, gy + bh);
      ctx.moveTo(x, gy + bh / 2 + 2); ctx.lineTo(x + bw, gy + bh / 2 + 2);
      ctx.stroke();
    }
  }

  function drawTile(s) {
    if (s.type === 'brick') {
      if (s.ref && s.ref.dead) return;
      let oy = 0;
      if (s.ref && s.ref.bumpT > 0) oy = -Math.sin((s.ref.bumpT / 10) * Math.PI) * 8;
      if (IMG.brick && IMG.brick.width) ctx.drawImage(IMG.brick, Math.round(s.x - G.cam), Math.round(s.y - G.cam * 0 + oy), TILE, TILE);
      else { ctx.fillStyle = '#A51C30'; ctx.fillRect(s.x - G.cam, s.y + oy, TILE, TILE); ctx.strokeStyle = '#000'; ctx.strokeRect(s.x - G.cam, s.y + oy, TILE, TILE); }
      return;
    }
    if (s.type === 'q') {
      let oy = 0;
      if (s.ref && s.ref.bumpT > 0) oy = -Math.sin((s.ref.bumpT / 14) * Math.PI) * 10;
      const qb = s.ref;
      if (IMG.qblock && IMG.qblock.width) {
        const img = qb && qb.used ? null : IMG.qblock;
        if (img) ctx.drawImage(img, Math.round(s.x - G.cam), Math.round(s.y + oy), TILE, TILE);
        else { ctx.fillStyle = '#8a6a2f'; ctx.fillRect(s.x - G.cam, s.y + oy, TILE, TILE); ctx.strokeStyle = '#000'; ctx.strokeRect(s.x - G.cam, s.y + oy, TILE, TILE); }
      } else { ctx.fillStyle = '#E8C76A'; ctx.fillRect(s.x - G.cam, s.y + oy, TILE, TILE); ctx.strokeStyle = '#000'; ctx.strokeRect(s.x - G.cam, s.y + oy, TILE, TILE); }
      return;
    }
    if (s.type === 'pipe') {
      const x = s.x - G.cam;
      ctx.fillStyle = '#3f8f4e';
      ctx.fillRect(x + 2, s.y, TILE - 4, TILE);
      ctx.fillStyle = '#57b268';
      ctx.fillRect(x + 5, s.y + 2, 7, TILE - 4);
      ctx.strokeStyle = '#0c2f12';
      ctx.strokeRect(x + 2, s.y, TILE - 4, TILE);
      if (s.lip) {
        ctx.fillStyle = '#3f8f4e';
        ctx.fillRect(x - 2, s.y, TILE + 4, 14);
        ctx.fillStyle = '#57b268';
        ctx.fillRect(x - 2, s.y + 3, 8, 8);
        ctx.strokeStyle = '#0c2f12';
        ctx.strokeRect(x - 2, s.y, TILE + 4, 14);
      }
    }
  }

  function drawCoins() {
    G.level.worldCoins.forEach(function (c) {
      if (c.taken) return;
      const bob = Math.sin(c.t) * 3;
      const x = c.x - G.cam;
      if (x < -40 || x > VIEW_W + 40) return;
      if (IMG.coin && IMG.coin.width) {
        ctx.drawImage(IMG.coin, Math.round(x), Math.round(c.y + bob), 22, 22);
      } else {
        ctx.fillStyle = '#E8C76A'; ctx.beginPath(); ctx.arc(x + 11, c.y + 11 + bob, 9, 0, 7); ctx.fill();
        ctx.strokeStyle = '#8a6a2f'; ctx.stroke();
      }
    });
  }

  function drawItems() {
    G.level.items.forEach(function (it) {
      const x = it.x - G.cam;
      if (x < -60 || x > VIEW_W + 60) return;
      if (it.kind === 'popCoin') {
        ctx.globalAlpha = 1 - it.t / 28;
        if (IMG.coin && IMG.coin.width) ctx.drawImage(IMG.coin, Math.round(x), Math.round(it.y), 24, 24);
        else { ctx.fillStyle = '#E8C76A'; ctx.beginPath(); ctx.arc(x + 12, it.y + 12, 10, 0, 7); ctx.fill(); }
        ctx.globalAlpha = 1;
      } else if (it.kind === 'coffee') {
        if (IMG.coffee && IMG.coffee.width) ctx.drawImage(IMG.coffee, Math.round(x), Math.round(it.y), 30, 30);
        else { ctx.fillStyle = '#F7F1E3'; ctx.fillRect(x, it.y, 30, 30); }
      }
    });
  }

  function drawEnemy(e) {
    const x = e.x - G.cam;
    if (x < -260 || x > VIEW_W + 260) return;
    const squash = e.dead ? Math.max(0.25, 1 - e.deadT / 30) : 1;
    const w = e.w, h = e.h;
    ctx.save();
    ctx.translate(x + w / 2, e.y + h);
    ctx.scale(1, squash);
    const img = e.type === 'pset' ? IMG.pset : e.type === 'midterm' ? IMG.midterm : e.type === 'ghost' ? IMG.ghost : IMG.final;
    if (img && img.width) {
      const dw = e.type === 'boss' ? 140 : e.type === 'ghost' ? 54 : w + 14;
      const dh = e.type === 'boss' ? 110 : e.type === 'ghost' ? 50 : h + 14;
      ctx.save();
      if (e.dir > 0) { ctx.scale(-1, 1); }
      ctx.drawImage(img, -dw / 2, -dh, dw, dh);
      ctx.restore();
    } else {
      ctx.fillStyle = '#A51C30'; ctx.fillRect(-w / 2, -h, w, h);
    }
    ctx.restore();
    /* boss hp bar */
    if (e.type === 'boss' && !e.dead) {
      const bx = e.x - 70 - G.cam, by = e.y - 26, bw2 = 140;
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(bx, by, bw2, 12);
      ctx.fillStyle = '#A51C30'; ctx.fillRect(bx + 2, by + 2, (bw2 - 4) * (e.hp / BOSS_HP), 8);
      ctx.strokeStyle = '#000'; ctx.strokeRect(bx, by, bw2, 12);
      ctx.font = '7px "Press Start 2P", monospace';
      ctx.fillStyle = '#fff';
      ctx.fillText('FINAL EXAM', bx + bw2 / 2 - 34, by - 5);
    }
  }

  function drawPlayer() {
    if (player.dead) {
      ctx.save();
      ctx.translate(player.x - G.cam + player.w / 2, player.y + player.h / 2);
      ctx.rotate(player.deadT * 0.12);
      const img = IMG.playerIdle;
      if (img && img.width) ctx.drawImage(img, -26, -26, 52, 52);
      ctx.restore();
      return;
    }
    const blink = player.invuln > 0 && Math.floor(player.invuln / 4) % 2 === 0;
    if (blink) return;
    const x = player.x - G.cam;
    const img = (!player.onGround) ? IMG.playerJump : IMG.playerIdle;
    ctx.save();
    ctx.translate(x + player.w / 2, player.y + player.h);
    if (player.facing < 0) ctx.scale(-1, 1);
    if (img && img.width) {
      const bob = (player.onGround && Math.abs(player.vx) > 0.6) ? Math.sin(player.walkT * Math.PI / 9) * 2 : 0;
      ctx.drawImage(img, -26, -54 + bob, 52, 54);
    } else {
      ctx.fillStyle = '#A51C30'; ctx.fillRect(-15, -42, 30, 42);
      ctx.fillStyle = '#E8C76A'; ctx.fillRect(-12, -42, 10, 8);
    }
    ctx.restore();
    if (player.coffee) {
      ctx.fillStyle = 'rgba(232,199,106,0.35)';
      ctx.beginPath(); ctx.arc(x + player.w / 2, player.y + player.h / 2, 30 + Math.sin(G.time * 6) * 3, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(232,199,106,0.8)'; ctx.stroke();
    }
  }

  function drawFlag() {
    const f = G.level.flag;
    const x = f.x - G.cam;
    if (x < -80 || x > VIEW_W + 80) return;
    /* base */
    ctx.fillStyle = '#8a8f98'; ctx.fillRect(x - 10, GROUND_ROW * TILE - 10, 36, 10);
    ctx.strokeStyle = '#000'; ctx.strokeRect(x - 10, GROUND_ROW * TILE - 10, 36, 10);
    /* pole */
    ctx.fillStyle = '#E8E4D8'; ctx.fillRect(x + 7, f.y, 4, f.poleH);
    /* pennant */
    const wave = Math.sin(G.time * 0.15) * 3;
    ctx.fillStyle = '#A51C30';
    ctx.beginPath();
    ctx.moveTo(x + 11, f.y);
    ctx.lineTo(x + 56, f.y + 13 + wave);
    ctx.lineTo(x + 11, f.y + 30);
    ctx.fill();
    ctx.strokeStyle = '#5d1d18'; ctx.stroke();
    ctx.font = '8px "Press Start 2P", monospace';
    ctx.fillStyle = '#E8C76A';
    ctx.fillText('HARVARD', x + 14, f.y + 20);
    /* graduation cap on top */
    ctx.fillStyle = '#E8C76A'; ctx.fillRect(x - 2, f.y - 12, 24, 8);
    ctx.fillStyle = '#3a2c10'; ctx.fillRect(x + 8, f.y - 22, 6, 12);
    ctx.strokeStyle = '#000'; ctx.strokeRect(x - 2, f.y - 12, 24, 8);
    const tassel = Math.sin(G.time * 0.2) * 2;
    ctx.fillStyle = '#E8C76A'; ctx.fillRect(x + 20, f.y - 12 + tassel, 2, 12);
  }

  function drawParticles() {
    G.particles.forEach(function (p) {
      const x = p.x - G.cam * (p.confetti ? 1 : 1);
      ctx.globalAlpha = Math.min(1, p.life / 20);
      ctx.fillStyle = p.col;
      if (p.confetti) ctx.fillRect(x, p.y, p.size * 2, p.size);
      else ctx.fillRect(x, p.y, p.size, p.size);
      ctx.globalAlpha = 1;
    });
  }

  function drawPopups() {
    ctx.font = '10px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    G.popups.forEach(function (p) {
      ctx.globalAlpha = Math.min(1, p.t / 18);
      ctx.fillStyle = '#000';
      ctx.fillText(p.txt, p.x - G.cam + 1, p.y + 1);
      ctx.fillStyle = '#E8C76A';
      ctx.fillText(p.txt, p.x - G.cam, p.y);
      ctx.globalAlpha = 1;
    });
  }

  function drawBubbles() {
    ctx.font = '9px "Press Start 2P", monospace';
    G.bubbles.forEach(function (b) {
      const x = b.x - G.cam;
      if (x < -260 || x > VIEW_W + 260) return;
      const w = ctx.measureText(b.txt).width + 20;
      ctx.globalAlpha = Math.min(1, b.t / 24);
      ctx.fillStyle = 'rgba(247,241,227,0.95)';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 2;
      roundRect(x, b.y, w, 26, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#3A0812';
      ctx.textAlign = 'left';
      ctx.fillText(b.txt, x + 10, b.y + 17);
      ctx.globalAlpha = 1; ctx.lineWidth = 1;
      /* tail */
      ctx.fillStyle = 'rgba(247,241,227,0.95)';
      ctx.beginPath(); ctx.moveTo(x + 16, b.y + 26); ctx.lineTo(x + 10, b.y + 34); ctx.lineTo(x + 24, b.y + 26); ctx.fill();
    });
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawHUD() {
    /* bar */
    ctx.fillStyle = 'rgba(20,6,12,0.82)';
    ctx.fillRect(0, 0, VIEW_W, 56);
    ctx.fillStyle = '#E8C76A';
    ctx.fillRect(0, 56, VIEW_W, 3);
    ctx.font = '11px "Press Start 2P", monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#E8C76A';
    ctx.fillText('SCORE', 18, 24);
    ctx.fillStyle = '#fff';
    ctx.fillText(String(G.score).padStart(6, '0'), 18, 44);
    ctx.fillStyle = '#E8C76A';
    ctx.fillText('COINS', 210, 24);
    if (IMG.coin && IMG.coin.width) ctx.drawImage(IMG.coin, 210, 30, 16, 16);
    ctx.fillStyle = '#fff';
    ctx.fillText('x' + String(G.coins).padStart(2, '0'), 232, 44);
    ctx.fillStyle = '#E8C76A';
    ctx.fillText('WORLD', 340, 24);
    ctx.fillStyle = '#fff';
    ctx.fillText((G.levelIdx + 1) + '-' + (G.levelIdx + 1), 340, 44);
    ctx.fillStyle = '#E8C76A';
    ctx.fillText('TIME', 470, 24);
    ctx.fillStyle = '#fff';
    ctx.fillText(String(Math.max(0, Math.ceil(G.time))).padStart(3, '0'), 470, 44);
    /* lives */
    ctx.fillStyle = '#E8C76A';
    ctx.fillText('LIVES', 600, 24);
    const img = IMG.playerIdle;
    for (let i = 0; i < Math.max(0, G.lives); i++) {
      if (img && img.width) ctx.drawImage(img, 600 + i * 34, 30, 26, 26);
    }
    /* coffee indicator */
    if (player.coffee) {
      ctx.fillStyle = '#E8C76A';
      ctx.fillText('☕ POWER', 790, 40);
    }
    /* course name */
    ctx.font = '8px "Press Start 2P", monospace';
    ctx.fillStyle = 'rgba(232,199,106,0.9)';
    ctx.fillText(G.level.name, 760, 20);
  }

  function drawPause() {
    ctx.fillStyle = 'rgba(10,2,6,0.7)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.font = '26px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#E8C76A';
    ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2 - 10);
    ctx.font = '11px "Press Start 2P", monospace';
    ctx.fillStyle = '#F7F1E3';
    ctx.fillText('THE DEAN IS WAITING... (P TO RESUME)', VIEW_W / 2, VIEW_H / 2 + 30);
  }

  /* main loop with a fixed timestep so it runs the same speed everywhere */
  let rafId = null, lastT = 0, acc = 0;
  const STEP = 1000 / 60;

  function loop(ts) {
    if (!G.running) return;
    rafId = requestAnimationFrame(loop);
    if (lastT === 0) lastT = ts;
    acc += Math.min(100, ts - lastT);
    lastT = ts;
    let steps = 0;
    while (acc >= STEP && steps < 4) {
      if (!G.paused) step();
      acc -= STEP; steps++;
    }
    if (steps === 4) acc = 0;
    render();
  }

  function step() {
    pollInput();
    updatePlayer();
    if (G.state === 'play' || G.state === 'win') {
      updateEnemies();
      updateItems();
      updateCoins();
      updateFlag();
    }
    updateTimer();
    updateFx();
    input.jumpPressed = false;

    /* camera */
    const target = clamp(player.x - VIEW_W * 0.38, 0, Math.max(0, G.level.width - VIEW_W));
    G.cam += (target - G.cam) * 0.14;
  }

  function render() {
    ctx.save();
    if (G.shake > 0.3) ctx.translate(rnd(-G.shake, G.shake), rnd(-G.shake, G.shake));
    drawBackground();
    drawGround();
    G.level.solids.forEach(drawTile);
    drawFlag();
    drawCoins();
    drawItems();
    G.level.enemies.forEach(drawEnemy);
    drawPlayer();
    drawParticles();
    drawPopups();
    drawBubbles();
    ctx.restore();
    drawHUD();
    if (G.flash > 0) {
      ctx.fillStyle = 'rgba(165,28,48,' + (G.flash / 12 * 0.4) + ')';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    if (G.paused) drawPause();
  }

  function stopMusic() { Music.stop(); }

  /* stuff main.js calls */
  const Game = {
    callbacks: {},
    start(levelIdx) {
      G.levelIdx = levelIdx;
      G.level = buildLevel(levelIdx);
      G.enemies = G.level.enemies;
      G.score = 0; G.coins = 0; G.lives = 3; G.time = G.level.time;
      G.cam = 0; G.shake = 0; G.flash = 0; G.stomped = 0;
      G.particles = []; G.bubbles = []; G.popups = [];
      G.state = 'play'; G.stateT = 0; G.paused = false;
      resetPlayer();
      G.running = true; G.started = true;
      lastT = 0; acc = 0;
      AudioSys.init(); AudioSys.resume();
      if (!AudioSys.muted) Music.start(levelIdx + 1);
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(loop);
    },
    stop() {
      G.running = false; G.started = false;
      stopMusic();
      if (rafId) cancelAnimationFrame(rafId);
      rafId = null;
    },
    togglePause() {
      if (!G.running) return;
      G.paused = !G.paused;
      if (G.paused) { stopMusic(); G.onPauseChange && G.onPauseChange(true); }
      else { if (!AudioSys.muted) Music.start(G.levelIdx + 1); G.onPauseChange && G.onPauseChange(false); }
    },
    isPaused() { return G.paused; },
    resume() { if (G.paused) this.togglePause(); },
    setMuted(m) {
      AudioSys.init();
      AudioSys.setMuted(m);
      if (m) stopMusic(); else if (G.running && !G.paused) Music.start(G.levelIdx + 1);
      if (G.onMuteChange) G.onMuteChange(m);
    },
    isMuted() { return AudioSys.muted; },
    on(name, fn) { G['on' + name.charAt(0).toUpperCase() + name.slice(1)] = fn; },
  };

  /* touch buttons for phones */
  const tcl = document.getElementById('tc-left'), tcr = document.getElementById('tc-right'), tcj = document.getElementById('tc-jump');
  if (tcl) {
    tcl.addEventListener('pointerdown', function (e) { e.preventDefault(); keys['arrowleft'] = true; });
    tcl.addEventListener('pointerup', function () { keys['arrowleft'] = false; });
    tcr.addEventListener('pointerdown', function (e) { e.preventDefault(); keys['arrowright'] = true; });
    tcr.addEventListener('pointerup', function () { keys['arrowright'] = false; });
    tcj.addEventListener('pointerdown', function (e) { e.preventDefault(); keys[' '] = true; input.jumpPressed = true; });
    tcj.addEventListener('pointerup', function () { keys[' '] = false; });
  }

  window.Game = Game;
  window.SFX = SFX;

  /* debug hook for testing, only exists if __SHB_TEST__ is set */
  if (window.__SHB_TEST__) {
    Game._debug = {
      get player() { return player; },
      get state() { return G.state; },
      get score() { return G.score; },
      get coins() { return G.coins; },
      get time() { return G.time; },
      get stomped() { return G.stomped; },
      get lives() { return G.lives; },
      set lives(v) { G.lives = v; },
      get level() { return G.level; },
      get cam() { return G.cam; },
      get boss() {
        const e = G.level.enemies.find(function (x) { return x.type === 'boss'; });
        return e;
      },
      setPlayer(x, y, vx, vy) {
        player.x = x; player.y = y;
        player.vx = vx || 0; player.vy = vy || 0;
        player.invuln = 0; player.dead = false; player.deadT = 0;
      },
    };
  }

  loadAssets(function () { /* ready */ });
})();
