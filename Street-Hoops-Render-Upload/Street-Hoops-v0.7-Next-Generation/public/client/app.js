import { createOnlineScreen } from './screens/online.js';
import { createAccountScreen } from './screens/account.js';
import { createStoreScreen } from './screens/store.js';
import { createSoloScreen } from './screens/solo.js';
import { createSettingsScreen } from './screens/settings.js';
import { createFrameLoop } from './frame-loop.js';
import { createAdaptiveResolution } from './resolution-policy.js';
import { createNavigation } from './navigation.js';
import { createHudScreen } from './screens/hud.js';
import { createHomeScreen } from './screens/home.js';
import { createDialogFocus, isInterfaceControl } from './dialog-focus.js';
import { TEAM_GAME_PLAYERS } from '../shared/game/roster.js';
import { wireErrors } from '../shared/protocol.js';
import { createRankedQueue } from './ranked.js';
import { createMatchSession } from './match.js';
import { ConnectionError, createTransport } from './transport.js';
import { createAccount, takeResetToken, watchResetLinks } from './account.js';
import { bridgeSettings, publishRanks } from './playgama.js';
import { createStorage } from './storage.js';
import { DEFAULT_SHOT_CLOCK, MATCH_TARGETS, TICK_HZ } from '../shared/game/config.js';
import { DRILLS, drillMarkers } from '../shared/training.js';
import { courtThemeId } from '../graphics/court-themes.js';
import { createContextDiagnostics, readGraphicsDriver } from '../graphics/context.js';
import { buildModifiers } from '../progress.js';
import { CHAPTERS } from '../shared/content/chapters.js';
import { createGame, blankInput, TYPES, teamOf } from '../simulation.js';
import { Renderer, THEMES } from '../render.js';
import { MOVES, heldBall, localToWorld } from '../motion.js';
import { appearance } from '../competitive.js';
import { createInputBuffer } from './input.js';
import { createTouchInput, isMobileTouchDevice } from './touch-input.js';
import { arcadePlatform } from './arcade.js';
import { createCrazyGamesLifecycle } from './crazygames-lifecycle.js';
import { createCrazyGamesUser, createPartnerUser } from './crazygames-user.js';
import { createCrazyGamesSession } from './crazygames-session.js';
import { createCrazyGamesFriends } from './crazygames-friends.js';
import { createLocalRuntime } from './local-runtime.js';
import { createInstantReplay } from './instant-replay.js';
import { createSnapshotView } from './snapshot-view.js';
import { createAudioCues } from './audio-cues.js';
import { createRematchAds, portalAds } from './crazygames-ads.js';
import { createAudioOutput } from './audio-output.js';
import { loadSettings, saveSettings } from './settings.js';
import { CLIENT_BUILD, buildLabel, graphicsLabel, readBuildDiagnostics } from './build-info.js';
import { isBindingCode } from '../shared/settings.js';
import { element as $, field, messageOf } from './screens/ui.js';
let canvas = /** @type {HTMLCanvasElement} */ ($('court'));
for (const [select, entries] of /** @type {const} */ ([
  ['map', Object.entries(THEMES)],
  ['type', Object.entries(TYPES)],
])) {
  $(select).replaceChildren(...entries.map(([id, { name }]) => new Option(name, id)));
}
$('target').replaceChildren(
  ...MATCH_TARGETS.map((target) => new Option(`First to ${target}`, String(target))),
);
$('clock').replaceChildren(
  ...[DEFAULT_SHOT_CLOCK, 16, 12].map(
    (seconds) => new Option(`${seconds} seconds`, String(seconds)),
  ),
);
const partner = CLIENT_BUILD.target === 'portal-online';
const provider = partner ? document.documentElement.dataset.provider : 'crazygames';
if (
  (provider !== 'playgama' &&
    provider !== 'gamepush' &&
    provider !== 'gamepix' &&
    provider !== 'poki' &&
    provider !== 'crazygames') ||
  (partner && provider === 'crazygames')
)
  throw Error('Missing platform.');
const arcade = CLIENT_BUILD.target === 'arcade';
const portalName = arcade ? document.documentElement.dataset.portal : '';
const snacks = portalName === 'gamesnacks' ? Reflect.get(window, 'GameSnacks') : undefined;
const hiddenPage = () => portalName !== 'gamesnacks' && document.hidden;
const previewBuild = arcade || CLIENT_BUILD.target === 'crazygames-preview';
const platformBuild = partner || CLIENT_BUILD.target === 'crazygames-online';
const platformBackend = platformBuild
  ? document.querySelector('meta[name=street-hoops-platform-backend]')?.getAttribute('content') ||
    ''
  : '';
document.body.classList.toggle('crazygames-preview', previewBuild);
const menu = $('menu'),
  hud = $('hud'),
  modal = $('modal'),
  content = $('modalContent');
let homeScreen = /** @type {ReturnType<typeof createHomeScreen> | null} */ (null);
const dialogFocus = createDialogFocus({
  modal,
  panel: /** @type {HTMLElement} */ (modal.querySelector('.panel')),
  background: [
    menu,
    hud,
    /** @type {HTMLElement} */ (document.querySelector('header')),
    $('labPanel'),
    $('careerHud'),
    $('introSkip'),
    $('queueBanner'),
  ],
  fallback: () => document.querySelector('#nav [data-nav="home"]'),
});
const versionLabel =
  document.getElementById('clientBuildLabel') ?? document.querySelector('.version');
if (versionLabel) versionLabel.textContent = 'STREET HOOPS / ' + buildLabel();
/** @typedef {import('./screens/types.js').ClientRenderer} ClientRenderer */
/** @typedef {ReturnType<typeof createGame>} GameState */
/** @type {ClientRenderer} */
let renderer;
let initialError = '';
const contextDiagnostics = createContextDiagnostics();
/** @param {HTMLCanvasElement} target @param {boolean} [software] */
function makeRenderer(target, software) {
  return new Renderer(target, software, contextDiagnostics);
}
try {
  renderer = makeRenderer(canvas);
} catch (e) {
  initialError = String(messageOf(e));
  let replacement = /** @type {HTMLCanvasElement} */ (canvas.cloneNode());
  canvas.replaceWith(replacement);
  canvas = replacement;
  renderer = makeRenderer(canvas, true);
}
const storage =
  provider === 'playgama'
    ? createStorage(bridgeSettings)
    : snacks?.storage
      ? createStorage(() => snacks.storage)
      : previewBuild || platformBuild
        ? createStorage(() => {
            throw Error('Isolated preview storage');
          })
        : createStorage();
