import { DRILLS, CONES } from './career.js';
import {
  ATTRS,
  BUILD_BUDGET,
  CHAPTERS,
  ARCHETYPES,
  spent,
  buildModifiers,
  recommendation,
} from './progress.js';
import { createGame, step, aiInput, blankInput, TYPES, teamOf } from './simulation.js';
import { Renderer, THEMES } from './render.js';
import { MOVES, movePhase, heldBall, localToWorld, gaitUpdate, blendMotion } from './motion.js';
import { ITEMS, division, appearance, equippedStyle } from './competitive.js';
import { frameBudget, renderScale } from './performance.js';
const $ = (id) => document.getElementById(id);
let canvas = $('court');
const menu = $('menu'),
  hud = $('hud'),
  modal = $('modal'),
  content = $('modalContent');
let renderer,
  initialError = '';
try {
  renderer = new Renderer(canvas);
} catch (e) {
  initialError = String(e.message);
  let replacement = canvas.cloneNode();
  canvas.replaceWith(replacement);
  canvas = replacement;
  renderer = new Renderer(canvas, true);
}
let settings = {
  quality: 'high',
  adaptive: true,
  diagnostics: false,
  reducedMotion: false,
  volume: 0.45,
  winByTwo: true,
  keys: {
    up: 'KeyW',
    down: 'KeyS',
    left: 'KeyA',
    right: 'KeyD',
    sprint: 'ShiftLeft',
    walk: 'AltLeft',
    double: 'Digit1',
    inout: 'Digit2',
    shamgod: 'Digit3',
    snatch: 'Digit4',
    halfspin: 'Digit5',
    jab: 'Digit6',
    drive: 'Digit7',
    sizeup: 'Digit8',
    escape: 'Digit9',
    shoot: 'Space',
    cross: 'KeyQ',
    spin: 'KeyE',
    step: 'KeyR',
    behind: 'KeyZ',
    legs: 'KeyX',
    hesitate: 'KeyV',
    fake: 'KeyH',
    boost: 'KeyT',
    steal: 'KeyF',
    block: 'KeyG',
    stance: 'KeyC',
    pass: 'KeyB',
    bouncePass: 'KeyN',
    lobPass: 'KeyM',
    screen: 'KeyY',
  },
};
try {
  let saved = JSON.parse(localStorage.getItem('sh-settings'));
  if (saved) settings = { ...settings, ...saved, keys: { ...settings.keys, ...saved.keys } };
} catch {}
renderer.quality = settings.quality;
renderer.adaptiveScale = 1;
let mode = 'menu',
  state = createGame({ practice: true }),
  viewState = null,
  local = 0,
  keys = new Set(),
  socket = null,
  session = null,
  room = null,
  reconnecting = false,
  connecting = null,
  reconnectTimer = null,
  ping = null,
  lastInputSent = 0,
  lastPing = 0,
  lastEvent = -1,
  resultShown = false,
  toastTimer,
  modalKind = '',
  audio = null,
  lastBounce = -1,
  drag = null,
  acc = 0,
  last = performance.now(),
  frameCount = 0;
const offline = !['http:', 'https:'].includes(location.protocol);
const style = [{}, {}];
let quickSearch = null,
  quickMatch = false,
  accountRestore = null,
  rankedSize = 1,
  preferredPartner = '',
  soloPending = null,
  soloCurrent = null,
  soloDrill = null,
  soloReward = null,
  afterAuth = null;
let labPulse = '',
  labTicks = 0,
  account = null,
  authToken = '',
  rankedMatch = false,
  rankedReward = null,
  localAppearance = appearance(),
  diag = {
    fps: 0,
    ms: 0,
    renderMs: 0,
    dropped: 0,
    errors: [],
    renderer: renderer.software ? 'Canvas 2D' : 'WebGL',
    scale: 1,
  },
  lastDraw = 0,
  lastHud = 0,
  perfWindow = 0,
  perfFrames = 0,
  drawFrames = 0,
  slowWindows = 0,
  fastWindows = 0;
