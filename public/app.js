(() => {
  'use strict';

  // --- DOM Helpers ---
  const $ = (id) => document.getElementById(id);

  function showToast(message, type = 'info') {
    const container = $('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      toast.style.transition = 'all 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, 3800);
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Lỗi kết nối (${res.status})`);
    }
    return data;
  }

  // --- Storage Keys ---
  const STORAGE = {
    playerToken: (code) => `santa_token_${code}`,
    hostSecret: (code) => `santa_host_${code}`,
    hostInvites: (code) => `santa_invites_${code}`,
    giftOpened: (code, playerId) => `santa_opened_${code}_${playerId}`,
    recentRooms: 'santa_recent_rooms',
    snowPref: 'santa_snow_on',
    soundPref: 'santa_sound_on',
  };

  function getRecentRooms() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE.recentRooms) || '[]');
    } catch {
      return [];
    }
  }

  function addRecentRoom(code, title) {
    const list = getRecentRooms().filter((r) => r.code !== code);
    list.unshift({ code, title });
    localStorage.setItem(STORAGE.recentRooms, JSON.stringify(list.slice(0, 6)));
  }

  function getHostInvites(code) {
    try {
      return JSON.parse(localStorage.getItem(STORAGE.hostInvites(code)) || '[]');
    } catch {
      return [];
    }
  }

  function saveHostInvite(code, item) {
    const list = getHostInvites(code).filter((i) => i.id !== item.id);
    list.push(item);
    localStorage.setItem(STORAGE.hostInvites(code), JSON.stringify(list));
  }

  function removeHostInvite(code, playerId) {
    const list = getHostInvites(code).filter((i) => i.id !== playerId);
    localStorage.setItem(STORAGE.hostInvites(code), JSON.stringify(list));
  }

  // --- Christmas Fairy Lights ---
  function initFairyLights() {
    const container = $('fairy-lights');
    const colors = ['red', 'gold', 'green', 'blue'];
    const count = Math.max(18, Math.floor(window.innerWidth / 44));
    container.innerHTML = '';
    for (let i = 0; i < count; i++) {
      const bulb = document.createElement('span');
      bulb.className = `light-bulb ${colors[i % colors.length]}`;
      bulb.style.setProperty('--dur', `${(1.6 + (i % 5) * 0.35).toFixed(2)}s`);
      bulb.style.setProperty('--delay', `${((i % 7) * 0.28).toFixed(2)}s`);
      container.appendChild(bulb);
    }
  }

  // --- Web Audio Festive Chime ---
  let soundEnabled = localStorage.getItem(STORAGE.soundPref) !== 'false';
  let audioCtx = null;

  function playChime(type = 'reveal') {
    if (!soundEnabled) return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      if (!audioCtx) audioCtx = new AudioContext();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
      const now = audioCtx.currentTime;
      // Jingle-inspired bright pentatonic/major notes
      const notes = type === 'reveal'
        ? [523.25, 659.25, 783.99, 1046.5] // C5 E5 G5 C6
        : [659.25, 659.25, 659.25, 783.99];
      notes.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + idx * 0.11);
        gain.gain.setValueAtTime(0.001, now + idx * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.11 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.55);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.11);
        osc.stop(now + idx * 0.11 + 0.6);
      });
    } catch {
      // Ignore audio errors
    }
  }

  // --- Snowfall Canvas Engine ---
  let snowEnabled = localStorage.getItem(STORAGE.snowPref) !== 'false';
  const snowCanvas = $('snow-canvas');
  const snowCtx = snowCanvas.getContext('2d');
  let snowflakes = [];

  function resizeCanvases() {
    snowCanvas.width = window.innerWidth;
    snowCanvas.height = window.innerHeight;
    celebrationCanvas.width = window.innerWidth;
    celebrationCanvas.height = window.innerHeight;
  }

  function initSnow() {
    const count = Math.min(110, Math.max(45, Math.floor(window.innerWidth / 16)));
    snowflakes = Array.from({ length: count }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      r: 1.2 + Math.random() * 3.2,
      speedY: 0.45 + Math.random() * 1.15,
      speedX: -0.35 + Math.random() * 0.7,
      opacity: 0.28 + Math.random() * 0.65,
      swayPhase: Math.random() * Math.PI * 2,
    }));
  }

  function renderSnow() {
    snowCtx.clearRect(0, 0, snowCanvas.width, snowCanvas.height);
    if (snowEnabled) {
      for (const f of snowflakes) {
        f.swayPhase += 0.015;
        f.y += f.speedY;
        f.x += f.speedX + Math.sin(f.swayPhase) * 0.35;

        if (f.y > snowCanvas.height + 6) {
          f.y = -6;
          f.x = Math.random() * snowCanvas.width;
        }
        if (f.x > snowCanvas.width + 6) f.x = -6;
        if (f.x < -6) f.x = snowCanvas.width + 6;

        snowCtx.beginPath();
        snowCtx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        snowCtx.fillStyle = `rgba(255, 253, 247, ${f.opacity})`;
        snowCtx.fill();
      }
    }
    requestAnimationFrame(renderSnow);
  }

  // --- Celebration Confetti & Sparkle Burst ---
  const celebrationCanvas = $('celebration-canvas');
  const celCtx = celebrationCanvas.getContext('2d');
  let particles = [];
  let celRunning = false;

  function triggerCelebration() {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight * 0.42;
    const palette = ['#ffd166', '#e63946', '#4cd4b0', '#fffdf7', '#f4a261'];
    for (let i = 0; i < 85; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 3 + Math.random() * 9;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 3.5,
        size: 4 + Math.random() * 6,
        color: palette[i % palette.length],
        alpha: 1,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 0.25,
      });
    }
    if (!celRunning) {
      celRunning = true;
      requestAnimationFrame(renderCelebration);
    }
  }

  function renderCelebration() {
    celCtx.clearRect(0, 0, celebrationCanvas.width, celebrationCanvas.height);
    particles = particles.filter((p) => p.alpha > 0.02);
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.22;
      p.vx *= 0.99;
      p.rot += p.vRot;
      p.alpha *= 0.982;

      celCtx.save();
      celCtx.globalAlpha = p.alpha;
      celCtx.translate(p.x, p.y);
      celCtx.rotate(p.rot);
      celCtx.fillStyle = p.color;
      celCtx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      celCtx.restore();
    }
    if (particles.length > 0) {
      requestAnimationFrame(renderCelebration);
    } else {
      celRunning = false;
    }
  }

  // --- App State ---
  const state = {
    roomCode: null,
    room: null,
    me: null,
    assignment: null,
    isHost: false,
    masked: false,
    pollTimer: null,
    searchQuery: '',
  };

  // --- Topbar Controls ---
  function syncToggleButtons() {
    const snowBtn = $('toggle-snow');
    snowBtn.classList.toggle('off', !snowEnabled);
    snowBtn.querySelector('span').textContent = snowEnabled ? 'Tuyết rơi' : 'Tắt tuyết';

    const soundBtn = $('toggle-sound');
    soundBtn.classList.toggle('off', !soundEnabled);
    soundBtn.querySelector('span').textContent = soundEnabled ? 'Chuông' : 'Tắt tiếng';
  }

  $('toggle-snow').addEventListener('click', () => {
    snowEnabled = !snowEnabled;
    localStorage.setItem(STORAGE.snowPref, String(snowEnabled));
    syncToggleButtons();
  });

  $('toggle-sound').addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    localStorage.setItem(STORAGE.soundPref, String(soundEnabled));
    syncToggleButtons();
    if (soundEnabled) playChime('draw');
  });

  // --- Navigation ---
  function goHome(pushUrl = true) {
    stopPolling();
    state.roomCode = null;
    state.room = null;
    state.me = null;
    state.assignment = null;
    state.isHost = false;
    state.masked = false;

    if (pushUrl) {
      history.pushState({}, '', '/');
    }

    $('view-room').classList.add('hidden');
    $('view-home').classList.remove('hidden');
    $('btn-leave-room').classList.add('hidden');
    renderRecentRooms();
  }

  $('brand-home').addEventListener('click', (e) => {
    e.preventDefault();
    goHome(true);
  });

  $('btn-leave-room').addEventListener('click', () => goHome(true));

  function renderRecentRooms() {
    const list = getRecentRooms();
    const wrap = $('recent-rooms-wrap');
    const container = $('recent-rooms-list');
    container.innerHTML = '';
    if (list.length === 0) {
      wrap.classList.add('hidden');
      return;
    }
    wrap.classList.remove('hidden');
    for (const item of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'recent-chip';
      btn.textContent = `🎄 ${item.code} — ${item.title}`;
      btn.addEventListener('click', () => openRoom(item.code));
      container.appendChild(btn);
    }
  }

  // --- Home View Forms ---
  $('create-host-joins').addEventListener('change', (e) => {
    const show = e.target.checked;
    $('create-host-player-fields').classList.toggle('hidden', !show);
  });

  $('form-create-room').addEventListener('submit', async (e) => {
    e.preventDefault();
    const hostJoins = $('create-host-joins').checked;
    const payload = {
      title: $('create-title').value,
      budget: $('create-budget').value,
      note: $('create-note').value,
      hostJoins,
      hostName: $('create-host-name').value,
      hostWish: $('create-host-wish').value,
      hostPin: $('create-host-pin').value,
    };

    try {
      const data = await api('/api/rooms', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const code = data.room.code;
      localStorage.setItem(STORAGE.hostSecret(code), data.hostSecret);
      if (data.playerToken) {
        localStorage.setItem(STORAGE.playerToken(code), data.playerToken);
      }

      showToast(`Đã tạo phòng ${code} thành công! 🎄`, 'success');
      await openRoom(code);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('form-enter-room').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = $('enter-room-code').value.trim().toUpperCase();
    if (!code) return;
    await openRoom(code);
  });

  // --- Room Lifecycle ---
  async function openRoom(code, pushUrl = true) {
    const cleanCode = code.trim().toUpperCase();
    try {
      const data = await api(`/api/rooms/${encodeURIComponent(cleanCode)}`);
      state.roomCode = cleanCode;
      state.room = data.room;
      state.masked = false;

      addRecentRoom(cleanCode, data.room.title);

      if (pushUrl) {
        history.pushState({ roomCode: cleanCode }, '', `/room/${cleanCode}`);
      }

      $('view-home').classList.add('hidden');
      $('view-room').classList.remove('hidden');
      $('btn-leave-room').classList.remove('hidden');

      await refreshPlayerAndHostState();
      renderRoom();
      startPolling();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function refreshPlayerAndHostState() {
    if (!state.roomCode) return;

    const hostSecret = localStorage.getItem(STORAGE.hostSecret(state.roomCode));
    if (hostSecret) {
      try {
        await api(`/api/rooms/${state.roomCode}/host/verify`, {
          method: 'POST',
          headers: { 'x-host-secret': hostSecret },
        });
        state.isHost = true;
      } catch {
        state.isHost = false;
        localStorage.removeItem(STORAGE.hostSecret(state.roomCode));
      }
    } else {
      state.isHost = false;
    }

    const token = localStorage.getItem(STORAGE.playerToken(state.roomCode));
    if (token) {
      try {
        const meData = await api(`/api/rooms/${state.roomCode}/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        state.me = meData.me;
        state.assignment = meData.assignment;
      } catch {
        state.me = null;
        state.assignment = null;
        localStorage.removeItem(STORAGE.playerToken(state.roomCode));
      }
    } else {
      state.me = null;
      state.assignment = null;
    }
  }

  function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(async () => {
      if (!state.roomCode) return;
      try {
        const prevStatus = state.room?.status;
        const data = await api(`/api/rooms/${state.roomCode}`);
        state.room = data.room;

        const token = localStorage.getItem(STORAGE.playerToken(state.roomCode));
        if (token) {
          const meData = await api(`/api/rooms/${state.roomCode}/me`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          state.me = meData.me;
          state.assignment = meData.assignment;
        }

        if (prevStatus === 'lobby' && state.room.status === 'drawn') {
          showToast('🎅 Chủ phòng vừa bốc thăm xong! Hãy mở hộp quà bí mật nhé!', 'success');
          playChime('draw');
        }
        renderRoom();
      } catch {
        // Silent retry on transient network hiccup
      }
    }, 3500);
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  // --- Render Room ---
  function renderRoom() {
    const room = state.room;
    if (!room) return;

    const isDrawn = room.status === 'drawn';

    $('room-title').textContent = room.title;
    $('room-code-text').textContent = room.code;
    $('room-count-badge').textContent = `👥 ${room.participantCount} người chơi`;
    $('players-total-pill').textContent = String(room.participantCount);

    const statusBadge = $('room-status-badge');
    statusBadge.className = `status-badge ${isDrawn ? 'status-drawn' : 'status-lobby'}`;
    statusBadge.textContent = isDrawn ? '🎁 Đã bốc thăm xong!' : '⏳ Đang chờ người chơi';

    const metaEl = $('room-meta');
    metaEl.innerHTML = '';
    if (room.budget) {
      const span = document.createElement('span');
      span.textContent = `💰 Ngân sách gợi ý: ${room.budget}`;
      metaEl.appendChild(span);
    }
    if (room.note) {
      const span = document.createElement('span');
      span.textContent = `📝 ${room.note}`;
      metaEl.appendChild(span);
    }

    renderAuthOrPlayerPanel();
    renderHostPanel();
    renderPlayersList();
  }

  function renderAuthOrPlayerPanel() {
    const room = state.room;
    const isDrawn = room.status === 'drawn';

    if (!state.me) {
      $('auth-panel').classList.remove('hidden');
      $('player-panel').classList.add('hidden');

      $('join-closed-notice').classList.toggle('hidden', !isDrawn);
      $('join-inputs').classList.toggle('hidden', isDrawn);
      if (isDrawn) {
        switchAuthTab('login');
      }
      return;
    }

    $('auth-panel').classList.add('hidden');
    $('player-panel').classList.remove('hidden');

    $('me-name').textContent = state.me.name;
    $('me-wish-text').textContent = state.me.wish;

    if (!isDrawn || !state.assignment) {
      $('me-waiting-box').classList.remove('hidden');
      $('me-reveal-box').classList.add('hidden');
      return;
    }

    $('me-waiting-box').classList.add('hidden');
    $('me-reveal-box').classList.remove('hidden');

    const alreadyOpened =
      localStorage.getItem(STORAGE.giftOpened(room.code, state.me.id)) === 'true';

    $('target-name').textContent = state.assignment.recipientName;
    $('target-name-inline').textContent = state.assignment.recipientName;
    $('target-wish').textContent = state.assignment.recipientWish || '(Chưa nhập điều ước)';

    if (!alreadyOpened) {
      $('gift-unopened').classList.remove('hidden');
      $('gift-opened').classList.add('hidden');
      $('gift-masked').classList.add('hidden');
      $('gift-box-anim').classList.remove('opening');
    } else if (state.masked) {
      $('gift-unopened').classList.add('hidden');
      $('gift-opened').classList.add('hidden');
      $('gift-masked').classList.remove('hidden');
    } else {
      $('gift-unopened').classList.add('hidden');
      $('gift-opened').classList.remove('hidden');
      $('gift-masked').classList.add('hidden');
    }
  }

  function renderHostPanel() {
    const room = state.room;
    const isDrawn = room.status === 'drawn';

    $('host-panel').classList.toggle('hidden', !state.isHost);
    $('host-claim-bar').classList.toggle('hidden', state.isHost);

    if (!state.isHost) return;

    const drawBtn = $('btn-host-draw');
    const resetBtn = $('btn-host-reset');
    const addWrap = $('host-add-wrap');

    if (isDrawn) {
      drawBtn.classList.add('hidden');
      resetBtn.classList.remove('hidden');
      addWrap.classList.add('hidden');
    } else {
      drawBtn.classList.remove('hidden');
      resetBtn.classList.add('hidden');
      addWrap.classList.remove('hidden');
      drawBtn.disabled = room.participantCount < 2;
      drawBtn.textContent =
        room.participantCount < 2
          ? `🎲 Cần thêm ${2 - room.participantCount} người nữa để bốc thăm`
          : `🎲 Bốc Thăm Secret Santa (${room.participantCount} người)!`;
    }

    renderHostInviteLinks();
  }

  function renderHostInviteLinks() {
    const invites = getHostInvites(state.roomCode).filter((inv) =>
      state.room.participants.some((p) => p.id === inv.id)
    );
    const box = $('host-invite-links');
    const list = $('host-invite-list');
    list.innerHTML = '';

    if (invites.length === 0) {
      box.classList.add('hidden');
      return;
    }

    box.classList.remove('hidden');
    for (const inv of invites) {
      const row = document.createElement('div');
      row.className = 'invite-item';

      const nameSpan = document.createElement('span');
      nameSpan.textContent = `🎁 ${inv.name}`;

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn-outline btn-xs';
      copyBtn.textContent = '🔗 Copy link riêng';
      copyBtn.addEventListener('click', () => {
        const url = `${window.location.origin}/room/${state.roomCode}?t=${encodeURIComponent(inv.token)}`;
        copyText(url, `Đã copy link bí mật riêng cho ${inv.name}!`);
      });

      row.appendChild(nameSpan);
      row.appendChild(copyBtn);
      list.appendChild(row);
    }
  }

  const AVATAR_COLORS = [
    '#d62828',
    '#2a9d8f',
    '#e07a5f',
    '#3d5a80',
    '#8f2d56',
    '#b5651d',
    '#2d6a4f',
  ];

  function renderPlayersList() {
    const room = state.room;
    const ul = $('players-list');
    const emptyEl = $('players-empty');
    ul.innerHTML = '';

    const q = state.searchQuery.trim().toLowerCase();
    const filtered = q
      ? room.participants.filter((p) => p.name.toLowerCase().includes(q))
      : room.participants;

    if (filtered.length === 0) {
      emptyEl.classList.remove('hidden');
      emptyEl.textContent = q
        ? `Không tìm thấy người chơi nào khớp "${state.searchQuery}".`
        : 'Chưa có ai tham gia phòng. Hãy là người đầu tiên gửi điều ước Giáng Sinh! 🌟';
      return;
    }
    emptyEl.classList.add('hidden');

    filtered.forEach((p, idx) => {
      const li = document.createElement('li');
      const isMe = state.me && state.me.id === p.id;
      li.className = `player-item ${isMe ? 'is-me' : ''}`;

      const left = document.createElement('div');
      left.className = 'player-item-left';

      const avatar = document.createElement('div');
      avatar.className = 'player-avatar';
      avatar.style.background = AVATAR_COLORS[idx % AVATAR_COLORS.length];
      avatar.textContent = p.name.charAt(0).toUpperCase();

      const info = document.createElement('div');
      info.className = 'player-info';

      const nameDiv = document.createElement('div');
      nameDiv.className = 'player-name';
      nameDiv.textContent = isMe ? `${p.name} (Bạn)` : p.name;

      const subDiv = document.createElement('div');
      subDiv.className = 'player-wish-lock';
      // NEVER reveal the gift wish text here - only show locked wish status!
      subDiv.textContent = p.hasWish
        ? '🎁 Đã gửi điều ước (🔒 chỉ Santa thấy)'
        : 'Chưa có điều ước';

      info.appendChild(nameDiv);
      info.appendChild(subDiv);
      left.appendChild(avatar);
      left.appendChild(info);

      const right = document.createElement('div');
      right.className = 'player-item-right';

      if (state.isHost && room.status === 'lobby') {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'del-player-btn';
        delBtn.title = `Xoá ${p.name}`;
        delBtn.textContent = '✕';
        delBtn.addEventListener('click', () => handleDeletePlayer(p));
        right.appendChild(delBtn);
      }

      li.appendChild(left);
      li.appendChild(right);
      ul.appendChild(li);
    });
  }

  // --- Room Interactions ---
  function switchAuthTab(tabName) {
    const isJoin = tabName === 'join';
    $('tab-join').classList.toggle('active', isJoin);
    $('tab-login').classList.toggle('active', !isJoin);
    $('form-join-player').classList.toggle('hidden', !isJoin);
    $('form-login-player').classList.toggle('hidden', isJoin);
  }

  $('tab-join').addEventListener('click', () => switchAuthTab('join'));
  $('tab-login').addEventListener('click', () => switchAuthTab('login'));

  $('form-join-player').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await api(`/api/rooms/${state.roomCode}/join`, {
        method: 'POST',
        body: JSON.stringify({
          name: $('join-name').value,
          wish: $('join-wish').value,
          pin: $('join-pin').value,
        }),
      });
      localStorage.setItem(STORAGE.playerToken(state.roomCode), data.token);
      state.room = data.room;
      state.me = data.player;
      state.assignment = null;
      $('form-join-player').reset();
      showToast(`Chào mừng ${data.player.name} đã tham gia! Điều ước của bạn đã được bảo mật 🔒`, 'success');
      renderRoom();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('form-login-player').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await api(`/api/rooms/${state.roomCode}/login`, {
        method: 'POST',
        body: JSON.stringify({
          name: $('login-name').value,
          pin: $('login-pin').value,
        }),
      });
      localStorage.setItem(STORAGE.playerToken(state.roomCode), data.token);
      $('form-login-player').reset();
      await refreshPlayerAndHostState();
      showToast(`Xin chào ${state.me.name}! 🎄`, 'success');
      renderRoom();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('btn-logout-player').addEventListener('click', () => {
    localStorage.removeItem(STORAGE.playerToken(state.roomCode));
    state.me = null;
    state.assignment = null;
    state.masked = false;
    renderRoom();
  });

  // Edit Own Wish
  $('btn-edit-wish').addEventListener('click', () => {
    $('edit-wish-input').value = state.me?.wish || '';
    $('form-edit-wish').classList.remove('hidden');
    $('edit-wish-input').focus();
  });

  $('btn-cancel-edit-wish').addEventListener('click', () => {
    $('form-edit-wish').classList.add('hidden');
  });

  $('form-edit-wish').addEventListener('submit', async (e) => {
    e.preventDefault();
    const token = localStorage.getItem(STORAGE.playerToken(state.roomCode));
    try {
      const data = await api(`/api/rooms/${state.roomCode}/me/wish`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ wish: $('edit-wish-input').value }),
      });
      state.me = data.me;
      $('form-edit-wish').classList.add('hidden');
      showToast('Đã cập nhật món quà ước! Chỉ Santa của bạn thấy thay đổi này 🎁', 'success');
      renderRoom();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Interactive Gift Reveal
  $('btn-open-gift').addEventListener('click', () => {
    const box = $('gift-box-anim');
    box.classList.add('opening');
    playChime('reveal');
    triggerCelebration();

    setTimeout(() => {
      if (state.me) {
        localStorage.setItem(STORAGE.giftOpened(state.roomCode, state.me.id), 'true');
      }
      state.masked = false;
      renderAuthOrPlayerPanel();
    }, 520);
  });

  $('btn-hide-result').addEventListener('click', () => {
    state.masked = true;
    renderAuthOrPlayerPanel();
  });

  $('btn-show-result').addEventListener('click', () => {
    state.masked = false;
    renderAuthOrPlayerPanel();
  });

  // Search players
  $('player-search').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderPlayersList();
  });

  // Share buttons
  async function copyText(text, msg) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(msg, 'success');
    } catch {
      prompt('Copy nội dung bên dưới:', text);
    }
  }

  $('btn-copy-link').addEventListener('click', () => {
    const url = `${window.location.origin}/room/${state.roomCode}`;
    copyText(url, 'Đã copy link mời tham gia phòng! Gửi cho bạn bè nhé 🎄');
  });

  $('btn-copy-code').addEventListener('click', () => {
    copyText(state.roomCode, `Đã copy mã phòng ${state.roomCode}!`);
  });

  $('btn-copy-host-secret').addEventListener('click', () => {
    const secret = localStorage.getItem(STORAGE.hostSecret(state.roomCode));
    if (secret) {
      copyText(secret, 'Đã copy Mã quản trị (Host Secret)! Không chia sẻ mã này cho người chơi khác.');
    }
  });

  // Host Controls
  $('btn-host-draw').addEventListener('click', async () => {
    if (!state.room) return;
    if (state.room.participantCount === 2) {
      const ok = confirm('Phòng hiện có 2 người nên hai bạn sẽ tặng chéo cho nhau. Bạn vẫn muốn bốc thăm chứ?');
      if (!ok) return;
    }

    const hostSecret = localStorage.getItem(STORAGE.hostSecret(state.roomCode));
    try {
      const data = await api(`/api/rooms/${state.roomCode}/host/draw`, {
        method: 'POST',
        headers: { 'x-host-secret': hostSecret },
      });
      state.room = data.room;
      await refreshPlayerAndHostState();
      playChime('draw');
      triggerCelebration();
      showToast('🎉 Đã bốc thăm Secret Santa thành công!', 'success');
      renderRoom();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('btn-host-reset').addEventListener('click', async () => {
    const ok = confirm('Mở lại phòng để thêm người hoặc bốc thăm lại? Kết quả ghép cặp cũ sẽ bị xoá.');
    if (!ok) return;

    const hostSecret = localStorage.getItem(STORAGE.hostSecret(state.roomCode));
    try {
      const data = await api(`/api/rooms/${state.roomCode}/host/reset`, {
        method: 'POST',
        headers: { 'x-host-secret': hostSecret },
      });
      state.room = data.room;
      if (state.me) {
        localStorage.removeItem(STORAGE.giftOpened(state.roomCode, state.me.id));
      }
      await refreshPlayerAndHostState();
      showToast('Đã mở lại phòng! Mọi người có thể tham gia thêm và bốc lại.', 'info');
      renderRoom();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  $('form-host-add').addEventListener('submit', async (e) => {
    e.preventDefault();
    const hostSecret = localStorage.getItem(STORAGE.hostSecret(state.roomCode));
    try {
      const data = await api(`/api/rooms/${state.roomCode}/host/add-player`, {
        method: 'POST',
        headers: { 'x-host-secret': hostSecret },
        body: JSON.stringify({
          name: $('host-add-name').value,
          wish: $('host-add-wish').value,
        }),
      });
      state.room = data.room;
      saveHostInvite(state.roomCode, {
        id: data.player.id,
        name: data.player.name,
        token: data.inviteToken,
      });
      $('form-host-add').reset();
      showToast(`Đã thêm ${data.player.name} và tạo link bí mật riêng!`, 'success');
      renderRoom();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  async function handleDeletePlayer(player) {
    const ok = confirm(`Xoá "${player.name}" khỏi phòng chơi?`);
    if (!ok) return;

    const hostSecret = localStorage.getItem(STORAGE.hostSecret(state.roomCode));
    try {
      const data = await api(`/api/rooms/${state.roomCode}/host/players/${player.id}`, {
        method: 'DELETE',
        headers: { 'x-host-secret': hostSecret },
      });
      state.room = data.room;
      removeHostInvite(state.roomCode, player.id);
      if (state.me && state.me.id === player.id) {
        localStorage.removeItem(STORAGE.playerToken(state.roomCode));
        state.me = null;
      }
      showToast(`Đã xoá ${player.name}.`, 'info');
      renderRoom();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // Host Claim on New Device
  $('btn-toggle-host-claim').addEventListener('click', () => {
    $('form-claim-host').classList.toggle('hidden');
  });

  $('form-claim-host').addEventListener('submit', async (e) => {
    e.preventDefault();
    const secret = $('claim-host-secret').value.trim();
    if (!secret) return;
    try {
      await api(`/api/rooms/${state.roomCode}/host/verify`, {
        method: 'POST',
        headers: { 'x-host-secret': secret },
      });
      localStorage.setItem(STORAGE.hostSecret(state.roomCode), secret);
      $('claim-host-secret').value = '';
      $('form-claim-host').classList.add('hidden');
      await refreshPlayerAndHostState();
      showToast('Đã xác nhận quyền Chủ phòng! 👑', 'success');
      renderRoom();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // --- Boot & Deep Link Handling ---
  async function boot() {
    initFairyLights();
    resizeCanvases();
    initSnow();
    syncToggleButtons();
    requestAnimationFrame(renderSnow);

    window.addEventListener('resize', () => {
      initFairyLights();
      resizeCanvases();
    });

    window.addEventListener('popstate', () => {
      const match = window.location.pathname.match(/^\/room\/([A-Za-z0-9]+)/);
      if (match) {
        openRoom(match[1], false);
      } else {
        goHome(false);
      }
    });

    const params = new URLSearchParams(window.location.search);
    const pathMatch = window.location.pathname.match(/^\/room\/([A-Za-z0-9]+)/);
    const roomFromUrl = (pathMatch && pathMatch[1]) || params.get('room');
    const inviteToken = params.get('t');

    if (roomFromUrl) {
      const cleanCode = roomFromUrl.toUpperCase();
      if (inviteToken) {
        localStorage.setItem(STORAGE.playerToken(cleanCode), inviteToken);
        history.replaceState({ roomCode: cleanCode }, '', `/room/${cleanCode}`);
      }
      await openRoom(cleanCode, false);
    } else {
      renderRecentRooms();
    }
  }

  boot();
})();