const settings = loadSettings(storage);
const resolutionPolicy = createAdaptiveResolution();
renderer.quality = settings.quality;
renderer.adaptiveScale = 1;
let mode = 'menu';
let state = createGame({ practice: true });
let local = 0;
const keys = createInputBuffer();
/** @type {{running: boolean, slots: ({connected?: boolean}|null)[]}|null} */
let room = null;
let reconnecting = false;
/** @type {number|null} */
let ping = null;
let lastInputSent = 0;
let lastPing = 0;
let resultShown = false;
function claimResult() {
  if (resultShown) return false;
  resultShown = true;
  if (fullLaunch && mode === 'ai') completedCpuGames++;
  if (snacks && mode === 'ai') {
    try {
      const score = state.score[0];
      const best = Math.max(score, Number(storage.getItem('hoops-best')) || 0);
      storage.setItem('hoops-best', String(best));
      snacks.score.update(score);
      snacks.game.gameOver();
    } catch {}
  }
  return true;
}
/** @type {ReturnType<typeof setTimeout>|undefined} */
let toastTimer;
const navigation = createNavigation();
let arcadePaused = false;
const platform =
  arcade || partner
    ? arcadePlatform(
        partner ? provider : document.documentElement.dataset.portal || 'local',
        (value) => {
          arcadePaused = value;
          document.body.classList.toggle('arcade-paused', value);
          clearInput();
          syncAudio();
        },
      )
    : createCrazyGamesLifecycle(
        previewBuild || platformBuild ? Reflect.get(window, 'CrazyGames')?.SDK : undefined,
      );
const fullLaunch =
  platformBuild && !!document.querySelector('meta[name="street-hoops-ads"][content="full"]');
const adShield = document.createElement('dialog');
adShield.textContent = 'Preparing rematch…';
adShield.addEventListener('cancel', (e) => e.preventDefault());
let completedCpuGames = 0;
const ads = createRematchAds(
  () =>
    snacks?.ad
      ? {
          requestAd: (_kind, events) =>
            snacks.ad.break({
              type: 'next',
              name: 'cpu-rematch',
              beforeAd: events.adStarted,
              afterAd: events.adFinished,
              adBreakDone: events.adFinished,
            }),
        }
      : fullLaunch
        ? portalAds(provider, window)
        : undefined,
  (blocked, playing) => {
    if (blocked && !playing) {
      clearInput();
      platform.setPlaying(false);
      document.body.append(adShield);
      adShield.showModal();
    }
    if (!blocked) {
      adShield.close();
      adShield.remove();
    }
    syncAudio();
  },
);
const platformUser = partner
  ? createPartnerUser(provider, platform.init)
  : platformBuild
    ? createCrazyGamesUser({
        init: platform.init,
        getUserModule: () => Reflect.get(window, 'CrazyGames')?.SDK?.user,
      })
    : null;
const platformSession =
  platformUser && platformBackend
    ? createCrazyGamesSession({ origin: platformBackend, provider, user: platformUser })
    : null;
const {
  enable: enableAudio,
  play: sound,
  sync: syncAudio,
  dispose: disposeAudio,
} = createAudioOutput(() =>
  hiddenPage() || ads.blocked || platform.isMuted() ? 0 : settings.volume,
);
const touchRoot = $('touchControls');
const browserMobile = isMobileTouchDevice(navigator);
const touch = createTouchInput({
  root: touchRoot,
  canPlay: () => !touchRoot.hidden && mode !== 'menu' && modal.hidden && !replay.active,
  focus: () => {
    canvas.focus({ preventScroll: true });
    enableAudio();
  },
});
function clearInput() {
  keys.clear();
  touch.clear();
}
function updateTouch() {
  const visible =
    platform.touchControls(browserMobile) && mode !== 'menu' && modal.hidden && !replay.active;
  touchRoot.hidden = !visible;
  document.body.classList.toggle('touch-playing', visible);
  if (!visible) touch.clear();
}
/** @type {number|null} */
let drag = null;
let frameCount = 0;
const localRuntime = createLocalRuntime();
const snapshotView = createSnapshotView();
const replay = createInstantReplay();
const replayOverlay = $('replayOverlay');
let replayShowing = false;
function hideReplay() {
  replay.skip();
  replayOverlay.hidden = true;
  document.body.classList.remove('replay-active');
  replayShowing = false;
  updateTouch();
}
function skipReplay() {
  hideReplay();
  localRuntime.reset();
  clearInput();
  canvas.focus({ preventScroll: true });
}
$('skipReplay').onclick = skipReplay;
const audioCues = createAudioCues(sound);
const offline =
  previewBuild ||
  (platformBuild && !platformSession) ||
  !['http:', 'https:'].includes(location.protocol);
let recoveryToken =
  offline || platformBuild
    ? null
    : takeResetToken(location.href, (url) => history.replaceState(history.state, '', url));
