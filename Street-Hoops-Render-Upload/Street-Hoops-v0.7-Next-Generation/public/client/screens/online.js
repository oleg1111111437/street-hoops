import { field } from './ui.js';
import { esc, messageOf } from './ui.js';

/** @param {import('./types.js').OnlineContext} ctx */
export function createOnlineScreen(ctx) {
  /** @param {string} reason */
  function showQuickEnd(reason) {
    ctx.showModal(
      'quick-end',
      `<div class="eyebrow">ONLINE / RANKED</div><h2>FIND ANOTHER MATCH</h2><p role="status">${esc(reason)}</p><button id="retryQuick" class="primary">PLAY RANKED ${ctx.rankedSize}V${ctx.rankedSize}</button><button id="quickBack" class="mode">MAIN MENU</button>`,
    );
    ctx.$('retryQuick').onclick = () => ctx.startQuickplay(ctx.rankedSize);
    ctx.$('quickBack').onclick = ctx.goMenu;
  }

  function updateQuickSearch() {
    if (!ctx.queue.current) return;
    let seconds = Math.floor((performance.now() - ctx.queue.current.started) / 1000),
      clock =
        String(Math.floor(seconds / 60)).padStart(2, '0') +
        ':' +
        String(seconds % 60).padStart(2, '0'),
      found = `${ctx.queue.current.found || 1}/${ctx.queue.current.needed} eligible players`;
    if (document.getElementById('searchClock')) {
      ctx.$('searchClock').textContent = clock;
      ctx.$('searchStatus').textContent = ctx.queue.current.phase;
      ctx.$('searchFound').textContent = found;
      ctx.$('searchHint').textContent =
        seconds >= 20
          ? 'No full match yet. The rating and build search widens while you wait. Repeated opponents are limited.'
          : 'The match starts automatically once enough eligible real players join.';
    }
    if (!ctx.$('queueBanner').hidden)
      ctx.$('queueText').textContent =
        `RANKED ${ctx.queue.current.size}V${ctx.queue.current.size} · ${found} · ${clock}`;
  }

  function revealQueue() {
    ctx.$('queueBanner').hidden = false;
    updateQuickSearch();
  }

  function minimizeSearch() {
    ctx.hideModal();
    revealQueue();
  }

  function showSearch() {
    let q = ctx.queue.current;
    if (!q) return;
    if (!ctx.account) return;
    const profile = ctx.account;
    let rank = q.size === 2 ? profile.team : profile;
    ctx.showModal(
      'quick-search',
      `<div class="eyebrow">ONLINE / RANKED ${q.size}V${q.size}</div><div class="search-visual" aria-hidden="true"><div class="search-ring"></div><span>${q.size}V${q.size}</span></div><h2>SEARCHING FOR PLAYERS</h2><div class="search-info" role="status"><span id="searchStatus">Connecting…</span><strong id="searchClock">00:00</strong></div><p id="searchFound"></p><p id="searchHint"></p><p class="note">${esc(rank.division)} · ${rank.rp} RP · ${profile.ovr} OVR · Real opponents only${q.partner ? ` · Teammate: ${esc(q.partner)} (mutual request required)` : ''}</p><button id="queuePractice" class="primary">PRACTICE WHILE WAITING</button><button id="queueProfile" class="ghost">VIEW PROFILE</button><div id="queueProfileInfo" hidden></div><button id="cancelQuick" class="mode">CANCEL SEARCH</button>`,
    );
    ctx.$('cancelQuick').onclick = ctx.cancelQuickSearch;
    ctx.$('queuePractice').onclick = ctx.practiceWhileWaiting;
    ctx.$('queueProfile').onclick = () => {
      let el = ctx.$('queueProfileInfo');
      el.hidden = !el.hidden;
      el.textContent = `${profile.displayName || profile.name} · ${profile.ovr} OVR · ${profile.hc} HC · ${profile.progress.xp} XP · ${rank.wins} W / ${rank.losses} L`;
    };
    updateQuickSearch();
  }

  function openOnline() {
    if (ctx.offline && ctx.preview) {
      ctx.showModal(
        'online',
        '<h2>RANKED ONLINE</h2><p>Ranked 1v1, Ranked 2v2 and private friend matches require the configured game server. This developer preview has local matches only.</p><button id="previewBack" class="primary">BACK TO MENU</button>',
      );
      ctx.$('previewBack').onclick = ctx.goMenu;
      return;
    }
    if (ctx.offline) {
      ctx.showModal(
        'online',
        `<h2>RANKED ONLINE</h2><p>Open the hosted website to play against real opponents and save your progress.</p><button id="hostedLink" class="primary">OPEN ONLINE WEBSITE</button>`,
      );
      ctx.$('hostedLink').onclick = () => (location.href = 'https://street-hoops.onrender.com');
      return;
    }
    ctx.showModal(
      'online',
      `<div class="eyebrow">MULTIPLAYER / COMPETITIVE</div><h2>RANKED ARENA.</h2><p>${ctx.account ? esc(ctx.account.displayName || ctx.account.name) + ' · ' + ctx.account.ovr + ' OVR · ' + ctx.account.hc + ' HC' : 'Sign in once to compete and save your progress.'}</p><div class="career-grid two"><article class="career-feature"><span class="career-overline">SOLO DUEL</span><h3>RANKED 1V1</h3><p>${ctx.account ? esc(ctx.account.division) + ' · ' + ctx.account.rp + ' RP' : 'Placement matches'}</p><button class="primary" id="rankedQueue">PLAY 1V1</button></article><article class="career-feature"><span class="career-overline">TEAM BATTLE</span><h3>RANKED 2V2</h3><p>${ctx.account ? esc(ctx.account.team.division) + ' · ' + ctx.account.team.rp + ' RP' : 'Independent team rank'}</p><label>OPTIONAL TEAMMATE USERNAME<input id="teammateName" maxlength="24" placeholder="Leave empty for solo queue" value="${esc(ctx.preferredPartner)}"></label><button class="primary" id="rankedTeam">PLAY 2V2</button><button class="ghost" id="teamInvite">COPY TEAM INVITE LINK</button></article></div><p class="note">Only real players. Automatic teammate assignment in 2v2. B pass · N bounce pass · M lob · Y screen.</p>${ctx.platform && !ctx.noInvites ? `<div class="career-grid two"><button id="friendOne" class="ghost">FRIENDS 1V1</button><button id="friendTwo" class="ghost">FRIENDS 2V2</button></div><p class="note">Private friend matches do not award RP or coins.</p>` : ''}<button class="ghost" id="onlineAccount">${ctx.account ? 'ACCOUNT' : 'SIGN IN / CREATE ACCOUNT'}</button><button class="ghost" id="leaderBtn">1V1 LEADERBOARD</button><button class="ghost" id="teamLeaderBtn">2V2 LEADERBOARD</button><button class="ghost" id="historyBtn">HISTORY</button>`,
    );
    if (ctx.platform) {
      ctx.$('teammateName').closest('label')?.setAttribute('hidden', '');
      ctx.$('teamInvite').hidden = true;
      ctx.preferredPartner = '';
      if (!ctx.noInvites)
        ctx.$('friendOne').onclick = () =>
          ctx.startFriend?.({ type: 'friend-create', teamSize: 1 });
      if (!ctx.noInvites)
        ctx.$('friendTwo').onclick = () =>
          ctx.startFriend?.({ type: 'friend-create', teamSize: 2 });
    }
    ctx.$('rankedQueue').onclick = () => ctx.startQuickplay(1);
    ctx.$('rankedTeam').onclick = () => {
      ctx.preferredPartner = ctx.platform ? '' : field('teammateName').value.trim().toLowerCase();
      ctx.startQuickplay(2);
    };
    ctx.$('teamInvite').onclick = async () => {
      if (!ctx.account) {
        ctx.afterAuth = openOnline;
        ctx.openAccount();
        return;
      }
      let u = new URL(location.href);
      u.searchParams.set('team', ctx.account.name);
      try {
        await navigator.clipboard.writeText(u.href);
        ctx.showToast('Invite copied. Enter your friend’s username and press PLAY 2V2.');
      } catch {
        let input = field('teammateName');
        input.value = ctx.preferredPartner;
        ctx.showToast('Share this invite URL: ' + u.href);
      }
    };
    ctx.$('onlineAccount').onclick = () => ctx.openAccount();
    ctx.$('leaderBtn').onclick = () => openLeaderboard(1);
    ctx.$('teamLeaderBtn').onclick = () => openLeaderboard(2);
    ctx.$('historyBtn').onclick = openHistory;
  }

  /** @param {Record<string, any>} lobby */
  function showFriendLobby(lobby) {
    ctx.showModal(
      'friend-lobby',
      `<div class="eyebrow">PRIVATE / FRIENDLY ${lobby.teamSize}V${lobby.teamSize}</div><h2>PLAY WITH FRIENDS</h2><p>${lobby.members.length}/${lobby.teamSize * 2} players. No Ranked rewards.</p><ul>${lobby.members.map((/** @type {{name:string,ready:boolean}} */ member) => `<li>${esc(member.name)} · ${member.ready ? 'READY' : 'WAITING'}</li>`).join('')}</ul><button id="friendInvite" class="primary" ${lobby.joinable ? '' : 'disabled'}>COPY INVITE LINK</button><input id="friendLink" aria-label="Invite link" readonly hidden><button id="friendReady" class="ghost">READY / REMATCH</button><button id="friendLeave" class="mode">LEAVE ROOM</button>`,
    );
    ctx.$('friendInvite').onclick = async () => {
      const link = ctx.inviteFriend?.(lobby.lobby);
      if (!link) {
        ctx.showToast('Invite link is unavailable in this environment.');
        return;
      }
      const input = field('friendLink');
      input.hidden = false;
      input.value = link;
      try {
        await navigator.clipboard.writeText(link);
        ctx.showToast('Invite copied.');
      } catch {
        input.focus();
      }
    };
    ctx.$('friendReady').onclick = () => ctx.readyFriend?.();
    ctx.$('friendLeave').onclick = ctx.goMenu;
  }
  async function openLeaderboard(size = 1) {
    try {
      const revision = ctx.viewRevision();
      const { leaders } = /** @type {{leaders: Record<string, any>[]}} */ (
        await ctx.api('leaderboard?mode=' + size)
      );
      if (revision !== ctx.viewRevision()) return;
      ctx.showModal(
        'leaderboard',
        `<div class="career-overline">OPEN LADDER / RANKED ${size}V${size}</div><h2>LEADERBOARD.</h2><table><thead><tr><th>PLAYER</th><th>DIVISION</th><th>RP</th><th>W–L</th></tr></thead><tbody>${leaders.map((p, i) => `<tr><td>${i + 1}. ${esc(p.displayName || p.name)}</td><td>${esc(p.division)}</td><td>${p.rp}</td><td>${p.wins}–${p.losses}</td></tr>`).join('')}</tbody></table><button id="backOnline" class="mode">BACK TO ONLINE</button>`,
      );
      ctx.$('backOnline').onclick = openOnline;
    } catch (e) {
      ctx.showToast(messageOf(e));
    }
  }

  function openHistory() {
    if (!ctx.account) return ctx.openAccount();
    ctx.showModal(
      'history',
      `<h2>RANKED HISTORY</h2><p>Season ${esc(ctx.account.season || 'Open ladder')} · ${ctx.account.seasonHistory?.length || 0} previous seasons</p><p>${ctx.account.wins} W / ${ctx.account.losses} L · ${ctx.account.placement} placements remaining · Peak ${ctx.account.peak} RP</p>${
        [...ctx.account.history, ...ctx.account.team.history]
          .sort((a, b) => b.date.localeCompare(a.date))
          .map(
            (h) =>
              `<article class="career-history"><strong>${h.mode === 2 ? '2V2' : '1V1'} · ${h.win ? 'WIN' : 'LOSS'} vs ${esc(h.opponent)}</strong><span>${esc(h.score)}</span><p>${h.delta >= 0 ? '+' : ''}${h.delta} RP · +${h.coins} HC${h.forfeit ? ' · Forfeit' : ''}</p></article>`,
          )
          .join('') || '<p>Play your first ranked match.</p>'
      }${(ctx.account.seasonHistory || []).map((/** @type {Record<string, any>} */ h) => `<p>${esc(h.season)} · ${esc(h.division)} · ${h.rp} RP · ${h.wins}–${h.losses}</p>`).join('')}<button id="backOnline" class="mode">BACK TO ONLINE</button>`,
    );
    ctx.$('backOnline').onclick = openOnline;
  }
  return {
    showQuickEnd,
    showFriendLobby,
    updateQuickSearch,
    revealQueue,
    minimizeSearch,
    showSearch,
    openOnline,
    openLeaderboard,
    openHistory,
  };
}
