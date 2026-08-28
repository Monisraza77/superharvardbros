/* super harvard bros - main.js
   menu, modals and the leaderboard/save flow */
(function () {
  'use strict';

  const $ = function (s) { return document.querySelector(s); };
  const $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

  const Game = window.Game;
  const LEVELS_INFO = [
    { num: '1-1', name: 'INTRO TO PLATFORMING', desc: 'Welcome Week. Dodge Problem Sets, grab Shield Coins, find the espresso.' },
    { num: '1-2', name: 'STACKS & STOMPS', desc: 'Midterm Season. Floating libraries, taller pipes, angrier midterms.' },
    { num: '1-3', name: 'THESIS HELL', desc: 'Senior Spring. Brick ceiling over your head. Literally. Survive!' },
  ];

  let unlocked = parseInt(localStorage.getItem('shb_unlocked') || '1', 10);
  let playerName = localStorage.getItem('shb_name') || '';
  let lastWin = null;      /* {level, stats} */
  let savedThisRun = false;

  /* sound toggle */
  let muted = localStorage.getItem('shb_muted') === '1';
  const soundBtn = $('#btn-sound');
  function syncSoundBtn() {
    soundBtn.textContent = muted ? '🔇 SOUND: OFF' : '🔊 SOUND: ON';
  }
  soundBtn.addEventListener('click', function () {
    muted = !muted;
    localStorage.setItem('shb_muted', muted ? '1' : '0');
    Game.setMuted(muted);
    syncSoundBtn();
    if (window.SFX && !muted) SFX.select();
  });
  Game.on('muteChange', function (m) { muted = m; syncSoundBtn(); });

  /* tiny helpers */
  function show(id) { $('#' + id).classList.remove('hidden'); }
  function hide(id) { $('#' + id).classList.add('hidden'); }
  function showModal(id) { show(id); }
  function closeModals() { $$('.modal').forEach(function (m) { m.classList.add('hidden'); }); }

  $$('[data-close]').forEach(function (btn) {
    btn.addEventListener('click', function () { hide(btn.getAttribute('data-close')); });
  });

  /* level select */
  const levelGrid = $('#level-grid');
  function renderLevels() {
    levelGrid.innerHTML = '';
    LEVELS_INFO.forEach(function (info, i) {
      const lvl = i + 1;
      const locked = lvl > unlocked;
      const div = document.createElement('div');
      div.className = 'level-card' + (locked ? ' locked' : '');
      div.innerHTML =
        '<div class="lv-num">' + (locked ? '🔒' : '🎓') + '</div>' +
        '<div class="lv-name">' + info.num + '<br/>' + info.name + '</div>' +
        '<div class="lv-desc">' + info.desc + '</div>';
      if (!locked) {
        div.addEventListener('click', function () { SFX.select(); startGame(lvl); });
      } else {
        div.title = 'Graduate from the previous course to unlock!';
      }
      levelGrid.appendChild(div);
    });
  }
  $('#btn-start').addEventListener('click', function () { SFX.select(); renderLevels(); showModal('modal-levels'); });

  function startGame(lvl) {
    closeModals();
    if (!playerName) { pendingLevel = lvl; showModal('modal-name'); return; }
    launchLevel(lvl);
  }
  let pendingLevel = 1;
  $('#btn-name-ok').addEventListener('click', function () {
    const v = $('#player-name').value.trim();
    playerName = v || 'CS-50 Kid';
    localStorage.setItem('shb_name', playerName);
    hide('modal-name');
    launchLevel(pendingLevel);
  });
  $('#player-name').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#btn-name-ok').click(); });

  function launchLevel(lvl) {
    hide('menu');
    show('game-wrap');
    if ('ontouchstart' in window) show('touch-controls');
    lastWin = null;
    savedThisRun = false;
    Game.start(lvl - 1);
  }

  /* how to play */
  $('#btn-how').addEventListener('click', function () { SFX.select(); showModal('modal-how'); });

  /* leaderboard */
  $('#btn-scores').addEventListener('click', function () { SFX.select(); showModal('modal-scores'); loadScores(); });

  function loadScores() {
    const body = $('#scores-body');
    body.innerHTML = '<p class="loading">loading scores...</p>';
    fetch('/api/scores?limit=10')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        const scores = data.scores || [];
        if (!scores.length) {
          body.innerHTML = '<p class="empty-note">No graduates yet. Be the first to save a score! 🎓</p>';
          return;
        }
        let html = '<table class="scores-table"><tr><th>#</th><th>NAME</th><th>SCORE</th><th>COINS</th><th>COURSE</th></tr>';
        scores.forEach(function (s, i) {
          const me = s.name === playerName && s.score === (lastWin ? lastWin.stats.score : -1);
          html += '<tr' + (me ? ' class="me"' : '') + '>' +
            '<td class="rank-' + (i + 1) + '">' + (i + 1) + '</td>' +
            '<td>' + esc(s.name) + '</td>' +
            '<td>' + s.score.toLocaleString() + '</td>' +
            '<td>' + s.coins + '</td>' +
            '<td>' + s.level + '</td></tr>';
        });
        html += '</table>';
        body.innerHTML = html;
      })
      .catch(function () {
        body.innerHTML = '<p class="empty-note">could not reach the server :(</p>';
      });
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* win / game over screens */
  Game.on('win', function (stats) {
    lastWin = { level: stats.level, stats: stats };
    if (stats.level < 3 && stats.level >= unlocked) {
      unlocked = stats.level + 1;
      localStorage.setItem('shb_unlocked', String(unlocked));
    }
    $('#end-title').textContent = 'COURSE CLEAR! 🎓';
    $('#end-sub').textContent = 'CONGRATULATIONS, GRADUATE! You survived ' + LEVELS_INFO[stats.level - 1].name + '.';
    $('#end-name-row').classList.remove('hidden');
    $('#end-name').value = playerName || '';
    $('#btn-save').classList.remove('hidden');
    $('#btn-retry').classList.add('hidden');
    const hasNext = stats.level < 3;
    $('#btn-next').classList.toggle('hidden', !hasNext);
    renderEndStats(stats);
    showModal('modal-end');
  });

  Game.on('death', function (stats) {
    lastWin = null;
    $('#end-title').textContent = 'GAME OVER';
    $('#end-sub').textContent = 'You got rescinded, Freshman. 😭 The Admissions Office is not impressed.';
    $('#end-name-row').classList.add('hidden');
    $('#btn-save').classList.add('hidden');
    $('#btn-retry').classList.remove('hidden');
    $('#btn-next').classList.add('hidden');
    renderEndStats(stats);
    showModal('modal-end');
  });

  function renderEndStats(stats) {
    const map = [
      ['SCORE', (stats.score || 0).toLocaleString()],
      ['COINS', stats.coins || 0],
      ['COURSE', stats.level + ' / 3'],
      ['STOMPED', stats.stomped || 0],
    ];
    if (stats.timeLeft !== undefined) map.push(['TIME LEFT', stats.timeLeft + 's']);
    $('#end-stats').innerHTML = map.map(function (m) {
      return '<div class="end-stat"><div class="es-v">' + m[1] + '</div><div class="es-k">' + m[0] + '</div></div>';
    }).join('');
  }

  $('#btn-save').addEventListener('click', function () {
    if (savedThisRun || !lastWin) return;
    const name = $('#end-name').value.trim() || playerName || 'CS-50 Kid';
    playerName = name;
    localStorage.setItem('shb_name', playerName);
    const btn = this;
    btn.disabled = true; btn.textContent = 'SAVING…';
    fetch('/api/scores', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name, score: lastWin.stats.score, coins: lastWin.stats.coins, level: lastWin.stats.level }),
    })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        savedThisRun = true;
        btn.textContent = d.ok ? 'SAVED ✓' : 'COULD NOT SAVE';
        if (d.ok) SFX.win();
      })
      .catch(function () { btn.textContent = 'SERVER OFFLINE — RETRY'; btn.disabled = false; });
  });

  $('#btn-next').addEventListener('click', function () {
    if (!lastWin) return;
    SFX.select();
    hide('modal-end');
    launchLevel(lastWin.stats.level + 1);
  });

  $('#btn-retry').addEventListener('click', function () {
    SFX.select();
    hide('modal-end');
    launchLevel((lastWin && lastWin.stats.level) || 1);
  });

  $('#btn-menu').addEventListener('click', function () { quitToMenu(); });

  function quitToMenu() {
    hide('modal-end');
    hide('game-wrap');
    hide('touch-controls');
    Game.stop();
    show('menu');
  }

  /* pause */
  Game.on('pauseChange', function (paused) {
    if (paused) showModal('modal-pause'); else hide('modal-pause');
  });
  $('#btn-resume').addEventListener('click', function () { hide('modal-pause'); Game.resume(); SFX.select(); });
  $('#btn-quit').addEventListener('click', function () {
    hide('modal-pause');
    if (Game.isPaused()) Game.resume();
    quitToMenu();
  });

  /* startup */
  Game.setMuted(muted);
  syncSoundBtn();
  renderLevels();
})();