const style = [{}, {}];
const queue = createRankedQueue(() => performance.now());
const match = createMatchSession();
let rankedSize = 1;
let preferredPartner = '';
/** @type {Record<string, any>|null} */
let friendPending = null;
/** @type {Record<string, any>|null} */
let friendLobby = null;
const friends = createCrazyGamesFriends({
  init: platform.init,
  game: () =>
    provider === 'gamepix'
      ? Reflect.get(window, 'GamePix')?.multiplayer
      : partner
        ? undefined
        : Reflect.get(window, 'CrazyGames')?.SDK?.game,
  join: (lobby) => void startFriend({ type: 'friend-join', lobby }),
  instant: () => void startFriend({ type: 'friend-create', teamSize: 1 }),
});
/** @type {{ kind: string, index: string | number } | null} */
let soloPending = null;
/** @type {import('./screens/types.js').SoloRef | null} */
let soloCurrent = null;
/** @type {Record<string, any>|null} */
let soloDrill = null;
/** @type {Record<string, any>|null} */
let soloReward = null;
/** @type {(() => void)|null} */
let afterAuth = null;
let labPulse = '';
let labTicks = 0;
let rankedMatch = false;
/** @type {Record<string, any>|null} */
let rankedReward = null;
let localAppearance = appearance();
const diag = {
  fps: 0,
  ms: 0,
  renderMs: 0,
  dropped: 0,
  errors: /** @type {string[]} */ ([]),
  renderer: renderer.software ? 'Canvas 2D' : 'WebGL',
  scale: 1,
};
let lastHud = 0;
try {
  localAppearance = appearance(JSON.parse(storage.getItem('sh-appearance') || '{}'));
} catch {}
style[0] = localAppearance;
function opts() {
  return {
    target: Number(field('target').value),
    types: [field('type').value, 'balanced'],
    clock: Number(field('clock').value),
    makeItTakeIt: field('rules').value === 'make',
    winByTwo: settings.winByTwo,
    map: field('map').value,
    archetype: field('type').value,
  };
}
/** @param {string} msg */
function showToast(msg) {
  $('toast').textContent = msg;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 3300);
}
/** @param {string} kind @param {string} html */
function showModal(kind, html) {
  hideReplay();
  const active = navigation.open(kind);
  pendingBind = null;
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
  content.innerHTML = html;
  modal.hidden = false;
  updateTouch();
  dialogFocus.open();
  clearInput();
  return active;
}
function hideModal() {
  navigation.close();
  pendingBind = null;
  content.replaceChildren();
  document.body.classList.remove('career-ui', 'char-studio');
  const home = document.querySelector('[data-screen=home]');
  renderer.preview =
    mode === 'menu' && home instanceof HTMLElement && !home.hidden
      ? { angle: 0.48, zoom: 16.8, hero: true, court: true }
      : mode === 'menu' && menu.dataset.menuScreen === 'play'
        ? { angle: 0.32, zoom: 18.5, court: true }
        : null;
  if (mode === 'menu') {
    setMap(field('map').value);
    style[0] = identity.profile?.style || localAppearance;
    style[1] = {};
    style[2] = {};
    style[3] = {};
  }
  modal.hidden = true;
  updateTouch();
  dialogFocus.close(mode === 'menu');
  clearInput();
}
/** @param {string} k */
function setMap(k) {
  const name = courtThemeId(k);
  renderer.setTheme(name);
  $('mapTitle').textContent = THEMES[name].name.toUpperCase();
  $('mapTag').textContent = THEMES[name].tag;
  homeScreen?.updateCourt(name);
}
/** @param {string} m @param {GameState} s */
function setMode(m, s, id = 0) {
  mode = m;
  state = s;
  local = id;
  applyResolution();
  hudScreen.reset(s, id);
  renderer.preview = null;
  if (m === 'menu' || ['ai', 'practice', 'lab'].includes(m)) {
    style[0] = identity.profile?.style || localAppearance;
    style[1] = {};
    style[2] = {};
    style[3] = {};
  }
  $('labPanel').hidden = m !== 'lab';
  labPulse = '';
  labTicks = 0;
  snapshotView.reset();
  hideReplay();
  replay.reset(s);
  renderer.resetEvents(s);
  audioCues.reset(s);
  resultShown = false;
  menu.hidden = m !== 'menu';
  hud.hidden = m === 'menu';
  hideModal();
  if (m !== 'menu') canvas.focus({ preventScroll: true });
  $('name0').textContent = m === 'online' ? (teamOf(id) === 0 ? 'YOUR TEAM' : 'OPPONENTS') : 'YOU';
  $('name1').textContent =
    m === 'online'
      ? teamOf(id) === 1
        ? 'YOUR TEAM'
        : 'OPPONENTS'
      : m === 'practice' || m === 'lab'
        ? 'TRAINING'
        : 'CPU';
  $('teamHelp').hidden = s.players.length !== TEAM_GAME_PLAYERS;
  $('playerNum').textContent = String(id + 1).padStart(2, '0');
  $('playerType').textContent = TYPES[s.players[id].type].name.toUpperCase();
  $('matchTitle').textContent =
    m === 'ai'
      ? `1V1 VS CPU / FIRST TO ${s.target}`
      : m === 'practice'
        ? 'PRACTICE'
        : m === 'lab'
          ? 'MOVE LAB'
          : `${s.players.length === TEAM_GAME_PLAYERS ? '2V2' : '1V1'} / FIRST TO ${s.target}`;
  clearInput();
  localRuntime.reset();
}
function localOptions() {
  return {
    ...opts(),
    types: [identity.profile?.progress?.type || field('type').value, 'balanced'],
    careerModifiers: identity.profile?.progress ? buildModifiers(identity.profile.progress) : null,
  };
}
/** @param {boolean} practice @param {number[]|null} [practiceSpot] */
function startLocal(practice = false, practiceSpot = null) {
  enableAudio();
  if (!queue.current) leaveRoom();
  setMap(field('map').value);
  setMode(
    practice ? 'practice' : 'ai',
    createGame({ ...localOptions(), practice, practiceSpot, seed: Date.now() >>> 0 }),
  );
  if (queue.current) onlineScreen.revealQueue();
}
function goMenu(keepSearch = false) {
  soloCurrent = null;
  soloDrill = null;
  soloReward = null;
  renderer.markers = [];
  $('careerHud').hidden = true;
  $('introSkip').hidden = true;
  $('queueBanner').hidden = true;
  if (keepSearch !== true || !queue.current) leaveRoom();
  setMap(field('map').value);
  setMode('menu', createGame({ practice: true }));
  if (queue.current) onlineScreen.revealQueue();
  else $('net').textContent = 'OFFLINE';
  navigate('home');
}
function input() {
  if (
    !modal.hidden ||
    hiddenPage() ||
    !document.hasFocus() ||
    isInterfaceControl(document.activeElement)
  ) {
    clearInput();
    return blankInput();
  }
  let pad;
  try {
    pad = Array.from(navigator.getGamepads?.() || []).find(
      (candidate) => candidate?.connected && candidate.mapping === 'standard',
    );
  } catch {}
  return touch.merge(keys.sample(settings.keys, pad, labTicks > 0 ? labPulse : ''));
}
const transport = createTransport({
  url: offline
    ? null
    : platformSession
      ? platformBackend.replace(/^http/, 'ws') + '/ws/' + provider
      : `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`,
  token: () => platformSession?.token() || '',
  cookieAuth: () => !platformBuild && identity.profile !== null,
  accountName: () => identity.profile?.name || '',
  onReady: () => ($('net').textContent = 'CONNECTED'),
  onDisconnect() {
    $('net').textContent = 'DISCONNECTED';
    if (friendLobby || friendPending) {
      goMenu();
      showToast('Friend room disconnected. Open the invite again to rejoin.');
    } else if (queue.current) {
      failQuickSearch('Connection lost while searching. Please try again.');
    } else if ((soloCurrent || soloPending) && !match.session) {
      goMenu();
      showToast('Solo session disconnected. Unfinished progress was not awarded.');
    } else if (match.session) {
      reconnecting = true;
      showToast('Connection lost. Reconnecting…');
      transport.reconnect(() => match.session);
    }
  },
  onEvent: onMessage,
});
const { connect, send } = transport;
const identity = createAccount({
  offline,
  platform: platformSession,
  storage,
  onChange: () => {
    updateHome();
    if (provider === 'playgama') publishRanks(identity.profile);
  },
  onSettings(next) {
    Object.assign(settings, next);
    saveSettings(storage, settings);
    applyResolution();
    updateDiagnostics();
  },
  onSettingsError: settingsSaveFailed,
  onAccountChanged() {
    goMenu();
    showToast('La cuenta ha cambiado en otra pestaña. Estamos actualizando la sesión.');
  },
  onRestoreError(error) {
    showToast(messageOf(error));
  },
});
const { api, restore: restoreAccount, update: updateAccount } = identity;

async function signOut() {
  const name = identity.profile?.name;
  try {
    await identity.flushSettings();
  } catch (error) {
    settingsSaveFailed(error);
  }
  if (identity.profile?.name !== name) return false;
  leaveRoom();
  if (!(await identity.signOut())) return false;
  return true;
}

/** @param {string} route @param {import('./account.js').SignInInput} credentials */
async function signIn(route, credentials) {
  if (!(await identity.signIn(route, credentials))) return false;
  leaveRoom();
  return true;
}

