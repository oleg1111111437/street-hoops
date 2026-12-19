import { teamOf } from '../../simulation.js';
import { MAX_SHOT_CHARGE } from '../../shared/game/config.js';
import { esc } from './ui.js';
import { MOVES, movePhase } from '../../motion.js';
import { createPlayFeedback, controlHints, keyLabel } from '../play-feedback.js';

/** @param {import('./types.js').HudContext} ctx */
export function createHudScreen(ctx) {
  const playFeedback = createPlayFeedback();
  let lastHints = '';

  /** @param {{key: string, label: string}[]} hints */
  function hintHtml(hints) {
    return hints.map(({ key, label }) => `<kbd>${esc(key)}</kbd> ${esc(label)}`).join(' ');
  }

  function updateControls() {
    const hints = controlHints(ctx.state, ctx.local, ctx.settings.keys);
    const html = [hintHtml(hints.movement), hintHtml(hints.action), hintHtml(hints.team)];
    const signature = html.join('|');
    if (signature === lastHints) return;
    lastHints = signature;
    ctx.$('movementHelp').innerHTML = html[0];
    ctx.$('actionHelp').innerHTML = html[1];
    ctx.$('teamHelp').innerHTML = html[2];
  }

  function renderHud() {
    let p = ctx.state.players[ctx.local];
    ctx.$('introSkip').hidden = ctx.state.phase !== 'intro';
    ctx.$('score0').textContent = String(ctx.state.score[0]);
    ctx.$('score1').textContent = String(ctx.state.score[1]);
    ctx.$('shotclock').textContent = ctx.state.practice ? '∞' : String(Math.ceil(ctx.state.clock));
    ctx.$('shotclock').classList.toggle('danger', ctx.state.clock < 5 && !ctx.state.practice);
    ctx.$('notice').hidden = ctx.state.eventT <= 0;
    ctx.$('notice').textContent = ctx.state.event;
    ctx
      .$('notice')
      .classList.toggle(
        'green',
        ctx.state.noticeKind === 'score' || ctx.state.noticeKind === 'perfect',
      );
    ctx.$('stamina').style.width = `${p.stamina}%`;
    ctx.$('staminaText').textContent = String(Math.round(p.stamina));
    ctx.$('takeover').style.width = `${p.takeover}%`;
    ctx.$('takeText').textContent =
      p.boostT > 0
        ? Math.ceil(p.boostT) + 's ACTIVE'
        : p.takeover >= 100
          ? keyLabel(ctx.settings.keys.boost) + ' / READY'
          : Math.round(p.takeover) + '%';
    if (p.boostT > 0) ctx.$('takeover').style.width = (p.boostT / 12) * 100 + '%';
    ctx.$('possession').textContent =
      ctx.state.ball.owner === ctx.local
        ? 'YOUR BALL'
        : ctx.state.ball.owner < 0
          ? 'LOOSE BALL'
          : teamOf(ctx.state.ball.owner) === teamOf(ctx.local)
            ? 'TEAM BALL · GET OPEN'
            : 'DEFEND THE BASKET';
    const meter = playFeedback.sample(ctx.state, ctx.local, ctx.mode, performance.now());
    const shotUI = ctx.$('shotUI');
    shotUI.hidden = !meter.visible;
    shotUI.dataset.phase = meter.phase;
    shotUI.dataset.tone = meter.tone;
    ctx.$('meterTitle').textContent = meter.title;
    ctx.$('meterHint').textContent = meter.hint;
    const window = meter.window;
    const zone = ctx.$('meterZone');
    zone.hidden = !window;
    if (window) {
      const start = Math.max(0, window[0]);
      const end = Math.min(MAX_SHOT_CHARGE, window[1]);
      zone.style.left = (100 * start) / MAX_SHOT_CHARGE + '%';
      zone.style.width = (100 * (end - start)) / MAX_SHOT_CHARGE + '%';
    }
    const width = meter.percent;
    ctx.$('meterFill').style.width = width + '%';
    ctx.$('meterMarker').style.left = width + '%';
    ctx.$('meterPercent').textContent = Math.round(width) + '%';
    updateControls();
    if (ctx.mode === 'lab') updateLab();
    ctx.updateSoloHud();
    if (ctx.state.phase === 'over') showResults();
  }

  function showResults() {
    if (ctx.soloCurrent) {
      if (ctx.soloReward) ctx.showSoloResult();
      return;
    }
    if (!ctx.claimResult()) return;
    let p = ctx.state.players[ctx.local],
      team = teamOf(ctx.local),
      s = p.stats,
      rank = ctx.rankedSize === 2 ? ctx.account?.team : ctx.account;
    ctx.showModal(
      'results',
      `<div class="eyebrow">${ctx.rankedMatch && ctx.mode === 'online' ? 'RANKED ' + ctx.rankedSize + 'V' + ctx.rankedSize : 'MATCH COMPLETE'}</div><h2>${ctx.state.winner === team ? 'VICTORY' : 'DEFEAT'}</h2><div class="result">${ctx.state.score[team]} : ${ctx.state.score[1 - team]}</div><div class="career-metrics totals">${[
        ['FG', s.made + '/' + s.shots],
        ['STEALS', s.steals],
        ['BLOCKS', s.blocks],
        ['ASSISTS', s.assists || 0],
        ['PASSES', s.passes || 0],
      ]
        .map(([k, v]) => `<div><span>${k}</span><strong>${v}</strong></div>`)
        .join(
          '',
        )}</div>${ctx.mode === 'online' && ctx.rankedMatch ? `<div class="career-metrics"><div><span>RANK POINTS</span><strong>${ctx.rankedReward ? (ctx.rankedReward.delta >= 0 ? '+' : '') + ctx.rankedReward.delta : '—'}</strong></div><div><span>HOOPS COINS</span><strong>${ctx.rankedReward ? '+' + ctx.rankedReward.coins : '—'}</strong></div></div><p>${ctx.rankedReward ? esc(ctx.rankedReward.division) + ' · ' + (rank?.rp || 0) + ' RP · ' + esc(ctx.rankedReward.bonuses.join(', ')) + (ctx.rankedReward.eligible ? '' : ' · Result not reward eligible') : 'Awaiting server result'}</p>` : ''}<button id="rematch" class="primary">${ctx.friendlyMatch ? 'REMATCH WITH FRIENDS' : ctx.mode === 'online' ? 'FIND NEXT RANKED MATCH' : 'REMATCH'}</button><button id="backMenu" class="mode">MAIN MENU</button>`,
    );
    ctx.$('rematch').onclick = () =>
      ctx.friendlyMatch
        ? ctx.rematchFriend?.()
        : ctx.mode === 'online'
          ? ctx.startQuickplay(ctx.rankedSize)
          : ctx.startLocal(false);
    ctx.$('backMenu').onclick = ctx.goMenu;
  }

  function updateLab() {
    let p = ctx.state.players[0],
      m = MOVES[/** @type {keyof typeof MOVES} */ (p.action)];
    ctx.$('labCurrent').textContent =
      (m?.label || p.action.toUpperCase()) +
      '  ·  ' +
      (m ? Math.round(movePhase(p) * 100) + '%' : '') +
      '  ·  HAND ' +
      (p.hand > 0 ? 'R' : 'L') +
      '  ·  COMBO ' +
      (p.comboT > 0 ? p.combo : 0);
  }
  return {
    renderHud,
    showResults,
    updateLab,
    /** @param {import('./types.js').HudContext['state']} state @param {number} local */
    reset(state, local) {
      playFeedback.reset(state, local);
      lastHints = '';
      ctx.$('shotUI').hidden = true;
      ctx.$('shotUI').dataset.phase = 'idle';
    },
  };
}