try {
  localAppearance = appearance(JSON.parse(localStorage.getItem('sh-appearance') || '{}'));
  authToken = localStorage.getItem('sh-account-token') || '';
} catch {}
style[0] = localAppearance;
function opts() {
  return {
    target: Number($('target').value),
    types: [$('type').value, 'balanced'],
    clock: Number($('clock').value),
    makeItTakeIt: $('rules').value === 'make',
    winByTwo: settings.winByTwo,
    map: $('map').value,
    archetype: $('type').value,
  };
}
function showToast(msg) {
  $('toast').textContent = msg;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 3300);
}
function showModal(kind, html) {
  if (quickSearch && kind !== 'quick-search' && kind !== 'settings' && kind !== 'bindings')
    leaveRoom();
  document.body.classList.toggle(
    'career-ui',
    [
      'story',
      'training',
      'player',
      'solo-result',
      'store',
      'leaderboard',
      'history',
      'inventory',
      'online',
    ].includes(kind),
  );
  document.body.classList.toggle('char-studio', kind === 'appearance' || kind === 'store-preview');
  modalKind = kind;
  content.innerHTML = html;
  modal.hidden = false;
  keys.clear();
}
function hideModal() {
  document.body.classList.remove('career-ui', 'char-studio');
  renderer.preview =
    mode === 'menu' &&
    document.querySelector('[data-screen=home]') &&
    !document.querySelector('[data-screen=home]').hidden
      ? { angle: 0, zoom: 4.7, hero: true }
      : null;
  if (mode === 'menu') {
    style[0] = account?.style || localAppearance;
    style[1] = {};
    style[2] = {};
    style[3] = {};
  }
  modal.hidden = true;
  modalKind = '';
  keys.clear();
}
function sound(type) {
  if (!settings.volume || !audio || audio.state !== 'running') return;
  let t = audio.currentTime,
    osc = audio.createOscillator(),
    gain = audio.createGain();
  osc.connect(gain);
  gain.connect(audio.destination);
  let p =
    type === 'bounce'
      ? [95, 42, 0.075, 0.22, 'sine']
      : type === 'green'
        ? [880, 1320, 0.18, 0.11, 'sine']
        : type === 'score'
          ? [560, 820, 0.2, 0.13, 'triangle']
          : type === 'steal'
            ? [160, 70, 0.12, 0.1, 'triangle']
            : [340, 180, 0.09, 0.08, 'sine'];
  osc.type = p[4];
  osc.frequency.setValueAtTime(p[0], t);
  osc.frequency.exponentialRampToValueAtTime(p[1], t + p[2]);
  gain.gain.setValueAtTime(Math.max(0.001, p[3] * settings.volume), t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + p[2]);
  osc.start(t);
  osc.stop(t + p[2] + 0.01);
}
function enableAudio() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume().catch(() => {});
  } catch {}
}
function setMap(k) {
  renderer.setTheme(k);
  $('mapTitle').textContent = THEMES[k].name.toUpperCase();
  $('mapTag').textContent = THEMES[k].tag;
}
function setMode(m, s, id = 0) {
  mode = m;
  state = s;
  local = id;
  renderer.preview = null;
  if (m === 'menu' || ['ai', 'practice', 'lab'].includes(m)) {
    style[0] = account?.style || localAppearance;
    style[1] = {};
    style[2] = {};
    style[3] = {};
  }
  $('labPanel').hidden = m !== 'lab';
  labPulse = '';
  labTicks = 0;
  viewState = null;
  lastEvent = -1;
  resultShown = false;
  lastBounce = false;
  menu.hidden = m !== 'menu';
  hud.hidden = m === 'menu';
  hideModal();
  $('name0').textContent = m === 'online' ? (teamOf(id) === 0 ? 'YOUR TEAM' : 'OPPONENTS') : 'YOU';
  $('name1').textContent =
    m === 'online'
      ? teamOf(id) === 1
        ? 'YOUR TEAM'
        : 'OPPONENTS'
      : m === 'practice' || m === 'lab'
        ? 'TRAINING'
        : 'CPU';
  $('teamHelp').hidden = s.players.length !== 4;
  $('playerNum').textContent = String(id + 1).padStart(2, '0');
  $('playerType').textContent = TYPES[s.players[id].type].name.toUpperCase();
  $('matchTitle').textContent =
    m === 'ai'
      ? `1V1 VS CPU / FIRST TO ${s.target}`
      : m === 'practice'
        ? 'PRACTICE'
        : m === 'lab'
          ? 'MOVE LAB'
          : `${s.players.length === 4 ? '2V2' : '1V1'} / FIRST TO ${s.target}`;
  keys.clear();
  acc = 0;
}
function localOptions() {
  return {
    ...opts(),
    types: [account?.progress?.type || $('type').value, 'balanced'],
    careerModifiers: account?.progress ? buildModifiers(account.progress) : null,
  };
}
function startLocal(practice = false) {
  enableAudio();
  leaveRoom();
  setMap($('map').value);
  setMode(
    practice ? 'practice' : 'ai',
    createGame({ ...localOptions(), practice, seed: Date.now() >>> 0 }),
  );
}
function goMenu() {
  soloCurrent = null;
  soloDrill = null;
  soloReward = null;
  renderer.markers = [];
  $('careerHud').hidden = true;
  $('introSkip').hidden = true;
  $('queueBanner').hidden = true;
  leaveRoom();
  setMap($('map').value);
  setMode('menu', createGame({ practice: true }));
  $('net').textContent = 'OFFLINE';
  navigate('home');
}
function input() {
  if (
    !modal.hidden ||
    document.activeElement?.tagName === 'INPUT' ||
    document.activeElement?.tagName === 'SELECT'
  )
    return blankInput();
  let k = settings.keys,
    has = (a) => keys.has(k[a]);
  let i = blankInput();
  i.x = Number(has('right')) - Number(has('left'));
  i.z = Number(has('down')) - Number(has('up'));
  i.sprint = has('sprint') || keys.has('ShiftRight');
  i.walk = has('walk') || keys.has('AltRight');
  i.shoot = has('shoot');
  i.stance = has('stance');
  i.steal = has('steal');
  i.block = has('block');
  i.boost = has('boost');
  i.pass = has('pass') ? 'normal' : has('bouncePass') ? 'bounce' : has('lobPass') ? 'lob' : '';
  i.screen = has('screen');
  i.move = labTicks > 0 ? labPulse : Object.keys(MOVES).find(has) || '';
  try {
    let pad = Array.from(navigator.getGamepads?.() || []).find(
      (p) => p?.connected && p.mapping === 'standard',
    );
    if (pad) {
      let dead = (v) => (Math.abs(v) < 0.17 ? 0 : (Math.sign(v) * (Math.abs(v) - 0.17)) / 0.83),
        b = (n) => !!pad.buttons[n]?.pressed;
      i.x = i.x || dead(pad.axes[0] || 0);
      i.z = i.z || dead(pad.axes[1] || 0);
      i.sprint ||= b(7);
      i.shoot ||= b(2);
      i.stance ||= b(6);
      i.steal ||= b(1);
      i.block ||= b(0);
      i.move ||= b(5) ? 'cross' : b(4) ? 'spin' : b(3) ? 'step' : '';
    }
  } catch {}
  return i;
}
function send(m) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m));
}
function closeSocket() {
  clearTimeout(reconnectTimer);
  reconnecting = false;
  let old = socket;
  socket = null;
  connecting = null;
  if (old) {
    old.onclose = null;
    old.close();
  }
}
function leaveRoom() {
  quickSearch = null;
  quickMatch = false;
  soloPending = null;
  $('queueBanner').hidden = true;
  if (session) send({ type: 'leave' });
  session = null;
  room = null;
  closeSocket();
}
function connect() {
  if (offline) return Promise.reject(Error('Online play requires the hosted game website.'));
  if (socket?.readyState === WebSocket.OPEN) return Promise.resolve();
  if (connecting) return connecting;
  connecting = new Promise((resolve, reject) => {
    let ws = (socket = new WebSocket(
      `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`,
    ));
    let timeout = setTimeout(() => {
      if (socket === ws) {
        connecting = null;
        ws.close();
      }
      reject(Error('Connection timed out.'));
    }, 5000);
    ws.onopen = () => {
      clearTimeout(timeout);
      if (socket !== ws) {
        ws.close();
        reject(Error('Search canceled.'));
        return;
      }
      connecting = null;
      if (authToken) ws.send(JSON.stringify({ type: 'auth', token: authToken }));
      $('net').textContent = 'CONNECTED';
      resolve();
    };
    ws.onerror = () => {
      clearTimeout(timeout);
      if (socket === ws) connecting = null;
      reject(Error('Unable to connect to the game server.'));
    };
    ws.onmessage = (e) => {
      if (socket !== ws) return;
      try {
        onMessage(JSON.parse(e.data));
      } catch (err) {
        console.error(err);
      }
    };
    ws.onclose = () => {
      clearTimeout(timeout);
      if (socket !== ws) return;
      connecting = null;
      socket = null;
      $('net').textContent = 'DISCONNECTED';
      reject(Error('Connection closed.'));
      if (quickSearch) {
        failQuickSearch('Connection lost while searching. Please try again.');
        return;
      }
      if (soloCurrent || soloPending) {
        goMenu();
        showToast('Solo session disconnected. Unfinished progress was not awarded.');
        return;
      }
      if (session) {
        reconnecting = true;
        showToast('Connection lost. Reconnecting…');
        reconnectTimer = setTimeout(resume, 1200);
      }
    };
  });
  return connecting;
}
async function resume() {
  if (!session) return;
  try {
    await connect();
    send({ type: 'resume', code: session.code, token: session.token });
  } catch {
    if (session) reconnectTimer = setTimeout(resume, 2200);
  }
}
function onMessage(m) {
  if (m.type === 'authenticated') {
    if (quickSearch && !quickSearch.sent) {
      quickSearch.sent = true;
      quickSearch.phase = 'Waiting for ranked players';
      updateQuickSearch();
      send({ type: 'ranked', teamSize: quickSearch.size, partner: quickSearch.partner });
    } else if (soloPending) {
      send({ type: 'solo', ...soloPending });
    }
    return;
  }
  if (m.type === 'queue') {
    if (quickSearch) {
      quickSearch.found = m.found;
      quickSearch.needed = m.needed;
      updateQuickSearch();
    }
    return;
  }
  if (m.type === 'joined') {
    session = { id: m.id, token: m.token, code: m.code, quick: !!m.quick };
    local = m.id;
    reconnecting = false;
    clearTimeout(reconnectTimer);
    rankedReward = null;
    return;
  }
  if (m.type === 'room') {
    room = m;
    if (m.solo || soloCurrent || soloPending) return;
    if (quickSearch) {
      if (!m.running) {
        quickSearch.phase = 'Waiting for ranked players';
        updateQuickSearch();
      }
      return;
    }
    if (
      mode === 'online' &&
      m.running &&
      state.phase !== 'over' &&
      m.slots.some((s) => !s?.connected)
    )
      $('net').textContent = 'PLAYER RECONNECTING';
    return;
  }
  if (m.type === 'start') {
    quickSearch = null;
    $('queueBanner').hidden = true;
    quickMatch = !!m.quick;
    soloCurrent = m.solo || null;
    soloPending = null;
    soloReward = null;
    soloDrill = null;
    setMap(m.map);
    setMode('online', m.state, session?.id || 0);
    $('net').textContent = 'ONLINE';
    rankedMatch = !!m.ranked;
    rankedReward = null;
    rankedSize = m.teamSize || 1;
    for (let i = 0; i < 4; i++) style[i] = m.styles?.[i] || {};
    renderer.markers = [];
    if (soloCurrent?.kind === 'training' && soloCurrent.index === 'agility')
      renderer.markers = CONES.map(([x, z], i) => ({ x, z, active: i === 0, done: false }));
    $('matchTitle').textContent = soloCurrent
      ? soloCurrent.kind === 'story'
        ? 'STORY / ' + CHAPTERS[soloCurrent.index].name.toUpperCase()
        : DRILLS[soloCurrent.index].name.toUpperCase()
      : `RANKED ${rankedSize}V${rankedSize} / FIRST TO 11`;
    return;
  }
  if (m.type === 'solo-result') {
    soloReward = m;
    account = m.profile;
    updateHome();
    showSoloResult();
    return;
  }
  if (m.type === 'reward') {
    rankedReward = m;
    account = m.profile;
    updateHome();
    if (mode === 'online' && state.phase === 'over') {
      resultShown = false;
      showResults();
    }
    return;
  }
  if (m.type === 'state') {
    state = m.state;
    if (m.drill) soloDrill = m.drill;
    if (mode === 'online' && session && state.phase === 'over') showResults();
    return;
  }
  if (m.type === 'ended') {
    if (mode === 'online' && rankedMatch && rankedReward?.forfeit) {
      state.phase = 'over';
      state.winner = rankedReward.win ? teamOf(local) : 1 - teamOf(local);
      resultShown = false;
      showResults();
      return;
    }
    goMenu();
    showQuickEnd(m.reason);
    return;
  }
  if (m.type === 'pong') {
    ping = Math.max(0, Math.round(performance.now() - m.t));
    if (!room?.running || room.slots.every((s) => s?.connected))
      $('net').textContent = `${ping} MS / ONLINE`;
    return;
  }
  if (m.type === 'error') {
    if (quickSearch) {
      if (m.message === 'Account session expired') {
        authToken = '';
        account = null;
        try {
          localStorage.removeItem('sh-account-token');
        } catch {}
        updateHome();
        leaveRoom();
        openAccount(true, 'Your session expired. Sign in again to play ranked.');
        return;
      }
      failQuickSearch(m.message);
      return;
    }
    if (soloPending) {
      goMenu();
      showToast(m.message);
      return;
    }
    showToast(m.message);
    if (reconnecting || m.message.includes('expired')) {
      goMenu();
      openOnline();
    }
  }
}
async function onlineAction(type, extra = {}) {
  enableAudio();
  try {
    await connect();
    send({ type, ...opts(), ...extra });
  } catch (e) {
    showToast(e.message);
  }
}
function showQuickEnd(reason) {
  showModal(
    'quick-end',
    `<div class="eyebrow">ONLINE / RANKED</div><h2>FIND ANOTHER MATCH</h2><p role="status">${esc(reason)}</p><button id="retryQuick" class="primary">PLAY RANKED ${rankedSize}V${rankedSize}</button><button id="quickBack" class="mode">MAIN MENU</button>`,
  );
  $('retryQuick').onclick = () => startQuickplay(rankedSize);
  $('quickBack').onclick = goMenu;
}
function failQuickSearch(reason) {
  goMenu();
  showQuickEnd(reason);
}
function cancelQuickSearch() {
  goMenu();
  openOnline();
}
function updateQuickSearch() {
  if (!quickSearch) return;
  let seconds = Math.floor((performance.now() - quickSearch.started) / 1000),
    clock =
      String(Math.floor(seconds / 60)).padStart(2, '0') +
      ':' +
      String(seconds % 60).padStart(2, '0'),
    found = `${quickSearch.found || 1}/${quickSearch.needed} eligible players`;
  if ($('searchClock')) {
    $('searchClock').textContent = clock;
    $('searchStatus').textContent = quickSearch.phase;
    $('searchFound').textContent = found;
    $('searchHint').textContent =
      seconds >= 20
        ? 'No full match yet. The rating and build search widens while you wait. Repeated opponents are limited.'
        : 'The match starts automatically once enough eligible real players join.';
  }
  if (!$('queueBanner').hidden)
    $('queueText').textContent =
      `RANKED ${quickSearch.size}V${quickSearch.size} · ${found} · ${clock}`;
}
function showSearch() {
  let q = quickSearch;
  if (!q) return;
  let rank = q.size === 2 ? account.team : account;
  showModal(
    'quick-search',
    `<div class="eyebrow">ONLINE / RANKED ${q.size}V${q.size}</div><div class="search-visual" aria-hidden="true"><div class="search-ring"></div><span>${q.size}V${q.size}</span></div><h2>SEARCHING FOR PLAYERS</h2><div class="search-info" role="status"><span id="searchStatus">Connecting…</span><strong id="searchClock">00:00</strong></div><p id="searchFound"></p><p id="searchHint"></p><p class="note">${esc(rank.division)} · ${rank.rp} RP · ${account.ovr} OVR · Real opponents only${q.partner ? ` · Teammate: ${esc(q.partner)} (mutual request required)` : ''}</p><button id="queuePractice" class="primary">PRACTICE WHILE WAITING</button><button id="queueProfile" class="ghost">VIEW PROFILE</button><div id="queueProfileInfo" hidden></div><button id="cancelQuick" class="mode">CANCEL SEARCH</button>`,
  );
  $('cancelQuick').onclick = cancelQuickSearch;
  $('queuePractice').onclick = () => {
    setMap('arena');
    setMode('practice', createGame({ ...localOptions(), practice: true }));
    $('queueBanner').hidden = false;
    updateQuickSearch();
  };
  $('queueProfile').onclick = () => {
    let el = $('queueProfileInfo');
    el.hidden = !el.hidden;
    el.textContent = `${account.name} · ${account.ovr} OVR · ${account.hc} HC · ${account.progress.xp} XP · ${rank.wins} W / ${rank.losses} L`;
  };
  updateQuickSearch();
}
async function startQuickplay(size = rankedSize) {
  rankedSize = size === 2 ? 2 : typeof size === 'number' ? 1 : rankedSize;
  if (offline) {
    openOnline();
    return;
  }
  if (quickSearch) return;
  if (!account && authToken) {
    try {
      await restoreAccount();
    } catch (e) {
      showQuickEnd(e.message);
      return;
    }
  }
  if (!account || !authToken) {
    openAccount(true);
    return;
  }
  if (quickSearch) return;
  if (mode !== 'menu') goMenu();
  else leaveRoom();
  enableAudio();
  let search = (quickSearch = {
    started: performance.now(),
    phase: 'Connecting to ranked matchmaking',
    sent: false,
    size: rankedSize,
    partner: rankedSize === 2 ? preferredPartner : '',
    found: 1,
    needed: rankedSize * 2,
  });
  showSearch();
  try {
    await connect();
  } catch (e) {
    if (quickSearch === search) failQuickSearch(e.message);
  }
}
function openOnline() {
  if (offline) {
    showModal(
      'online',
      `<h2>RANKED ONLINE</h2><p>Open the hosted website to play against real opponents and save your progress.</p><button id="hostedLink" class="primary">OPEN ONLINE WEBSITE</button>`,
    );
    $('hostedLink').onclick = () => (location.href = 'https://street-hoops.onrender.com');
    return;
  }
  showModal(
    'online',
    `<div class="eyebrow">MULTIPLAYER / COMPETITIVE</div><h2>RANKED ARENA.</h2><p>${account ? esc(account.name) + ' · ' + account.ovr + ' OVR · ' + account.hc + ' HC' : 'Sign in once to compete and save your progress.'}</p><div class="career-grid two"><article class="career-feature"><span class="career-overline">SOLO DUEL</span><h3>RANKED 1V1</h3><p>${account ? esc(account.division) + ' · ' + account.rp + ' RP' : 'Placement matches'}</p><button class="primary" id="rankedQueue">PLAY 1V1</button></article><article class="career-feature"><span class="career-overline">TEAM BATTLE</span><h3>RANKED 2V2</h3><p>${account ? esc(account.team.division) + ' · ' + account.team.rp + ' RP' : 'Independent team rank'}</p><label>OPTIONAL TEAMMATE USERNAME<input id="teammateName" maxlength="24" placeholder="Leave empty for solo queue" value="${esc(preferredPartner)}"></label><button class="primary" id="rankedTeam">PLAY 2V2</button><button class="ghost" id="teamInvite">COPY TEAM INVITE LINK</button></article></div><p class="note">Only real players. Automatic teammate assignment in 2v2. B pass · N bounce pass · M lob · Y screen.</p><button class="ghost" id="onlineAccount">${account ? 'ACCOUNT' : 'SIGN IN / CREATE ACCOUNT'}</button><button class="ghost" id="leaderBtn">1V1 LEADERBOARD</button><button class="ghost" id="teamLeaderBtn">2V2 LEADERBOARD</button><button class="ghost" id="historyBtn">HISTORY</button>`,
  );
  $('rankedQueue').onclick = () => startQuickplay(1);
  $('rankedTeam').onclick = () => {
    preferredPartner = $('teammateName').value.trim().toLowerCase();
    startQuickplay(2);
  };
  $('teamInvite').onclick = async () => {
    if (!account) {
      afterAuth = openOnline;
      openAccount();
      return;
    }
    let u = new URL(location.href);
    u.searchParams.set('team', account.name);
    try {
      await navigator.clipboard.writeText(u.href);
      showToast('Invite copied. Enter your friend’s username and press PLAY 2V2.');
    } catch {
      let input = $('teammateName');
      input.value = preferredPartner;
      showToast('Share this invite URL: ' + u.href);
    }
  };
  $('onlineAccount').onclick = () => openAccount();
  $('leaderBtn').onclick = () => openLeaderboard(1);
  $('teamLeaderBtn').onclick = () => openLeaderboard(2);
  $('historyBtn').onclick = openHistory;
}
function showResults() {
  if (soloCurrent) {
    if (soloReward && !resultShown) showSoloResult();
    return;
  }
  if (resultShown) return;
  resultShown = true;
  let p = state.players[local],
    team = teamOf(local),
    s = p.stats,
    rank = rankedSize === 2 ? account?.team : account;
  showModal(
    'results',
    `<div class="eyebrow">${rankedMatch && mode === 'online' ? 'RANKED ' + rankedSize + 'V' + rankedSize : 'MATCH COMPLETE'}</div><h2>${state.winner === team ? 'VICTORY' : 'DEFEAT'}</h2><div class="result">${state.score[team]} : ${state.score[1 - team]}</div><div class="career-metrics totals">${[
      ['FG', s.made + '/' + s.shots],
      ['STEALS', s.steals],
      ['BLOCKS', s.blocks],
      ['ASSISTS', s.assists || 0],
      ['PASSES', s.passes || 0],
    ]
      .map(([k, v]) => `<div><span>${k}</span><strong>${v}</strong></div>`)
      .join(
        '',
      )}</div>${mode === 'online' && rankedMatch ? `<div class="career-metrics"><div><span>RANK POINTS</span><strong>${rankedReward ? (rankedReward.delta >= 0 ? '+' : '') + rankedReward.delta : '—'}</strong></div><div><span>HOOPS COINS</span><strong>${rankedReward ? '+' + rankedReward.coins : '—'}</strong></div></div><p>${rankedReward ? esc(rankedReward.division) + ' · ' + (rank?.rp || 0) + ' RP · ' + esc(rankedReward.bonuses.join(', ')) + (rankedReward.eligible ? '' : ' · Result not reward eligible') : 'Awaiting server result'}</p>` : ''}<button id="rematch" class="primary">${mode === 'online' ? 'FIND NEXT RANKED MATCH' : 'REMATCH'}</button><button id="backMenu" class="mode">MAIN MENU</button>`,
  );
  $('rematch').onclick = () => (mode === 'online' ? startQuickplay(rankedSize) : startLocal(false));
  $('backMenu').onclick = goMenu;
}
function persist() {
  try {
    localStorage.setItem('sh-settings', JSON.stringify(settings));
  } catch {}
}
function openSettings() {
  showModal(
    'settings',
    `<h2>SETTINGS</h2><label>GRAPHICS QUALITY</label><select id="quality"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="ultra">Ultra</option></select><label>ADAPTIVE RESOLUTION</label><select id="adaptive"><option value="on">Enabled</option><option value="off">Disabled</option></select><label>PERFORMANCE OVERLAY</label><select id="diagnostics"><option value="on">Show</option><option value="off">Hide</option></select><label>MENU MOTION</label><select id="reducedMotion"><option value="off">Normal</option><option value="on">Reduced</option></select><button id="copyDiagnostics" class="mode">COPY PERFORMANCE REPORT</button><button id="forceFallback" class="mode">USE SOFTWARE RENDERER</button><label>GAMEPLAY AUDIO</label><input id="volume" type="range" min="0" max="100" value="${Math.round(settings.volume * 100)}"><label>WIN BY TWO</label><select id="winByTwo"><option value="yes">Enabled</option><option value="no">Disabled</option></select><p>Hold Space to charge a shot; release when the marker reaches the green zone. Use dribble moves to create space; sprint drains stamina. Hold C to defend and use G to contest shots.</p><p class="note">Standard gamepads: left stick move, RT sprint, LT defend, X/Square shoot, A/Cross block, B/Circle steal, RB crossover, LB spin, Y/Triangle step-back. Controller navigation is not yet supported.</p><button id="rebind" class="mode">CUSTOMIZE CONTROLS</button><button id="doneSettings" class="primary">DONE</button>`,
  );
  $('quality').value = settings.quality;
  for (let key of ['adaptive', 'diagnostics', 'reducedMotion']) {
    $(key).value = settings[key] ? 'on' : 'off';
    $(key).onchange = () => {
      settings[key] = $(key).value === 'on';
      persist();
      updateDiagnostics();
    };
  }
  $('copyDiagnostics').onclick = copyReport;
  $('forceFallback').onclick = () => {
    fallbackRenderer('Manually selected');
    openSettings();
  };
  $('winByTwo').value = settings.winByTwo ? 'yes' : 'no';
  $('winByTwo').onchange = () => {
    settings.winByTwo = $('winByTwo').value === 'yes';
    persist();
  };
  $('quality').onchange = () => {
    settings.quality = $('quality').value;
    renderer.quality = settings.quality;
    renderer.adaptiveScale = 1;
    persist();
  };
  $('volume').oninput = () => {
    settings.volume = Number($('volume').value) / 100;
    persist();
  };
  $('rebind').onclick = bindings;
  $('doneSettings').onclick = hideModal;
}
function bindings() {
  showModal(
    'bindings',
    `<h2>CONTROLS</h2><p>Select an action, then press a new keyboard key.</p><table>${Object.entries(
      settings.keys,
    )
      .map(
        ([k, v]) =>
          `<tr><td>${k.toUpperCase()}</td><td><button class="ghost" data-key="${k}">${v.replace(/^Key/, '')}</button></td></tr>`,
      )
      .join('')}</table><button id="bindingBack" class="primary">BACK</button>`,
  );
  content.querySelectorAll('[data-key]').forEach(
    (b) =>
      (b.onclick = () => {
        b.textContent = 'PRESS KEY';
        pendingBind = b.dataset.key;
      }),
  );
  $('bindingBack').onclick = () => {
    pendingBind = null;
    openSettings();
  };
}
let pendingBind = null;
$('careerBtn').onclick = showStory;
$('labBtn').onclick = startLab;
$('appearanceBtn').onclick = openAppearance;
$('storeBtn').onclick = openStore;
$('accountBtn').onclick = openAccount;
$('quickBtn').onclick = openTraining;
$('homeCareer').onclick = showStory;
$('homeCPU').onclick = () => navigate('play');
$('homeOnline').onclick = () => startQuickplay(1);
$('playOnline').onclick = () => startQuickplay(1);
$('nav')
  .querySelectorAll('button')
  .forEach((b) => (b.onclick = () => navigate(b.dataset.nav)));