/** @param {'email'|'password'} route @param {Record<string, string>} body */
async function changeCredentials(route, body) {
  const name = identity.profile?.name;
  try {
    await identity.flushSettings();
  } catch (error) {
    settingsSaveFailed(error);
  }
  if (identity.profile?.name !== name) return false;
  leaveRoom();
  return identity.changeCredentials(route, body);
}

/** @param {string} token @param {string} password */
async function resetPassword(token, password) {
  leaveRoom();
  return identity.resetPassword(token, password);
}

function leaveRoom() {
  if (friendLobby || friendPending) send({ type: 'leave' });
  friendPending = null;
  friendLobby = null;
  friends.leave();
  queue.clear();
  soloPending = null;
  $('queueBanner').hidden = true;
  if (match.session) send({ type: 'leave' });
  match.clear();
  room = null;
  reconnecting = false;
  transport.close();
}

/** @param {Record<string, any>} m @param {number} protocol */
function onMessage(m, protocol) {
  if (m.type === 'authenticated') {
    const command = queue.authenticated();
    if (command) {
      onlineScreen.updateQuickSearch();
      send(command);
    } else if (friendPending) {
      send(friendPending);
    } else if (soloPending) {
      send({ type: 'solo', ...soloPending });
    }
    return;
  }
  if (m.type === 'friend-lobby') {
    if (!friendPending && !friendLobby) return;
    friendLobby = m;
    friendPending = null;
    friends.update({ lobby: m.lobby, joinable: m.joinable });
    if (mode === 'menu' && !m.playing) onlineScreen.showFriendLobby(m);
    return;
  }
  if (m.type === 'queue') {
    queue.progress(m.found, m.needed);
    onlineScreen.updateQuickSearch();
    return;
  }
  if (m.type === 'joined') {
    if (friendLobby?.playing) match.clear();
    if (queue.current || soloPending || match.session || friendLobby) {
      match.joined({ id: m.id, code: m.code, token: m.token, inputSeq: m.inputSeq });
      reconnecting = false;
    }
    return;
  }
  if (m.type === 'room') {
    room = { running: m.running, slots: m.slots };
    if (m.solo || soloCurrent || soloPending) return;
    if (friendLobby && m.running && mode === 'online') {
      const team = teamOf(local);
      const names = (/** @type {number} */ side) =>
        m.slots
          .map((/** @type {any} */ player, /** @type {number} */ i) =>
            player && teamOf(i) === side ? player.name : null,
          )
          .filter(Boolean)
          .join(' / ');
      $('name0').textContent = names(0) || (team === 0 ? 'YOUR TEAM' : 'OPPONENTS');
      $('name1').textContent = names(1) || (team === 1 ? 'YOUR TEAM' : 'OPPONENTS');
    }
    if (queue.current) {
      return;
    }
    if (
      mode === 'online' &&
      room.running &&
      state.phase !== 'over' &&
      room.slots.some((s) => !s?.connected)
    )
      $('net').textContent = 'PLAYER RECONNECTING';
    return;
  }
  if (m.type === 'start') {
    const transition = match.start(m, protocol);
    if (transition === 'ignore') return;
    if (transition === 'refresh') {
      state = m.state;
      hideReplay();
      replay.reset(state);
      audioCues.reset(state);
      renderer.resetEvents(state);
      $('net').textContent = 'ONLINE';
      return;
    }
    queue.clear();
    $('queueBanner').hidden = true;
    soloCurrent = m.solo || null;
    soloPending = null;
    soloReward = null;
    soloDrill = null;
    setMap(m.map);
    setMode('online', m.state, match.session?.id || 0);
    $('net').textContent = 'ONLINE';
    rankedMatch = !!m.ranked;
    rankedReward = null;
    rankedSize = m.teamSize || 1;
    for (let i = 0; i < TEAM_GAME_PLAYERS; i++) style[i] = m.styles?.[i] || {};
    renderer.markers = [];
    if (soloCurrent?.kind === 'training') renderer.markers = drillMarkers(soloCurrent.index);
    $('matchTitle').textContent = soloCurrent
      ? soloCurrent.kind === 'story'
        ? 'STORY / ' + CHAPTERS[soloCurrent.index].name.toUpperCase()
        : DRILLS[soloCurrent.index].name.toUpperCase()
      : `${friendLobby ? 'FRIENDLY' : 'RANKED'} ${rankedSize}V${rankedSize} / FIRST TO ${state.target}`;
    return;
  }
  if (m.type === 'solo-result') {
    soloReward = m;
    identity.acceptProfile(m.profile);
    if (soloCurrent?.kind !== 'story' || (state.phase === 'over' && !replay.active))
      soloScreen.showSoloResult();
    return;
  }
  if (m.type === 'reward') {
    rankedReward = m;
    identity.acceptProfile(m.profile);
    if (mode === 'online' && state.phase === 'over') {
      resultShown = false;
      if (!replay.active) hudScreen.showResults();
    }
    return;
  }
  if (m.type === 'state') {
    if (!match.accepts(m, protocol)) return;
    state = m.state;
    replay.record(state, performance.now(), true, !settings.reducedMotion && !!modal.hidden);
    audioCues.observe(state);
    renderer.observeEvents(state);
    if (m.drill) soloDrill = m.drill;
    if (mode === 'online' && match.session && state.phase === 'over' && !replay.active)
      hudScreen.showResults();
    return;
  }
  if (m.type === 'ended') {
    if (mode === 'online' && rankedMatch && rankedReward?.forfeit) {
      if (state.phase === 'over' && resultShown) return;
      state.phase = 'over';
      state.winner = rankedReward.win ? teamOf(local) : 1 - teamOf(local);
      resultShown = false;
      hudScreen.showResults();
      return;
    }
    goMenu();
    onlineScreen.showQuickEnd(m.reason);
    return;
  }
  if (m.type === 'pong') {
    ping = Math.max(0, Math.round(performance.now() - m.t));
    if (!room?.running || room.slots.every((s) => s?.connected))
      $('net').textContent = `${ping} MS / ONLINE`;
    return;
  }
  if (m.type === 'error') {
    if (m.code === wireErrors.accountChanged.code) {
      identity.accountChanged();
      return;
    }
    if (m.code === wireErrors.auth.code || m.message === wireErrors.auth.message) {
      const autoQueue = !!queue.current;
      const retrySolo = soloPending;
      identity.expire();
      goMenu();
      if (retrySolo) afterAuth = () => launchSolo(retrySolo.kind, retrySolo.index);
      accountScreen.openAccount(autoQueue, 'Tu sesión ha caducado. Inicia sesión para continuar.');
      return;
    }
    if (friendPending) {
      goMenu();
      showToast(m.message);
      return;
    }
    if (queue.current) {
      failQuickSearch(m.message);
      return;
    }
    if (soloPending) {
      goMenu();
      showToast(m.message);
      return;
    }
    if (reconnecting && soloCurrent && m.message.includes('expired')) {
      goMenu();
      showToast('Solo session disconnected. Unfinished progress was not awarded.');
      return;
    }
    showToast(m.message);
    if (reconnecting || m.message.includes('expired')) {
      goMenu();
      onlineScreen.openOnline();
    }
  }
}

