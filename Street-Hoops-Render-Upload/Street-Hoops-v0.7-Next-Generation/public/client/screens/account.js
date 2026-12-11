import { button } from './ui.js';
import { field } from './ui.js';
import { esc, messageOf, runScreenAction } from './ui.js';
import { spent, BUILD_BUDGET, ARCHETYPES, ATTRS } from '../../progress.js';

/** @param {import('./types.js').AccountContext} ctx */
export function createAccountScreen(ctx) {
  function openAccount(autoQueue = false, message = '') {
    autoQueue = autoQueue === true;
    if (ctx.offline) {
      ctx.showModal(
        'account',
        '<h2>ONLINE ACCOUNT</h2><p>Open the hosted game website to register or sign in. The standalone file supports free practice and offline CPU matches.</p>',
      );
      return;
    }
    if (ctx.account) {
      if (autoQueue) {
        ctx.startQuickplay();
        return;
      }
      ctx.showModal(
        'account',
        `<div class="eyebrow">PLAYER ACCOUNT</div><h2>${esc(ctx.account.name)}</h2><p>${esc(ctx.account.division)} · ${ctx.account.rp} RP · ${ctx.account.hc} HC</p><p>Season ${esc(ctx.account.season || 'Open ladder')} · ${ctx.account.placement} placements remaining</p><p>Your player, story, training, ranks and inventory are stored on this server.</p><button id="signOut" class="mode">SIGN OUT</button>`,
      );
      const signOut = button('signOut');
      signOut.onclick = async () => {
        signOut.disabled = true;
        try {
          if ((await ctx.signOut()) && signOut.isConnected) openAccount();
        } catch (error) {
          ctx.showToast(messageOf(error));
        } finally {
          signOut.disabled = false;
        }
      };
      return;
    }
    const active = ctx.showModal(
      'account',
      `<div class="eyebrow">COMPETITIVE IDENTITY</div><h2>${autoQueue ? 'SIGN IN TO PLAY RANKED' : 'JOIN THE LEAGUE.'}</h2><p>${autoQueue ? 'Create your account once. After signing in, ranked matchmaking starts automatically.' : 'Your account keeps your rank, coins and inventory.'}</p><label>USERNAME<input id="accountName" maxlength="24" autocomplete="username" placeholder="3–24 letters, numbers or _"></label><label>PASSWORD<input id="accountPassword" type="password" maxlength="128" autocomplete="current-password" placeholder="At least 8 characters"></label><p class="note">Use a unique password. Public deployments require HTTPS.</p><p id="accountStatus" role="status" aria-live="polite">${esc(message)}</p><button class="primary" id="signIn">${autoQueue ? 'SIGN IN & PLAY' : 'SIGN IN'}</button><button class="mode" id="register">${autoQueue ? 'CREATE ACCOUNT & PLAY' : 'CREATE ACCOUNT'}</button>`,
    );
    const next = ctx.afterAuth;
    ctx.afterAuth = null;
    const formStatus = ctx.$('accountStatus'),
      buttons = [button('signIn'), button('register')];
    for (let [id, route] of [
      ['signIn', 'login'],
      ['register', 'register'],
    ])
      ctx.$(id).onclick = async () => {
        let name = field('accountName').value.trim(),
          password = field('accountPassword').value;
        if (!/^[a-zA-Z0-9_]{3,24}$/.test(name) || password.length < 8) {
          formStatus.textContent =
            'Use 3–24 letters, numbers or underscore and a password of at least 8 characters.';
          return;
        }
        buttons.forEach((b) => (b.disabled = true));
        formStatus.textContent = route === 'register' ? 'Creating your account…' : 'Signing in…';
        try {
          if ((await ctx.signIn(route, name, password)) && active()) {
            if (autoQueue) ctx.startQuickplay();
            else if (next) next();
            else ctx.openOnline();
          }
        } catch (e) {
          formStatus.textContent = messageOf(e);
        } finally {
          buttons.forEach((b) => (b.disabled = false));
        }
      };
  }

  function showPlayer() {
    if (!ctx.requireAccount(showPlayer)) return;
    const profile = ctx.account;
    if (!profile) return;
    let g = profile.progress;
    const active = ctx.showModal(
      'player',
      `<div class="career-top"><div><div class="eyebrow">ONE PLAYER / ALL MODES</div><h2>${esc(ctx.account.name)}</h2><p>${g.xp} XP · ${g.points} skill points · ${spent(g)}/${BUILD_BUDGET} build budget</p></div><div class="ovr"><strong>${ctx.account.ovr}</strong><small>OVERALL</small></div></div><label>PLAY STYLE<select id="buildType">${ARCHETYPES.map((k) => `<option value="${k}" ${g.type === k ? 'selected' : ''}>${ctx.TYPES[k].name}</option>`).join('')}</select></label><p class="note">Training and story use your full build. Ranked uses the same build with capped attribute bonuses (up to 9.75% per modifier). Choose your strengths: the build budget prevents maxing every attribute.</p><button class="mode" id="playerLooks">EDIT APPEARANCE</button><button class="mode" id="playerShop">INVENTORY / STORE</button><div class="career-grid two attrs">${Object.entries(
        ATTRS,
      )
        .map(
          ([k, label]) =>
            `<article class="career-attr"><div><span>${label}</span><strong>${g.attributes[k]}</strong></div><div class="career-progress"><i style="width:${g.attributes[k]}%"></i></div><button class="ghost" data-up="${k}" ${g.points <= 0 || g.attributes[k] >= 99 || spent(g) >= BUILD_BUDGET ? 'disabled' : ''}>+1 ATTRIBUTE</button></article>`,
        )
        .join('')}</div>`,
    );
    const build = field('buildType');
    build.onchange = () =>
      runScreenAction(
        build,
        () => ctx.updateAccount('build', { type: build.value }),
        active,
        showPlayer,
        ctx.showToast,
      );
    ctx.$('playerLooks').onclick = ctx.openAppearance;
    ctx.$('playerShop').onclick = () => ctx.openStore();
    /** @type {NodeListOf<HTMLButtonElement>} */ (
      ctx.content.querySelectorAll('button[data-up]')
    ).forEach(
      (b) =>
        (b.onclick = async () => {
          await runScreenAction(
            b,
            () => ctx.updateAccount('upgrade', { key: b.dataset.up }),
            active,
            showPlayer,
            ctx.showToast,
          );
        }),
    );
  }
  return { openAccount, showPlayer };
}