$('playAI').onclick = () => startLocal(false);
$('practiceBtn').onclick = () => startLocal(true);
$('onlineBtn').onclick = openOnline;
$('settingsBtn').onclick = () => {
  if (modalKind !== 'solo-result') openSettings();
};
$('map').onchange = () => setMap($('map').value);
$('exitBtn').onclick = goMenu;
$('closeModal').onclick = () => {
  pendingBind = null;
  if (quickSearch && modalKind === 'quick-search') cancelQuickSearch();
  else if (['solo-result', 'connecting'].includes(modalKind)) goMenu();
  else hideModal();
};
$('introSkip').onclick = () => send({ type: 'skip-intro' });
$('cancelQueue').onclick = cancelQuickSearch;
$('queueDetails').onclick = showSearch;
window.addEventListener('keydown', (e) => {
  if (pendingBind) {
    e.preventDefault();
    settings.keys[pendingBind] = e.code;
    pendingBind = null;
    persist();
    bindings();
    return;
  }
  if (e.code === 'Escape') {
    if (!modal.hidden) {
      if (quickSearch && modalKind === 'quick-search') cancelQuickSearch();
      else if (['solo-result', 'connecting'].includes(modalKind)) goMenu();
      else hideModal();
    } else if (mode !== 'menu') openSettings();
    return;
  }
  if (Object.values(settings.keys).includes(e.code) || e.code === 'ShiftRight') {
    if (!['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      keys.add(e.code);
      enableAudio();
    }
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => keys.clear());
bindCanvas();
function bindCanvas() {
  canvas.addEventListener('pointerdown', (e) => {
    if (mode === 'menu') return;
    drag = e.clientX;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (drag !== null) {
      renderer.yaw = Math.max(-0.8, Math.min(0.8, renderer.yaw + (e.clientX - drag) * 0.004));
      drag = e.clientX;
    }
  });
  canvas.addEventListener('pointerup', () => (drag = null));
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    fallbackRenderer('WebGL context lost');
  });
}
function renderHud() {
  let p = state.players[local];
  $('introSkip').hidden = state.phase !== 'intro';
  $('score0').textContent = state.score[0];
  $('score1').textContent = state.score[1];
  $('shotclock').textContent = state.practice ? '∞' : Math.ceil(state.clock);
  $('shotclock').classList.toggle('danger', state.clock < 5 && !state.practice);
  $('notice').hidden = state.eventT <= 0;
  $('notice').textContent = state.event;
  $('notice').classList.toggle(
    'green',
    state.event.includes('GREEN') || state.event.includes('BUCKET'),
  );
  $('stamina').style.width = `${p.stamina}%`;
  $('staminaText').textContent = Math.round(p.stamina);
  $('takeover').style.width = `${p.takeover}%`;
  $('takeText').textContent =
    p.boostT > 0
      ? Math.ceil(p.boostT) + 's ACTIVE'
      : p.takeover >= 100
        ? 'T / READY'
        : Math.round(p.takeover) + '%';
  if (p.boostT > 0) $('takeover').style.width = (p.boostT / 12) * 100 + '%';
  $('possession').textContent =
    state.ball.owner === local
      ? 'YOUR BALL'
      : state.ball.owner < 0
        ? 'LOOSE BALL'
        : teamOf(state.ball.owner) === teamOf(local)
          ? 'TEAM BALL · GET OPEN'
          : 'DEFEND THE BASKET';
  $('shotUI').hidden = !p.charging;
  let width = Math.min(100, (p.charge / 1.3) * 100);
  $('meterFill').style.width = width + '%';
  $('meterMarker').style.left = width + '%';
  $('meterPercent').textContent = Math.round(p.charge * 100) + '%';
  if (state.eventId !== lastEvent) {
    lastEvent = state.eventId;
    if (state.event.includes('GREEN')) sound('green');
    else if (state.event.includes('PASS') || state.event === 'INTERCEPTED') sound('bounce');
    else if (state.event.includes('BUCKET')) sound('score');
    else if (state.event === 'STEAL' || state.event === 'BLOCKED') sound('steal');
  }
  let owner = state.players[state.ball.owner];
  let bounce = owner && state.ball.y < 0.21 && owner.action !== 'fake';
  if (bounce && !lastBounce) sound('bounce');
  lastBounce = !!bounce;
  if (mode === 'lab') updateLab();
  updateSoloHud();
  if (state.phase === 'over') showResults();
}
function smoothOnline() {
  let now = performance.now(),
    dt = Math.max(0, Math.min(0.1, (now - (smoothOnline.last || now - 16.7)) / 1000));
  smoothOnline.last = now;
  if (
    !viewState ||
    viewState.players.length !== state.players.length ||
    Math.abs(viewState.tick - state.tick) > 120 ||
    state.phase !== viewState.phase ||
    state.possession !== viewState.possession
  ) {
    viewState = structuredClone(state);
    return viewState;
  }
  let v = viewState;
  for (let i = 0; i < state.players.length; i++) {
    let p = state.players[i],
      q = v.players[i],
      k = 1 - Math.exp(-dt * (i === local ? 44 : 22));
    for (let c of ['x', 'z', 'vx', 'vz']) q[c] += (p[c] - q[c]) * k;
    let delta = Math.atan2(Math.sin(p.dir - q.dir), Math.cos(p.dir - q.dir));
    q.dir += delta * k;
    for (let c of Object.keys(p))
      if (
        ![
          'x',
          'z',
          'vx',
          'vz',
          'dir',
          'foot',
          'gait',
          'dribblePhase',
          'gaitSpeed',
          'brake',
          'slide',
          'leanX',
          'leanZ',
          'gatherLift',
        ].includes(c)
      )
        q[c] = p[c];
    blendMotion(q, p, k);
  }
  for (let c of ['x', 'y', 'z'])
    v.ball[c] += (state.ball[c] - v.ball[c]) * (1 - Math.exp(-dt * 37));
  for (let c of ['owner', 'shooter', 'spin']) v.ball[c] = state.ball[c];
  v.tick = state.tick;
  v.time = state.time;
  return v;
}
function loop(now) {
  if (quickSearch) updateQuickSearch();
  if (mode === 'online' && state.phase === 'intro')
    renderer.preview = { angle: Math.PI * 0.2 + state.time * 0.25, zoom: 5.7 };
  else if (mode === 'online' && renderer.preview) renderer.preview = null;
  let raw = Math.max(0, (now - last) / 1000),
    dt = Math.min(0.5, raw);
  last = now;
  perfWindow += raw;
  perfFrames++;
  if (mode === 'menu') {
    state.time += dt;
    state.players[0].dir =
      (renderer.preview ? 0 : Math.PI) +
      (settings.reducedMotion ? 0 : 0.15 * Math.sin(state.time * 0.35));
    state.players[0].dribblePhase = (state.players[0].dribblePhase + dt * 1.7) % 1;
    let p = state.players[0],
      v = heldBall(p),
      [x, z] = localToWorld(p, v[0], v[2]);
    state.ball.x = x;
    state.ball.z = z;
    state.ball.y = v[1];
  } else if (mode === 'online') {
    if (now - lastInputSent > 1000 / 30) {
      lastInputSent = now;
      send({ type: 'input', input: input() });
    }
  } else if (modal.hidden) {
    let budget = frameBudget(acc, raw);
    acc = budget.acc;
    diag.dropped += budget.dropped;
    let i = input();
    for (let n = 0; n < budget.ticks; n++) {
      step(state, [i, mode === 'ai' ? aiInput(state, 1, $('difficulty').value) : blankInput()]);
      if (labTicks > 0) labTicks--;
    }
  } else acc = 0;
  if (
    mode !== 'menu' &&
    mode !== 'neighborhood' &&
    (now - lastHud >= 33 || state.players[local]?.charging)
  ) {
    lastHud = now;
    renderHud();
  }
  if (session && now - lastPing > 1500) {
    lastPing = now;
    send({ type: 'ping', t: performance.now() });
  }
  let cap = mode === 'menu' ? 30 : 60,
    interval = 1000 / cap;
  if (!lastDraw || now - lastDraw >= interval - 1) {
    lastDraw = now - lastDraw > interval * 2 ? now : Math.min(now, lastDraw + interval);
    drawFrames++;
    let t = performance.now();
    try {
      renderer.render(mode === 'online' ? smoothOnline() : state, local, style);
    } catch (e) {
      diag.errors.push(String(e.message).slice(0, 200));
      diag.errors = diag.errors.slice(-5);
      if (!renderer.software) fallbackRenderer(e.message);
    }
    diag.renderMs = diag.renderMs * 0.9 + (performance.now() - t) * 0.1;
    frameCount++;
  }
  if (perfWindow >= 1) {
    diag.rafFps = Math.round(perfFrames / perfWindow);
    diag.fps = Math.round(drawFrames / perfWindow);
    diag.ms = (1000 * perfWindow) / Math.max(1, drawFrames);
    perfFrames = 0;
    drawFrames = 0;
    perfWindow = 0;
    if (settings.adaptive && mode !== 'menu' && modal.hidden) {
      if (diag.fps < 48) {
        slowWindows++;
        fastWindows = 0;
      } else if (diag.fps >= 57) {
        fastWindows++;
        slowWindows = 0;
      }
      if (slowWindows >= 2) {
        renderer.adaptiveScale = Math.max(0.5, (renderer.adaptiveScale || 1) * 0.86);
        slowWindows = 0;
      }
      if (fastWindows >= 5) {
        renderer.adaptiveScale = Math.min(1, (renderer.adaptiveScale || 1) * 1.08);
        fastWindows = 0;
      }
    } else if (!settings.adaptive) renderer.adaptiveScale = 1;
    updateDiagnostics();
  }
  requestAnimationFrame(loop);
}
function startLab() {
  enableAudio();
  leaveRoom();
  setMap($('map').value);
  setMode('lab', createGame({ ...localOptions(), practice: true }));
  let panel = $('labPanel');
  panel.innerHTML =
    '<h3>MOVE LAB</h3><div id="labCurrent"></div><p>Click a move or use its key. Chain moves during their cancel windows.</p><div class="moves"></div><button id="labReset" class="mode">RESET TO CHECK BALL</button>';
  for (let [k, m] of Object.entries(MOVES)) {
    let btn = document.createElement('button');
    btn.className = 'ghost';
    btn.textContent = m.label + ' / ' + settings.keys[k].replace(/^Key|^Digit/g, '');
    btn.onclick = () => {
      labPulse = k;
      labTicks = 6;
      btn.blur();
    };
    panel.querySelector('.moves').append(btn);
  }
  $('labReset').onclick = () => {
    state = createGame({ ...localOptions(), practice: true });
  };
  updateLab();
}
function updateLab() {
  let p = state.players[0],
    m = MOVES[p.action];
  $('labCurrent').textContent =
    (m?.label || p.action.toUpperCase()) +
    '  ·  ' +
    (m ? Math.round(movePhase(p) * 100) + '%' : '') +
    '  ·  HAND ' +
    (p.hand > 0 ? 'R' : 'L') +
    '  ·  COMBO ' +
    (p.comboT > 0 ? p.combo : 0);
}
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
// Story, training and player identity are account-backed. Offline practice earns no online XP.
function requireAccount(next) {
  if (offline) {
    showModal(
      'account',
      '<h2>ONLINE PROFILE REQUIRED</h2><p>Use the hosted website to save story, training and shared player progression. Offline practice is available without signing in.</p><button id="freePractice" class="primary">FREE PRACTICE</button>',
    );
    $('freePractice').onclick = () => startLocal(true);
    return false;
  }
  if (!account) {
    afterAuth = next;
    openAccount();
    return false;
  }
  return true;
}
function showStory() {
  if (!requireAccount(showStory)) return;
  let g = account.progress;
  showModal(
    'story',
    `<div class="eyebrow">STORY / ROAD TO LEGEND</div><h2>YOUR STORY.</h2><p>${g.cleared.length}/5 chapters completed · ${account.ovr} OVR</p><div class="career-grid two">${CHAPTERS.map((c, i) => `<article class="career-feature"><div class="career-overline">CHAPTER 0${i + 1} · ${c.teamSize}V${c.teamSize}</div><h3>${c.name}</h3><p>${esc(c.coach)} · ${esc(c.rival)}</p><button class="${g.chapter === i ? 'primary' : 'mode'}" data-chapter="${i}" ${i > g.chapter ? 'disabled' : ''}>${i > g.chapter ? 'LOCKED' : g.cleared.includes(i) ? 'REPLAY' : 'CONTINUE'}</button></article>`).join('')}</div>`,
  );
  content
    .querySelectorAll('[data-chapter]')
    .forEach((b) => (b.onclick = () => storyChapter(Number(b.dataset.chapter))));
}
function storyChapter(index) {
  let c = CHAPTERS[index],
    g = account.progress;
  showModal(
    'story',
    `<div class="eyebrow">CHAPTER 0${index + 1} / ${c.name.toUpperCase()}</div><h2>${esc(c.name)}</h2><div class="story-scene"><span>COURT: ${THEMES[c.map].name.toUpperCase()}</span><p>${esc(c.intro)}</p></div><p><strong>${esc(c.coach)}:</strong> “Make every possession count.”</p><p>First to 11 · ${c.teamSize === 2 ? 'You and AI teammate Sol versus two AI rivals' : 'You versus ' + esc(c.rival)}. Your approach changes possession rules: patient play alternates after baskets; challenge play rewards the scoring team with the ball.</p>${g.cleared.includes(index) ? '<button id="replayStory" class="primary">REPLAY MATCH</button>' : c.choices.map(([id, text]) => `<button class="mode" data-choice="${id}">${esc(text)}</button>`).join('')}<button id="storyBack" class="ghost">← CHAPTERS</button>`,
  );
  $('storyBack').onclick = showStory;
  if ($('replayStory')) $('replayStory').onclick = () => launchSolo('story', index);
  content.querySelectorAll('[data-choice]').forEach(
    (b) =>
      (b.onclick = async () => {
        b.disabled = true;
        try {
          account = await api('story/choice', { index, choice: b.dataset.choice });
          updateHome();
          launchSolo('story', index);
        } catch (e) {
          showToast(e.message);
          b.disabled = false;
        }
      }),
  );
}
function openTraining() {
  let g = account?.progress,
    r = g ? recommendation(g) : null;
  showModal(
    'training',
    `<div class="eyebrow">TRAINING CENTER / DEVELOP YOUR BUILD</div><h2>PUT IN THE WORK.</h2>${r ? `<article class="career-feature"><div class="career-overline">COACH RECOMMENDATION</div><h3>${r[0]}</h3><p>${r[2]}</p><button class="primary" id="coachDrill">START RECOMMENDED DRILL</button></article>` : '<p>Sign in to earn XP from server-validated drills.</p>'}<div class="career-grid two">${Object.entries(
      DRILLS,
    )
      .map(
        ([id, d]) =>
          `<article class="career-feature"><h3>${d.name}</h3><p>${d.desc}</p><small>${g?.drills[id] ? 'BEST: ' + g.drills[id].grade : 'NO RECORD'}</small><button class="mode" data-drill="${id}">START DRILL</button></article>`,
      )
      .join(
        '',
      )}</div><button class="primary" id="freePractice">FREE PRACTICE</button><button class="mode" id="trainLab">MOVE LAB</button><button class="mode" id="trainCPU">PLAY VS CPU</button><button class="ghost" id="courtSettings">COURT & RULES</button>`,
  );
  content
    .querySelectorAll('[data-drill]')
    .forEach((b) => (b.onclick = () => launchSolo('training', b.dataset.drill)));
  if (r) $('coachDrill').onclick = () => launchSolo('training', r[1]);
  $('freePractice').onclick = () => startLocal(true);
  $('trainLab').onclick = startLab;
  $('trainCPU').onclick = () => startLocal(false);
  $('courtSettings').onclick = () => {
    hideModal();
    navigate('play');
  };
}
async function launchSolo(kind, index) {
  if (!requireAccount(() => launchSolo(kind, index))) return;
  goMenu();
  enableAudio();
  let pending = (soloPending = { kind, index });
  showModal(
    'connecting',
    `<h2>LOADING ${kind.toUpperCase()}</h2><p>Preparing your player and the server-authoritative session.</p><button id="cancelSolo" class="mode">CANCEL</button>`,
  );
  $('cancelSolo').onclick = goMenu;
  try {
    await connect();
  } catch (e) {
    if (soloPending === pending) {
      goMenu();
      showToast(e.message);
    }
  }
}
function updateSoloHud() {
  let el = $('careerHud');
  if (!soloCurrent || soloReward) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  let r = soloDrill,
    d = DRILLS[soloCurrent.index];
  $('careerHudTitle').textContent =
    soloCurrent.kind === 'story' ? CHAPTERS[soloCurrent.index].name : d.name;
  $('careerHudDetail').textContent =
    soloCurrent.kind === 'story'
      ? 'WIN THE MATCH · FIRST TO 11'
      : r
        ? d.kind === 'shots'
          ? `${r.made}/${d.goal} makes · ${r.attempts}/${d.attempts} attempts`
          : d.kind === 'moves'
            ? `${r.moves.length}/${d.goal} moves · combo ${r.combo}`
            : d.kind === 'team'
              ? `${state.players[0].stats.passes}/${d.goal} passes · ${state.players[0].stats.assists}/1 assist`
              : `${r.cone}/${d.goal} checkpoints`
        : 'WIN AND RECORD A STEAL OR BLOCK';
  if (r && d.kind === 'cones')
    renderer.markers = CONES.map(([x, z], i) => ({ x, z, active: i === r.cone, done: i < r.cone }));
}
function showSoloResult() {
  if (!soloReward || resultShown) return;
  resultShown = true;
  $('careerHud').hidden = true;
  let r = soloReward,
    ch = r.kind === 'story' ? CHAPTERS[r.index] : null;
  showModal(
    'solo-result',
    `<div class="eyebrow">${r.kind.toUpperCase()} / SESSION COMPLETE</div><h2>${r.passed ? 'MISSION COMPLETE' : 'TRY AGAIN'}</h2><div class="result">${esc(r.summary)} · ${r.grade}</div><p>${ch ? (r.passed ? ch.after : 'Your rival takes the court today. Train and return.') : r.passed ? 'Your training paid off.' : 'Focus on technique and try again.'}</p><div class="career-metrics"><div><span>XP</span><strong>+${r.xp}</strong></div><div><span>HC</span><strong>+${r.coins}</strong></div><div><span>OVR</span><strong>${account.ovr}</strong></div></div><button id="soloNext" class="primary">${ch ? 'CHAPTERS' : 'TRAINING CENTER'}</button><button id="soloPlayer" class="mode">UPGRADE MY PLAYER</button>`,
  );
  $('soloNext').onclick = () => {
    goMenu();
    ch ? showStory() : openTraining();
  };
  $('soloPlayer').onclick = () => {
    goMenu();
    showPlayer();
  };
}
function showPlayer() {
  if (!requireAccount(showPlayer)) return;
  let g = account.progress;
  showModal(
    'player',
    `<div class="career-top"><div><div class="eyebrow">ONE PLAYER / ALL MODES</div><h2>${esc(account.name)}</h2><p>${g.xp} XP · ${g.points} skill points · ${spent(g)}/${BUILD_BUDGET} build budget</p></div><div class="ovr"><strong>${account.ovr}</strong><small>OVERALL</small></div></div><label>PLAY STYLE<select id="buildType">${ARCHETYPES.map((k) => `<option value="${k}" ${g.type === k ? 'selected' : ''}>${TYPES[k].name}</option>`).join('')}</select></label><p class="note">Training and story use your full build. Ranked uses the same build with capped attribute bonuses (up to 9.75% per modifier). Choose your strengths: the build budget prevents maxing every attribute.</p><button class="mode" id="playerLooks">EDIT APPEARANCE</button><button class="mode" id="playerShop">INVENTORY / STORE</button><div class="career-grid two attrs">${Object.entries(
      ATTRS,
    )
      .map(
        ([k, label]) =>
          `<article class="career-attr"><div><span>${label}</span><strong>${g.attributes[k]}</strong></div><div class="career-progress"><i style="width:${g.attributes[k]}%"></i></div><button class="ghost" data-up="${k}" ${g.points <= 0 || g.attributes[k] >= 99 || spent(g) >= BUILD_BUDGET ? 'disabled' : ''}>+1 ATTRIBUTE</button></article>`,
      )
      .join('')}</div>`,
  );
  $('buildType').onchange = async (e) => {
    try {
      account = await api('build', { type: e.target.value });
      updateHome();
      showPlayer();
    } catch (err) {
      showToast(err.message);
    }
  };
  $('playerLooks').onclick = openAppearance;
  $('playerShop').onclick = () => openStore();
  content.querySelectorAll('[data-up]').forEach(
    (b) =>
      (b.onclick = async () => {
        b.disabled = true;
        try {
          account = await api('upgrade', { key: b.dataset.up });
          updateHome();
          showPlayer();
        } catch (e) {
          showToast(e.message);
          b.disabled = false;
        }
      }),
  );
}
function navigate(tab) {
  if (mode === 'menu') {
    renderer.preview = tab === 'home' ? { angle: 0, zoom: 4.7, hero: true } : null;
  }
  document
    .querySelectorAll('[data-screen]')
    .forEach((el) => (el.hidden = el.dataset.screen !== tab));
  $('nav')
    .querySelectorAll('button')
    .forEach((b) => b.classList.toggle('active', b.dataset.nav === tab));
  if (tab === 'story') {
    navigate('home');
    showStory();
  }
  if (tab === 'training') {
    navigate('home');
    openTraining();
  }
  if (tab === 'online') {
    navigate('home');
    openOnline();
  }
  if (tab === 'player') {
    navigate('home');
    showPlayer();
  }
  if (tab === 'store') {
    navigate('home');
    openStore();
  }
  if (tab === 'settings') {
    navigate('home');
    openSettings();
  }
}
function updateHome() {
  if (!$('homeRank')) return;
  $('homeRank').textContent = account ? account.division : 'UNRANKED';
  $('homePoints').textContent = account
    ? account.rp + ' RP · ' + account.ovr + ' OVR'
    : 'Sign in to compete';
  $('homeCoins').textContent = account ? account.hc.toLocaleString() + ' HC' : '0 HC';
  $('accountBtn').textContent = account ? account.name.toUpperCase() : 'SIGN IN';
  if (mode === 'menu' && !['appearance', 'store-preview'].includes(modalKind))
    style[0] = account?.style || localAppearance;
}
async function api(route, body) {
  if (offline) throw Error('Open the hosted game website to use online accounts.');
  let res;
  try {
    res = await fetch('/api/' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: 'Bearer ' + authToken } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw Error('Cannot reach the game server. Reload the website and try again.');
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw Error('The game server is not ready. Reload the website and try again.');
  }
  if (!res.ok) {
    let error = Error(data.error || 'Server error');
    error.status = res.status;
    throw error;
  }
  return data;
}
async function restoreAccount() {
  if (offline || !authToken) return;
  if (accountRestore) return accountRestore;
  let token = authToken;
  accountRestore = (async () => {
    try {
      let profile = await api('profile');
      if (authToken === token) {
        account = profile;
        updateHome();
      }
    } catch (e) {
      if (authToken === token && e.status === 401) {
        authToken = '';
        account = null;
        try {
          localStorage.removeItem('sh-account-token');
        } catch {}
        updateHome();
      } else throw e;
    } finally {
      accountRestore = null;
    }
  })();
  return accountRestore;
}
function openAccount(autoQueue = false, message = '') {
  autoQueue = autoQueue === true;
  if (offline) {
    showModal(
      'account',
      '<h2>ONLINE ACCOUNT</h2><p>Open the hosted game website to register or sign in. The standalone file supports free practice and offline CPU matches.</p>',
    );
    return;
  }
  if (account) {
    if (autoQueue) {
      startQuickplay();
      return;
    }
    showModal(
      'account',
      `<div class="eyebrow">PLAYER ACCOUNT</div><h2>${esc(account.name)}</h2><p>${esc(account.division)} · ${account.rp} RP · ${account.hc} HC</p><p>Season ${esc(account.season || 'Open ladder')} · ${account.placement} placements remaining</p><p>Your player, story, training, ranks and inventory are stored on this server.</p><button id="signOut" class="mode">SIGN OUT</button>`,
    );
    $('signOut').onclick = async () => {
      try {
        await api('logout', {});
        leaveRoom();
        authToken = '';
        account = null;
        try {
          localStorage.removeItem('sh-account-token');
        } catch {}
        updateHome();
        openAccount();
      } catch (e) {
        showToast(e.message);
      }
    };
    return;
  }
  showModal(
    'account',
    `<div class="eyebrow">COMPETITIVE IDENTITY</div><h2>${autoQueue ? 'SIGN IN TO PLAY RANKED' : 'JOIN THE LEAGUE.'}</h2><p>${autoQueue ? 'Create your account once. After signing in, ranked matchmaking starts automatically.' : 'Your account keeps your rank, coins and inventory.'}</p><label>USERNAME<input id="accountName" maxlength="24" autocomplete="username" placeholder="3–24 letters, numbers or _"></label><label>PASSWORD<input id="accountPassword" type="password" maxlength="128" autocomplete="current-password" placeholder="At least 8 characters"></label><p class="note">Use a unique password. Public deployments require HTTPS.</p><p id="accountStatus" role="status" aria-live="polite">${esc(message)}</p><button class="primary" id="signIn">${autoQueue ? 'SIGN IN & PLAY' : 'SIGN IN'}</button><button class="mode" id="register">${autoQueue ? 'CREATE ACCOUNT & PLAY' : 'CREATE ACCOUNT'}</button>`,
  );
  const formStatus = $('accountStatus'),
    buttons = [$('signIn'), $('register')];
  for (let [id, route] of [
    ['signIn', 'login'],
    ['register', 'register'],
  ])
    $(id).onclick = async () => {
      let name = $('accountName').value.trim(),
        password = $('accountPassword').value;
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(name) || password.length < 8) {
        formStatus.textContent =
          'Use 3–24 letters, numbers or underscore and a password of at least 8 characters.';
        return;
      }
      buttons.forEach((b) => (b.disabled = true));
      formStatus.textContent = route === 'register' ? 'Creating your account…' : 'Signing in…';
      try {
        let r = await api(route, { name, password });
        leaveRoom();
        authToken = r.token;
        account = r.profile;
        try {
          localStorage.setItem('sh-account-token', authToken);
        } catch {}
        updateHome();
        if (formStatus.isConnected && !modal.hidden && modalKind === 'account') {
          if (autoQueue) startQuickplay();
          else if (afterAuth) {
            let next = afterAuth;
            afterAuth = null;
            next();
          } else openOnline();
        }
      } catch (e) {
        formStatus.textContent = e.message;
      } finally {
        buttons.forEach((b) => (b.disabled = false));
      }
    };
}
async function saveAppearance(a) {
  localAppearance = appearance(a);
  try {
    localStorage.setItem('sh-appearance', JSON.stringify(localAppearance));
  } catch {}
  if (account) account = await api('appearance', localAppearance);
  updateHome();
  style[0] = account?.style || localAppearance;
}
function openAppearance() {
  let a = appearance(account?.appearance || localAppearance);
  showModal(
    'appearance',
    `<div class="eyebrow">MY PLAYER / BUILT-IN ATHLETE</div><h2>YOUR IDENTITY.</h2><div class="career-grid two">${['skin', 'hair', 'jersey', 'shorts', 'shoe', 'trim'].map((k) => `<label>${k.toUpperCase()}<input type="color" data-appearance="${k}" value="${a[k]}"></label>`).join('')}</div><label>HAIRSTYLE<select id="hairStyle">${['crop', 'bald', 'high', 'fade'].map((k) => `<option value="${k}" ${a.hairStyle === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label><label>FACIAL HAIR<select id="beard"><option value="no">Clean shaven</option><option value="yes" ${a.beard ? 'selected' : ''}>Short beard</option></select></label><label>ROTATE PREVIEW<input id="rotatePreview" type="range" min="-3.14" max="3.14" step=".05" value="0"></label><button class="primary" id="saveAppearance">SAVE APPEARANCE</button><button class="mode" id="inventoryBtn">OWNED COSMETICS</button><p class="note">Colors and styles change visuals only. Ranked matches use standardized athletes.</p>`,
  );
  renderer.preview = { angle: 0, zoom: 3.4 };
  let refresh = () => {
    for (let el of content.querySelectorAll('[data-appearance]'))
      a[el.dataset.appearance] = el.value;
    a.hairStyle = $('hairStyle').value;
    a.beard = $('beard').value === 'yes';
    style[0] = appearance(a);
  };
  content.querySelectorAll('[data-appearance],select').forEach((el) => (el.oninput = refresh));
  $('rotatePreview').oninput = () => (renderer.preview.angle = Number($('rotatePreview').value));
  $('saveAppearance').onclick = async () => {
    try {
      refresh();
      await saveAppearance(a);
      hideModal();
      showToast('Appearance saved.');
    } catch (e) {
      showToast(e.message);
    }
  };
  $('inventoryBtn').onclick = () => openStore('owned');
  refresh();
}
let storeFilter = 'all';
function openStore(filter = storeFilter) {
  storeFilter = filter;
  if (offline || !account) {
    showModal(
      'store',
      '<h2>HOOPS STORE</h2><p>Sign in on a running game server to purchase and equip permanent cosmetics with earned Hoops Coins. Story and training use your online player.</p><button id="shopLogin" class="primary">ACCOUNT / SIGN IN</button>',
    );
    $('shopLogin').onclick = openAccount;
    return;
  }
  renderer.preview = null;
  style[0] = account.style;
  let items = ITEMS.filter(
    (i) =>
      (filter === 'public-figures' && i.collection === 'public-figures') ||
      filter === 'all' ||
      (filter === 'owned' && account.inventory.includes(i.id)) ||
      (filter === 'ranked' && i.rank) ||
      i.slot === filter,
  );
  showModal(
    'store',
    `<div class="career-top"><div><div class="career-overline">THE LOCKER ROOM / COSMETICS</div><h2>HOOPS STORE.</h2></div><div class="ovr"><strong style="font-size:21px">${account.hc}</strong><small>HC</small></div></div><nav class="career-tabs">${[
      ['all', 'Featured'],
      ['skin', 'Skins'],
      ['public-figures', 'Public Figures'],
      ['ball', 'Basketballs'],
      ['jersey', 'Clothing'],
      ['shoe', 'Sneakers'],
      ['headband', 'Headbands'],
      ['sleeve', 'Sleeves'],
      ['ranked', 'Ranked'],
      ['owned', 'Owned'],
    ]
      .map(
        ([id, t]) =>
          `<button data-filter="${id}" class="${filter === id ? 'active' : ''}">${t}</button>`,
      )
      .join(
        '',
      )}</nav><div class="store-grid">${items.map((i) => `<article class="store-card" data-rarity="${i.rarity}"><div class="item-art" style="--item:${i.style.ball || i.style.jersey || i.style.shoe || i.style.headband || i.style.sleeve}"><span class="${i.slot === 'ball' ? 'ball-icon' : 'kit-icon'}">${i.slot === 'ball' ? '◉' : 'SH'}</span></div><small>${i.rarity.toUpperCase()} / ${i.slot.toUpperCase()}</small><h3>${i.name}</h3><p>${account.inventory.includes(i.id) ? 'OWNED' : i.rank ? 'LEGEND / ' + i.rank + ' RP' : i.price.toLocaleString() + ' HC'}</p><button class="mode" data-preview="${i.id}">3D PREVIEW</button></article>`).join('') || '<p>No items in this category yet.</p>'}</div><button id="purchaseHistory" class="ghost">PURCHASE HISTORY</button>`,
  );
  content
    .querySelectorAll('[data-filter]')
    .forEach((b) => (b.onclick = () => openStore(b.dataset.filter)));
  content
    .querySelectorAll('[data-preview]')
    .forEach((b) => (b.onclick = () => previewItem(b.dataset.preview)));
  $('purchaseHistory').onclick = () => {
    showModal(
      'history',
      `<h2>PURCHASE HISTORY</h2>${account.purchases.map((p) => `<p>${esc(ITEMS.find((i) => i.id === p.id)?.name || p.id)} · ${p.price} HC · ${esc(p.date.slice(0, 10))}</p>`).join('') || '<p>No purchases yet.</p>'}<button id="backStore" class="mode">BACK TO STORE</button>`,
    );
    $('backStore').onclick = () => openStore();
  };
}
function previewItem(id) {
  let item = ITEMS.find((i) => i.id === id);
  if (!item) return;
  let owned = account.inventory.includes(id),
    equipped = account.equipped[item.slot] === id;
  showModal(
    'store-preview',
    `<div class="eyebrow">${item.rarity.toUpperCase()} / ${item.slot.toUpperCase()}</div><h2>${item.name}</h2><p>${owned ? 'Owned' : item.rank ? 'Requires ' + item.rank + ' RP' : item.price + ' HC'} · Balance ${account.hc} HC</p><label>ROTATE PREVIEW<input id="itemRotate" type="range" min="-3.14" max="3.14" step=".05" value="0"></label><button class="primary" id="buyItem" ${!owned && (account.hc < item.price || account.rp < (item.rank || 0)) ? 'disabled' : ''}>${equipped ? 'UNEQUIP' : owned ? 'EQUIP' : item.rank ? 'CLAIM & EQUIP' : 'BUY & EQUIP'}</button><button id="backStore" class="mode">BACK TO STORE</button><p class="note">${item.collection === 'public-figures' ? 'Original stylised caricature of a public figure. Not affiliated or endorsed. ' : ''}All items are cosmetic. Ball physics and player attributes remain unchanged.</p>`,
  );
  style[0] = {
    ...account.style,
    ...(item.slot === 'skin' ? { face: undefined } : {}),
    ...item.style,
  };
  renderer.preview = { angle: 0, zoom: 3.3 };
  $('itemRotate').oninput = () => (renderer.preview.angle = Number($('itemRotate').value));
  $('backStore').onclick = () => openStore();
  $('buyItem').onclick = async () => {
    if (!owned && item.price && !confirm('Spend ' + item.price + ' HC on ' + item.name + '?'))
      return;
    try {
      account = await api(
        equipped ? 'equip/remove' : 'buy',
        equipped ? { slot: item.slot } : { id },
      );
      updateHome();
      previewItem(id);
      showToast(equipped ? 'Unequipped.' : 'Equipped.');
    } catch (e) {
      showToast(e.message);
    }
  };
}
async function openLeaderboard(size = 1) {
  try {
    let { leaders } = await api('leaderboard?mode=' + size);
    showModal(
      'leaderboard',
      `<div class="career-overline">OPEN LADDER / RANKED ${size}V${size}</div><h2>LEADERBOARD.</h2><table><thead><tr><th>PLAYER</th><th>DIVISION</th><th>RP</th><th>W–L</th></tr></thead><tbody>${leaders.map((p, i) => `<tr><td>${i + 1}. ${esc(p.name)}</td><td>${esc(p.division)}</td><td>${p.rp}</td><td>${p.wins}–${p.losses}</td></tr>`).join('')}</tbody></table><button id="backOnline" class="mode">BACK TO ONLINE</button>`,
    );
    $('backOnline').onclick = openOnline;
  } catch (e) {
    showToast(e.message);
  }
}
function openHistory() {
  if (!account) return openAccount();
  showModal(
    'history',
    `<h2>RANKED HISTORY</h2><p>Season ${esc(account.season || 'Open ladder')} · ${account.seasonHistory?.length || 0} previous seasons</p><p>${account.wins} W / ${account.losses} L · ${account.placement} placements remaining · Peak ${account.peak} RP</p>${
      [...account.history, ...account.team.history]
        .sort((a, b) => b.date.localeCompare(a.date))
        .map(
          (h) =>
            `<article class="career-history"><strong>${h.mode === 2 ? '2V2' : '1V1'} · ${h.win ? 'WIN' : 'LOSS'} vs ${esc(h.opponent)}</strong><span>${esc(h.score)}</span><p>${h.delta >= 0 ? '+' : ''}${h.delta} RP · +${h.coins} HC${h.forfeit ? ' · Forfeit' : ''}</p></article>`,
        )
        .join('') || '<p>Play your first ranked match.</p>'
    }${(account.seasonHistory || []).map((h) => `<p>${esc(h.season)} · ${esc(h.division)} · ${h.rp} RP · ${h.wins}–${h.losses}</p>`).join('')}<button id="backOnline" class="mode">BACK TO ONLINE</button>`,
  );
  $('backOnline').onclick = openOnline;
}
function fallbackRenderer(reason) {
  if (renderer.software) return;
  let old = renderer,
    replacement = canvas.cloneNode();
  canvas.replaceWith(replacement);
  canvas = replacement;
  renderer = new Renderer(canvas, true);
  renderer.quality = settings.quality;
  renderer.adaptiveScale = 0.75;
  renderer.yaw = old.yaw;
  renderer.preview = old.preview;
  renderer.markers = old.markers;
  renderer.setTheme(old.themeKey);
  diag.errors.push(reason);
  diag.renderer = 'Canvas 2D fallback';
  bindCanvas();
  showToast('Using software graphics fallback.');
}
function report() {
  let gl = renderer.gl,
    debug = gl?.getExtension('WEBGL_debug_renderer_info');
  return {
    ...diag,
    appVersion:
      document.querySelector('meta[name=street-hoops-version]')?.getAttribute('content') ?? null,
    renderer: renderer.software
      ? 'Canvas 2D'
      : debug
        ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
        : gl?.getParameter(gl.RENDERER) || 'WebGL',
    userAgent: navigator.userAgent,
    display: [screen.width, screen.height],
    viewport: [innerWidth, innerHeight],
    resolution: [canvas.width, canvas.height],
    dpr: devicePixelRatio,
    scale: renderer.adaptiveScale || 1,
    quality: settings.quality,
    ping,
    physicsHz: 60,
    protocol: location.protocol,
    contextLost: gl?.isContextLost() || false,
    initialError,
    webgl2Available: typeof WebGL2RenderingContext !== 'undefined',
    hardwareAccelerationNote: renderer.software
      ? 'Software fallback active; browser may have blocked GPU acceleration.'
      : 'Inspect renderer name for software GPU implementations.',
  };
}
function updateDiagnostics() {
  let d = $('diagnosticHud');
  if (!d) return;
  d.hidden = !settings.diagnostics;
  if (!d.hidden) {
    let r = report();
    d.textContent = `${r.fps} FPS · ${r.ms.toFixed(1)} ms\nStreet Hoops ${r.appVersion ?? 'source'}\nRender ${r.renderMs.toFixed(1)} ms · ${r.resolution.join('×')}\n${r.renderer}\n${r.quality} · ${r.ping ?? '—'} ms ping · dropped ${r.dropped.toFixed(2)} s`;
  }
}
async function copyReport() {
  let data = JSON.stringify(report(), null, 2);
  try {
    await navigator.clipboard.writeText(data);
    showToast('Performance report copied.');
  } catch {
    showModal(
      'settings',
      `<h2>PERFORMANCE REPORT</h2><textarea id="reportText" rows="18" readonly></textarea><button class="mode" id="reportBack">BACK</button>`,
    );
    $('reportText').value = data;
    $('reportText').select();
    $('reportBack').onclick = openSettings;
  }
}
window.addEventListener('error', (e) => {
  diag.errors.push(String(e.message).slice(0, 200));
  diag.errors = diag.errors.slice(-5);
});
window.addEventListener('unhandledrejection', (e) => {
  diag.errors.push(String(e.reason).slice(0, 200));
  diag.errors = diag.errors.slice(-5);
});
document.addEventListener('visibilitychange', () => {
  last = performance.now();
  acc = 0;
});

// Read-only debugging surface.
window.streetHoops = {
  profile: () => (account ? structuredClone(account) : null),
  drill: () => (soloDrill ? structuredClone(soloDrill) : null),
  snapshot: () => structuredClone(state),
  mode: () => mode,
  frames: () => frameCount,
  graphics: () => (renderer.software ? 'software' : 'webgl'),
  diagnostics: () => structuredClone(report()),
};
let invite = new URLSearchParams(location.search).get('team');
if (invite && /^[a-z0-9_]{3,24}$/.test(invite)) preferredPartner = invite;
requestAnimationFrame(loop);
navigate('home');
updateHome();
updateDiagnostics();
restoreAccount()
  .then(() => {
    if (preferredPartner) openOnline();
  })
  .catch((e) => showToast(e.message));