/** @param {string} reason */
function failQuickSearch(reason) {
  goMenu();
  onlineScreen.showQuickEnd(reason);
}
function practiceWhileWaiting() {
  if (!queue.current) return;
  setMap('arena');
  setMode('practice', createGame({ ...localOptions(), practice: true }));
  onlineScreen.revealQueue();
}
function cancelQuickSearch() {
  goMenu();
  onlineScreen.openOnline();
}

/** @param {Record<string, any>} command */
async function startFriend(command) {
  if (!platformBuild || offline) {
    onlineScreen.openOnline();
    return;
  }
  if (mode === 'online' && state.phase !== 'over') {
    showToast('Finish your current match before joining friends.');
    return;
  }
  if (friendLobby && command.lobby === friendLobby.lobby) return;
  if (!identity.profile) {
    afterAuth = () => void startFriend(command);
    accountScreen.openAccount();
    return;
  }
  goMenu();
  friendPending = command;
  const pending = friendPending;
  showModal(
    'friend-connecting',
    '<h2>JOINING FRIEND ROOM</h2><p>Connecting to server…</p><button id="friendCancel" class="mode">CANCEL</button>',
  );
  $('friendCancel').onclick = () => goMenu();
  try {
    await connect();
  } catch (e) {
    if (friendPending === pending) {
      goMenu();
      showToast(messageOf(e));
    }
  }
}
function rematchFriend() {
  if (!friendLobby) return;
  setMode('menu', createGame({ practice: true }));
  match.clear();
  onlineScreen.showFriendLobby(friendLobby);
  send({ type: 'friend-ready' });
}
async function startQuickplay(size = rankedSize) {
  if (offline) {
    onlineScreen.openOnline();
    return;
  }
  if (queue.current) {
    onlineScreen.showSearch();
    return;
  }
  rankedSize = size === 2 ? 2 : 1;
  const view = navigation.revision;
  if (!identity.ready) {
    try {
      await restoreAccount();
    } catch (e) {
      if (view === navigation.revision) onlineScreen.showQuickEnd(messageOf(e));
      return;
    }
  }
  if (view !== navigation.revision) return;
  if (!identity.profile) {
    accountScreen.openAccount(true);
    return;
  }
  if (queue.current) return;
  if (mode !== 'menu') goMenu();
  else leaveRoom();
  enableAudio();
  const search = queue.begin(rankedSize, rankedSize === 2 ? preferredPartner : '');
  onlineScreen.showSearch();
  try {
    await connect();
  } catch (e) {
    if (queue.current === search) failQuickSearch(messageOf(e));
  }
}

function persist() {
  saveSettings(storage, settings);
  identity.saveSettings(settings);
}

function applyResolution() {
  renderer.quality = settings.quality;
  renderer.adaptiveScale = resolutionPolicy.reset();
  renderer.resize();
}

/** @param {unknown} error */
function settingsSaveFailed(error) {
  if (error instanceof ConnectionError && error.code === 'ACCOUNT_CHANGED') return;
  showToast('No se han guardado los ajustes en tu cuenta. ' + messageOf(error));
}

/** @type {string|null} */
let pendingBind = null;
const onlineScreen = createOnlineScreen({
  platform: platformBuild,
  noInvites: partner && provider !== 'gamepix',
  preview: previewBuild,
  startFriend,
  inviteFriend: (id) => friends.link(id),
  readyFriend: () => send({ type: 'friend-ready' }),
  showModal,
  viewRevision: () => navigation.revision,
  get rankedSize() {
    return rankedSize;
  },
  $,
  startQuickplay,
  goMenu,
  queue,
  hideModal,
  get account() {
    return identity.profile;
  },
  cancelQuickSearch,
  practiceWhileWaiting,
  offline,
  get preferredPartner() {
    return preferredPartner;
  },
  set preferredPartner(value) {
    preferredPartner = value;
  },
  get afterAuth() {
    return afterAuth;
  },
  set afterAuth(value) {
    afterAuth = value;
  },
  get openAccount() {
    return accountScreen.openAccount;
  },
  showToast,
  api,
});
const accountScreen = createAccountScreen({
  identity,
  signIn,
  signOut,
  changeCredentials,
  resetPassword,
  updateAccount,
  offline,
  showModal,
  get account() {
    return identity.profile;
  },
  startQuickplay,
  $,
  showToast,
  get afterAuth() {
    return afterAuth;
  },
  set afterAuth(value) {
    afterAuth = value;
  },
  get openOnline() {
    return onlineScreen.openOnline;
  },
  requireAccount,
  TYPES,
  get openAppearance() {
    return storeScreen.openAppearance;
  },
  get openStore() {
    return storeScreen.openStore;
  },
  content,
});
const storeScreen = createStoreScreen({
  api,
  canReward: () =>
    fullLaunch &&
    mode === 'menu' &&
    !queue.current &&
    !match.session &&
    !friendLobby &&
    !soloCurrent &&
    !soloPending &&
    !hiddenPage() &&
    ads.canReward,
  rewardVideo: () => {
    adShield.textContent = 'Loading video…';
    return ads.reward();
  },
  updateAccount,
  get account() {
    return identity.profile;
  },
  get localAppearance() {
    return localAppearance;
  },
  showModal,
  get renderer() {
    return renderer;
  },
  content,
  $,
  get style() {
    return style;
  },
  saveAppearance,
  hideModal,
  showToast,
  offline,
  get openAccount() {
    return accountScreen.openAccount;
  },
});
const soloScreen = createSoloScreen({
  previewCourt(map) {
    renderer.setTheme(courtThemeId(map));
    renderer.preview = { angle: 0.32, zoom: 18.5, court: true };
  },
  updateAccount,
  requireAccount,
  get account() {
    return identity.profile;
  },
  showModal,
  content,
  THEMES,
  $,
  launchSolo,
  showToast,
  startLocal,
  startLab,
  hideModal,
  navigate,
  get soloCurrent() {
    return soloCurrent;
  },
  get soloReward() {
    return soloReward;
  },
  get soloDrill() {
    return soloDrill;
  },
  get state() {
    return state;
  },
  get renderer() {
    return renderer;
  },
  claimResult,
  goMenu,
  get showPlayer() {
    return accountScreen.showPlayer;
  },
});
const settingsScreen = createSettingsScreen({
  applyResolution,
  showModal,
  settings,
  $,
  persist,
  updateDiagnostics,
  fallbackRenderer,
  get renderer() {
    return renderer;
  },
  hideModal,
  content,
  get pendingBind() {
    return pendingBind;
  },
  set pendingBind(value) {
    pendingBind = value;
  },
  report,
  showToast,
});
const hudScreen = createHudScreen({
  settings,
  get state() {
    return state;
  },
  get local() {
    return local;
  },
  $,
  get mode() {
    return mode;
  },
  get updateSoloHud() {
    return soloScreen.updateSoloHud;
  },
  get soloCurrent() {
    return soloCurrent;
  },
  get soloReward() {
    return soloReward;
  },
  claimResult,
  get showSoloResult() {
    return soloScreen.showSoloResult;
  },
  get rankedSize() {
    return rankedSize;
  },
  get account() {
    return identity.profile;
  },
  showModal,
  get rankedMatch() {
    return rankedMatch;
  },
  get rankedReward() {
    return rankedReward;
  },
  startQuickplay,
  startLocal(practice = false) {
    if (arcadePaused || ads.blocked) return;
    if (
      (!fullLaunch && !snacks?.ad) ||
      practice ||
      mode !== 'ai' ||
      state.phase !== 'over' ||
      queue.current ||
      hiddenPage() ||
      friendLobby ||
      soloCurrent
    )
      return startLocal(practice);
    if (fullLaunch && completedCpuGames % 3 !== 0) return startLocal(false);
    adShield.textContent = 'Preparing rematch…';
    const previous = state;
    ads.request(() => {
      if (mode === 'ai' && state === previous) startLocal(false);
    });
  },
  rematchFriend,
  get friendlyMatch() {
    return !!friendLobby;
  },
  goMenu,
});
homeScreen = createHomeScreen({
  selectCourt(id) {
    field('map').value = id;
    setMap(id);
  },
  offline,
});
homeScreen.updateProfile(identity.profile);
homeScreen.updateCourt(field('map').value);
$('careerBtn').onclick = soloScreen.showStory;
$('labBtn').onclick = startLab;
$('appearanceBtn').onclick = storeScreen.openAppearance;
$('storeBtn').onclick = () => storeScreen.openStore();
$('accountBtn').onclick = () => accountScreen.openAccount();
$('quickBtn').onclick = soloScreen.openTraining;
$('homeCareer').onclick = soloScreen.showStory;
$('homeCPU').onclick = () => navigate('play');
$('homeQuickPlay').onclick = () => startLocal(false);
$('previewPractice').onclick = () => startLocal(true);
$('homeOnline').onclick = () => startQuickplay(1);
$('homeOnlineTeam').onclick = () => startQuickplay(2);
$('homeCourts').onclick = () => navigate('play');
$('courtBack').onclick = () => navigate('home');
$('playOnline').onclick = () => startQuickplay(1);
$('nav')
  .querySelectorAll('button')
  .forEach((b) => (b.onclick = () => navigate(b.dataset.nav || 'home')));
$('playAI').onclick = () => startLocal(false);
$('practiceBtn').onclick = () => startLocal(true);
$('onlineBtn').onclick = onlineScreen.openOnline;
$('settingsBtn').onclick = () => {
  if (navigation.kind !== 'solo-result') settingsScreen.openSettings();
};
$('map').onchange = () => setMap(field('map').value);
$('exitBtn').onclick = () => goMenu(!!queue.current);
$('closeModal').onclick = () => {
  pendingBind = null;
  if (queue.current && navigation.kind === 'quick-search') onlineScreen.minimizeSearch();
  else if (
    ['solo-result', 'connecting', 'friend-connecting', 'friend-lobby'].includes(navigation.kind)
  )
    goMenu();
  else hideModal();
};
$('introSkip').onclick = () => send({ type: 'skip-intro' });
$('cancelQueue').onclick = cancelQuickSearch;
$('queueDetails').onclick = onlineScreen.showSearch;
void platform.init().then(updateTouch);
window.addEventListener('keydown', (e) => {
  if (arcadePaused || ads.blocked) {
    e.preventDefault();
    return;
  }
  if (pendingBind) {
    e.preventDefault();
    if (!isBindingCode(e.code)) {
      showToast('Esta tecla no se puede asignar. Prueba otra.');
      return;
    }
    settings.keys[pendingBind] = e.code;
    pendingBind = null;
    persist();
    settingsScreen.bindings();
    return;
  }
  if (dialogFocus.trap(e)) return;
  if (replay.active) {
    if (e.code === 'Enter' || e.code === 'Escape') skipReplay();
    e.preventDefault();
    return;
  }
  if (e.code === 'Escape') {
    if (!modal.hidden) {
      if (queue.current && navigation.kind === 'quick-search') onlineScreen.minimizeSearch();
      else if (
        ['solo-result', 'connecting', 'friend-connecting', 'friend-lobby'].includes(navigation.kind)
      )
        goMenu();
      else hideModal();
    } else if (mode !== 'menu') settingsScreen.openSettings();
    return;
  }
  if (mode === 'menu' || !modal.hidden || isInterfaceControl(document.activeElement)) return;
  if (
    Object.values(settings.keys).includes(e.code) ||
    e.code === 'ShiftRight' ||
    e.code === 'AltRight'
  ) {
    e.preventDefault();
    keys.press(e.code, settings.keys);
    enableAudio();
  }
});
window.addEventListener('keyup', (e) => keys.release(e.code));
window.addEventListener('blur', clearInput);
document.addEventListener('pointerdown', enableAudio, { capture: true });
if (portalName !== 'gamesnacks')
  document.addEventListener('visibilitychange', () => {
    clearInput();
    syncAudio();
    if (document.hidden) hideReplay();
  });
window.addEventListener('resize', () => {
  renderer.resize();
  settingsScreen.updateResolutionStatus();
});
let canvasBindings = new AbortController();
bindCanvas();
function bindCanvas() {
  canvasBindings.abort();
  canvasBindings = new AbortController();
  const options = { signal: canvasBindings.signal };
  drag = null;
  canvas.tabIndex = -1;
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (mode === 'menu') return;
      canvas.focus({ preventScroll: true });
      drag = e.clientX;
      canvas.setPointerCapture(e.pointerId);
    },
    options,
  );
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (drag !== null) {
        renderer.yaw = Math.max(-0.8, Math.min(0.8, renderer.yaw + (e.clientX - drag) * 0.004));
        drag = e.clientX;
      }
    },
    options,
  );
  canvas.addEventListener('pointerup', () => (drag = null), options);
  canvas.addEventListener('pointercancel', () => (drag = null), options);
  canvas.addEventListener(
    'webglcontextlost',
    (e) => {
      e.preventDefault();
      fallbackRenderer('WebGL context lost');
    },
    options,
  );
}

/** @param {number} now @param {number} raw */
function advanceFrame(now, raw) {
  if (arcadePaused || ads.blocked) return;
  syncAudio();
  platform.setPlaying(
    mode !== 'menu' &&
      !hiddenPage() &&
      document.hasFocus() &&
      modal.hidden &&
      !replay.active &&
      state.phase !== 'intro' &&
      state.phase !== 'over',
  );
  if (queue.current) onlineScreen.updateQuickSearch();
  if (mode === 'online' && state.phase === 'intro')
    renderer.preview = { angle: Math.PI * 0.2 + state.time * 0.25, zoom: 5.7 };
  else if (mode === 'online' && renderer.preview) renderer.preview = null;
  const dt = Math.min(0.5, raw);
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
    // Network deadlines are authoritative; never pause the room for a replay.
    if (now - lastInputSent > 1000 / 30) {
      lastInputSent = now;
      send(match.inputCommand(replay.active ? blankInput() : input()));
    }
  } else if (modal.hidden && !replay.active && !hiddenPage() && document.hasFocus()) {
    diag.dropped += localRuntime.advance(
      state,
      raw,
      input,
      mode === 'ai' ? field('difficulty').value : null,
      () => {
        if (labTicks > 0) labTicks--;
        audioCues.observe(state);
        renderer.observeEvents(state);
        replay.record(state, now, false, !settings.reducedMotion && mode !== 'lab');
      },
    );
  } else localRuntime.reset();
  if (
    mode !== 'menu' &&
    !replay.active &&
    (now - lastHud >= 33 || state.players[local]?.charging)
  ) {
    lastHud = now;
    if (!touchRoot.hidden)
      touch.updateContext(
        state.ball.owner === local,
        state.players.length > 2,
        state.players[local]?.takeover >= 100,
      );
    hudScreen.renderHud();
  }
  if (match.session && now - lastPing > 1500) {
    lastPing = now;
    send({ type: 'ping', t: performance.now() });
  }
}
function drawFrame() {
  const now = performance.now();
  let t = performance.now();
  try {
    const highlight =
      mode !== 'menu' && modal.hidden && !settings.reducedMotion
        ? replay.sample(now, state, mode === 'online')
        : null;
    if (highlight) {
      if (!replayShowing) {
        clearInput();
        replayShowing = true;
        replayOverlay.hidden = false;
        document.body.classList.add('replay-active');
        updateTouch();
      }
      $('replayTitle').textContent = highlight.dunk
        ? 'DUNK!'
        : highlight.points === 3
          ? 'THREE POINTER'
          : 'BUCKET';
      $('replayProgress').style.width = highlight.progress * 100 + '%';
      renderer.render(highlight.state, local, style, highlight.camera);
    } else {
      if (replayShowing || replay.active) {
        // Focus returns only if the replay's skip button had focus.
        const focused = document.activeElement === $('skipReplay');
        hideReplay();
        if (focused && modal.hidden) canvas.focus({ preventScroll: true });
      }
      renderer.render(
        mode === 'online' ? snapshotView.sample(state, local, now) : state,
        local,
        style,
      );
    }
  } catch (e) {
    diag.errors.push(String(messageOf(e)).slice(0, 200));
    diag.errors = diag.errors.slice(-5);
    if (!renderer.software) fallbackRenderer(messageOf(e));
  }
  diag.renderMs = diag.renderMs * 0.9 + (performance.now() - t) * 0.1;
  frameCount++;
}

/** @param {number} rafFps @param {number} fps @param {number} ms */
function measureFrame(rafFps, fps, ms) {
  Object.assign(diag, { rafFps, fps, ms });
  renderer.adaptiveScale =
    !settings.adaptive || mode === 'menu'
      ? resolutionPolicy.reset()
      : resolutionPolicy.sample(fps, modal.hidden && !hiddenPage());
  updateDiagnostics();
}
const frameLoop = createFrameLoop({
  advance: advanceFrame,
  draw: drawFrame,
  inMenu: () => mode === 'menu',
  measure: measureFrame,
});

function startLab() {
  enableAudio();
  if (!queue.current) leaveRoom();
  setMap(field('map').value);
  setMode('lab', createGame({ ...localOptions(), practice: true }));
  if (queue.current) onlineScreen.revealQueue();
  let panel = $('labPanel');
  panel.innerHTML =
    '<h3>MOVE LAB</h3><div id="labCurrent"></div><p>Click a move or use its key. Chain moves during their cancel windows.</p><div class="moves"></div><button id="labReset" class="mode">RESET TO CHECK BALL</button>';
  for (let [k, m] of Object.entries(MOVES)) {
    let btn = document.createElement('button');
    btn.className = 'ghost';
    const binding = settings.keys[k];
    btn.textContent = binding ? m.label + ' / ' + binding.replace(/^Key|^Digit/g, '') : m.label;
    btn.onclick = () => {
      labPulse = k;
      labTicks = 6;
      btn.blur();
    };
    panel.querySelector('.moves')?.append(btn);
  }
  $('labReset').onclick = () => {
    state = createGame({ ...localOptions(), practice: true });
    hideReplay();
    replay.reset(state);
    clearInput();
    labPulse = '';
    labTicks = 0;
    localRuntime.reset();
    hudScreen.reset(state, local);
    renderer.resetEvents(state);
    audioCues.reset(state);
    canvas.focus({ preventScroll: true });
  };
  hudScreen.updateLab();
}

// Story, training and player identity are account-backed. Offline practice earns no online XP.
/** @param {() => void} next */
function requireAccount(next) {
  if (offline) {
    showModal(
      'account',
      previewBuild
        ? '<h2>ONLINE PROFILE REQUIRED</h2><p>This edition supports local matches and free practice.</p><button id="freePractice" class="primary">FREE PRACTICE</button>'
        : '<h2>ONLINE PROFILE REQUIRED</h2><p>Use the hosted website to save story, training and shared player progression. Offline practice is available without signing in.</p><button id="freePractice" class="primary">FREE PRACTICE</button>',
    );
    $('freePractice').onclick = () => startLocal(true);
    return false;
  }
  if (!identity.profile) {
    afterAuth = next;
    accountScreen.openAccount();
    return false;
  }
  return true;
}

/** @param {string} kind @param {string|number} index */
async function launchSolo(kind, index) {
  if (!requireAccount(() => launchSolo(kind, index))) return;
  if (queue.current) {
    showToast('Cancel Ranked search before starting this session.');
    return;
  }
  goMenu();
  enableAudio();
  let pending = (soloPending = { kind, index });
  showModal(
    'connecting',
    `<h2>LOADING ${kind.toUpperCase()}</h2><p>Preparing your player and the server-authoritative session.</p><button id="cancelSolo" class="mode">CANCEL</button>`,
  );
  $('cancelSolo').onclick = () => goMenu();
  try {
    await connect();
  } catch (e) {
    if (soloPending === pending) {
      goMenu();
      showToast(messageOf(e));
    }
  }
}

/** @param {string} tab */
function navigate(tab) {
  if (menu.dataset.menuScreen !== tab) {
    const scroll = menu.querySelector('.menu-inner');
    if (scroll instanceof HTMLElement) scroll.scrollTop = 0;
  }
  menu.dataset.menuScreen = tab;
  if (mode === 'menu') {
    renderer.preview =
      tab === 'home'
        ? { angle: 0.48, zoom: 16.8, hero: true, court: true }
        : tab === 'play'
          ? { angle: 0.32, zoom: 18.5, court: true }
          : null;
  }
  document.querySelectorAll('[data-screen]').forEach((el) => {
    if (el instanceof HTMLElement) el.hidden = el.dataset.screen !== tab;
  });
  if (tab === 'play') homeScreen?.updateCourt(field('map').value);
  $('nav')
    .querySelectorAll('button')
    .forEach((b) => {
      const active = b.dataset.nav === tab;
      b.classList.toggle('active', active);
      if (active) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
  if (tab === 'story') {
    navigate('home');
    soloScreen.showStory();
  }
  if (tab === 'training') {
    navigate('home');
    soloScreen.openTraining();
  }
  if (tab === 'online') {
    navigate('home');
    onlineScreen.openOnline();
  }
  if (tab === 'player') {
    navigate('home');
    accountScreen.showPlayer();
  }
  if (tab === 'store') {
    navigate('home');
    storeScreen.openStore();
  }
  if (tab === 'settings') {
    navigate('home');
    settingsScreen.openSettings();
  }
}
function updateHome() {
  homeScreen?.updateProfile(identity.profile);
  if (!$('homeRank')) return;
  $('homeRank').textContent = identity.profile ? identity.profile.division : 'UNRANKED';
  $('homePoints').textContent = identity.profile
    ? identity.profile.rp + ' RP · ' + identity.profile.ovr + ' OVR'
    : 'Sign in to compete';
  $('homeCoins').textContent = identity.profile
    ? identity.profile.hc.toLocaleString() + ' HC'
    : '0 HC';
  $('accountBtn').textContent = identity.profile
    ? (identity.profile.displayName || identity.profile.name).toUpperCase()
    : 'SIGN IN';
  if (mode === 'menu' && !['appearance', 'store-preview'].includes(navigation.kind))
    style[0] = identity.profile?.style || localAppearance;
}
/** @param {ReturnType<typeof appearance>} a */
async function saveAppearance(a) {
  localAppearance = appearance(a);
  try {
    storage.setItem('sh-appearance', JSON.stringify(localAppearance));
  } catch {}
  if (identity.profile) await identity.update('appearance', localAppearance);
  updateHome();
  style[0] = identity.profile?.style || localAppearance;
}

/** @param {string} reason */
function fallbackRenderer(reason) {
  if (renderer.software) return;
  let replacement = /** @type {HTMLCanvasElement} */ (canvas.cloneNode());
  canvas.replaceWith(replacement);
  canvas = replacement;
  renderer.useSoftware(canvas);
  applyResolution();
  diag.errors.push(reason);
  diag.renderer = 'Canvas 2D fallback';
  bindCanvas();
  showToast('Using software graphics fallback.');
}
function report() {
  let gl = renderer.gl,
    bounds = canvas.getBoundingClientRect();
  return {
    ...diag,
    appVersion: CLIENT_BUILD.version,
    clientBuild: readBuildDiagnostics(),
    renderPath: renderer.software ? 'Canvas 2D fallback' : 'WebGL',
    ...readGraphicsDriver(gl),
    contextCreation: contextDiagnostics,
    userAgent: navigator.userAgent,
    display: [screen.width, screen.height],
    viewport: [innerWidth, innerHeight],
    resolution: [canvas.width, canvas.height],
    canvasCss: [bounds.width, bounds.height],
    effectiveDpr: [
      bounds.width ? canvas.width / bounds.width : 0,
      bounds.height ? canvas.height / bounds.height : 0,
    ],
    dpr: devicePixelRatio,
    scale: renderer.adaptiveScale || 1,
    quality: settings.quality,
    resolutionPolicy: settings.adaptive ? 'automatic' : 'fixed',
    ping,
    physicsHz: TICK_HZ,
    protocol: location.protocol,
    contextLost: gl?.isContextLost() || false,
    initialError,
    webgl2Available: typeof WebGL2RenderingContext !== 'undefined',
  };
}
function updateDiagnostics() {
  settingsScreen.updateResolutionStatus();
  let d = $('diagnosticHud');
  if (!d) return;
  d.hidden = !settings.diagnostics;
  const graphics = document.getElementById('buildGraphics');
  if (!d.hidden || graphics) {
    let r = report();
    if (graphics) graphics.textContent = graphicsLabel(r);
    if (!d.hidden)
      d.textContent = `${r.fps} FPS · ${r.ms.toFixed(1)} ms\nStreet Hoops ${r.appVersion ?? 'source'}\nRender ${r.renderMs.toFixed(1)} ms · ${r.resolution.join('×')}\n${r.renderer}\n${r.quality} · ${r.ping ?? '—'} ms ping · dropped ${r.dropped.toFixed(2)} s`;
  }
}

window.addEventListener('error', (e) => {
  diag.errors.push(String(messageOf(e)).slice(0, 200));
  diag.errors = diag.errors.slice(-5);
});
window.addEventListener('unhandledrejection', (e) => {
  diag.errors.push(String(e.reason).slice(0, 200));
  diag.errors = diag.errors.slice(-5);
});
if (portalName !== 'gamesnacks')
  document.addEventListener('visibilitychange', () => {
    frameLoop.resetClock();
    localRuntime.reset();
    if (hiddenPage()) void identity.flushSettings().catch(settingsSaveFailed);
  });

window.addEventListener('pagehide', (event) => {
  void identity.flushSettings().catch(settingsSaveFailed);
  if (event.persisted) return;
  stopWatchingResetLinks();
  canvasBindings.abort();
  frameLoop.stop();
  clearTimeout(toastTimer);
  transport.close();
  friends.dispose();
  platform.dispose();
  disposeAudio();
  renderer.dispose();
});

// Read-only debugging surface.
Object.assign(window, {
  streetHoops: {
    profile: () => (identity.profile ? structuredClone(identity.profile) : null),
    drill: () => (soloDrill ? structuredClone(soloDrill) : null),
    snapshot: () => structuredClone(state),
    mode: () => mode,
    frames: () => frameCount,
    graphics: () => (renderer.software ? 'software' : 'webgl'),
    diagnostics: () => structuredClone(report()),
  },
});
let invite = new URLSearchParams(location.search).get('team');
if (!platformBuild && invite && /^(?:[a-z0-9_]{3,24}|cg\.[a-f0-9]{20})$/.test(invite))
  preferredPartner = invite;
const stopWatchingResetLinks = platformBuild
  ? () => {}
  : watchResetLinks({
      events: window,
      readUrl: () => location.href,
      replaceUrl: (url) => history.replaceState(history.state, '', url),
      onReset(token) {
        recoveryToken = token;
        accountScreen.openReset(token);
      },
    });
frameLoop.start();
navigate('home');
updateHome();
updateDiagnostics();
if (recoveryToken !== null) accountScreen.openReset(recoveryToken);
restoreAccount()
  .then(() => {
    if (platformBuild && (!partner || provider === 'gamepix')) void friends.start();
    if (platformUser)
      void platformUser
        .listen(() => {
          if (!identity.platformPrompting)
            void identity.refreshPlatform().catch((error) => showToast(messageOf(error)));
        })
        .catch((error) => showToast(messageOf(error)));
    if (recoveryToken === null && preferredPartner) onlineScreen.openOnline();
  })
  .catch((e) => showToast(messageOf(e)));
