import { button, field, esc, messageOf, runScreenAction } from './ui.js';
import { spent, BUILD_BUDGET, ARCHETYPES, ATTRS } from '../../progress.js';

/** @param {import('./types.js').AccountContext} ctx */
export function createAccountScreen(ctx) {
  let wantsQueue = false;
  /** @type {(() => void)|null} */
  let continuation = null;
  /** @type {string|null} */
  let resetToken = null;

  /** A real form supports Enter, autofill and the browser's own password manager. */
  /** @param {() => boolean} active @param {string} pending @param {() => Promise<void>} action */
  function bindForm(active, pending, action) {
    const form = /** @type {HTMLFormElement} */ (ctx.$('accountForm'));
    const status = ctx.$('accountStatus');
    const controls = /** @type {NodeListOf<HTMLButtonElement>} */ (
      ctx.content.querySelectorAll('button')
    );
    let busy = false;
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (busy || !form.reportValidity()) return;
      busy = true;
      form.setAttribute('aria-busy', 'true');
      controls.forEach((control) => (control.disabled = true));
      status.textContent = pending;
      try {
        await action();
      } catch (error) {
        if (active()) status.textContent = messageOf(error);
      } finally {
        busy = false;
        form.removeAttribute('aria-busy');
        controls.forEach((control) => (control.disabled = false));
      }
    };
  }

  /** @param {string} [message] */
  function profileScreen(message = '') {
    if (!ctx.account) return;
    if (ctx.identity.platform) {
      ctx.showModal(
        'account',
        `<h2>${esc(ctx.account.displayName || ctx.account.name)}</h2><p>${esc(ctx.account.division)} · ${ctx.account.rp} RP · ${ctx.account.hc} HC</p><p>Connected to your CrazyGames account. Your progress is saved on the Street Hoops server.</p>`,
      );
      return;
    }
    const active = ctx.showModal(
      'account',
      `<div lang="es"><div class="eyebrow">CUENTA DE JUGADOR</div><h2>${esc(ctx.account.displayName || ctx.account.name)}</h2><p>${esc(ctx.account.division)} · ${ctx.account.rp} RP · ${ctx.account.hc} HC</p><p>Tu jugador, historia, entrenamiento, rangos, inventario y ajustes se guardan en este servidor.</p><p>Correo: <strong>${esc(ctx.identity.details?.email || 'Todavía no has añadido un correo')}</strong></p><p class="note">${ctx.identity.details?.email ? 'Este es el correo asociado a tu cuenta.' : 'Las cuentas anteriores conservan su progreso. Añade un correo para poder recuperar el acceso.'}</p><p id="accountStatus" role="status" aria-live="polite">${esc(message)}</p><button id="editEmail" class="mode" type="button">${ctx.identity.details?.email ? 'CAMBIAR CORREO' : 'AÑADIR CORREO'}</button><button id="changePassword" class="mode" type="button">CAMBIAR CONTRASEÑA</button><button id="signOut" class="mode" type="button">CERRAR SESIÓN</button></div>`,
    );
    ctx.$('editEmail').onclick = () => credentialScreen('email');
    ctx.$('changePassword').onclick = () => credentialScreen('password');
    const signOut = button('signOut');
    signOut.onclick = async () => {
      if (signOut.disabled) return;
      signOut.disabled = true;
      try {
        if ((await ctx.signOut()) && active()) accessScreen('login', 'Has cerrado la sesión.');
      } catch (error) {
        if (active()) ctx.$('accountStatus').textContent = messageOf(error);
      } finally {
        signOut.disabled = false;
      }
    };
  }

  /** @param {'login'|'register'} mode @param {string} [message] */
  function accessScreen(mode, message = '') {
    if (ctx.identity.platform) {
      const active = ctx.showModal(
        'account',
        '<h2>PLAY WITH YOUR CRAZYGAMES ACCOUNT</h2><p>Sign in to save progress and compete in Ranked. You can play CPU or practice without an account.</p><button class="primary" id="crazyLogin">LOGIN WITH CRAZYGAMES</button><p id="accountStatus" role="status"></p>',
      );
      const login = button('crazyLogin');
      login.onclick = async () => {
        if (login.disabled) return;
        login.disabled = true;
        try {
          if (!(await ctx.identity.platformLogin()) || !active()) return;
          if (wantsQueue) await ctx.startQuickplay();
          else if (continuation) {
            const next = continuation;
            continuation = null;
            next();
          } else profileScreen();
        } catch (error) {
          if (active()) ctx.$('accountStatus').textContent = messageOf(error);
        } finally {
          login.disabled = false;
        }
      };
      return;
    }
    const registering = mode === 'register';
    const active = ctx.showModal(
      'account',
      `<div lang="es"><div class="eyebrow">TU CUENTA DE STREET HOOPS</div><h2>${registering ? 'CREAR CUENTA' : 'INICIAR SESIÓN'}</h2><p>${wantsQueue ? 'Entra para buscar un partido Ranked.' : 'Usa la misma cuenta para recuperar tu progreso en otro navegador o dispositivo.'}</p><form id="accountForm" method="post" action="/api/account/${mode}" autocomplete="on"><label for="accountName">${registering ? 'NOMBRE DE USUARIO' : 'USUARIO O CORREO'}</label><input id="accountName" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="${registering ? 24 : 254}" ${registering ? 'minlength="3" pattern="[a-zA-Z0-9_]{3,24}" title="Entre 3 y 24 letras, números o guion bajo" placeholder="Tu nombre de jugador"' : 'placeholder="Tu usuario o correo"'}>${registering ? '<label for="accountEmail">CORREO ELECTRÓNICO</label><input id="accountEmail" name="email" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" required maxlength="254" placeholder="tu@correo.com">' : ''}<label for="accountPassword">CONTRASEÑA</label><input id="accountPassword" name="password" type="password" autocomplete="${registering ? 'new-password' : 'current-password'}" required minlength="8" maxlength="128" placeholder="Entre 8 y 128 caracteres"><label for="accountRemember"><input id="accountRemember" name="remember" type="checkbox" style="width:auto"> Recordarme en este dispositivo durante 30 días</label><p class="note">${registering ? 'Elige una contraseña única. Tu navegador puede guardarla por ti.' : 'Si no marcas Recordarme, la sesión será temporal.'}</p><p id="accountStatus" role="status" aria-live="polite">${esc(message)}</p><button id="${registering ? 'register' : 'signIn'}" class="primary" type="submit">${registering ? 'CREAR CUENTA' : 'ENTRAR'}${wantsQueue ? ' Y JUGAR' : ''}</button></form><button id="${registering ? 'showLogin' : 'showRegister'}" class="mode" type="button">${registering ? 'YA TENGO UNA CUENTA' : 'CREAR UNA CUENTA NUEVA'}</button>${registering ? '' : '<button id="forgotPassword" class="ghost" type="button">¿OLVIDASTE TU CONTRASEÑA?</button>'}</div>`,
    );
    ctx.$(registering ? 'showLogin' : 'showRegister').onclick = () =>
      accessScreen(registering ? 'login' : 'register');
    if (!registering) ctx.$('forgotPassword').onclick = recoveryScreen;
    bindForm(active, registering ? 'Creando tu cuenta…' : 'Iniciando sesión…', async () => {
      const name = field('accountName').value.trim();
      const credentials = {
        ...(registering
          ? { name, email: field('accountEmail').value.trim() }
          : { identifier: name }),
        password: field('accountPassword').value,
        remember: /** @type {HTMLInputElement} */ (field('accountRemember')).checked,
      };
      if (!(await ctx.signIn(mode, credentials)) || !active()) return;
      if (wantsQueue) await ctx.startQuickplay();
      else if (continuation) {
        const next = continuation;
        continuation = null;
        next();
      } else ctx.openOnline();
    });
  }

  function recoveryScreen() {
    if (!ctx.identity.capabilities.recovery) {
      ctx.showModal(
        'account',
        `<div lang="es"><h2>RECUPERAR CUENTA</h2><p>${ctx.identity.ready ? 'El envío de correos de recuperación todavía no está habilitado en este servidor.' : 'No se ha podido comprobar el servicio de recuperación. Vuelve a abrir la cuenta para intentarlo de nuevo.'}</p><p>No se ha enviado ningún correo. Tu cuenta y tu progreso se conservan.</p><button id="showLogin" class="mode" type="button">VOLVER AL INICIO DE SESIÓN</button></div>`,
      );
      ctx.$('showLogin').onclick = () => accessScreen('login');
      return;
    }
    const active = ctx.showModal(
      'account',
      `<div lang="es"><h2>RECUPERAR CONTRASEÑA</h2><p>Introduce el correo que añadiste a tu cuenta.</p><form id="accountForm" method="post" action="/api/account/password/forgot"><label for="accountEmail">CORREO ELECTRÓNICO</label><input id="accountEmail" name="email" type="email" autocomplete="email" autocapitalize="none" spellcheck="false" required maxlength="254"><p id="accountStatus" role="status" aria-live="polite"></p><button id="sendRecovery" class="primary" type="submit">ENVIAR ENLACE</button></form><button id="showLogin" class="mode" type="button">VOLVER AL INICIO DE SESIÓN</button></div>`,
    );
    ctx.$('showLogin').onclick = () => accessScreen('login');
    bindForm(active, 'Solicitando recuperación…', async () => {
      await ctx.identity.requestReset(field('accountEmail').value.trim());
      if (active())
        ctx.$('accountStatus').textContent =
          'Si existe una cuenta con ese correo y el servicio de correo está disponible, recibirás un enlace de recuperación. Revisa también la carpeta de spam. Si no llega, inténtalo más tarde.';
    });
  }

  /** @param {'email'|'password'} kind */
  function credentialScreen(kind) {
    const email = kind === 'email';
    const active = ctx.showModal(
      'account',
      `<div lang="es"><h2>${email ? 'CORREO DE LA CUENTA' : 'CAMBIAR CONTRASEÑA'}</h2><form id="accountForm" method="post" action="/api/account/${kind}"><input type="text" name="username" autocomplete="username" value="${esc(ctx.identity.details?.name)}" readonly hidden>${email ? `<label for="accountEmail">CORREO ELECTRÓNICO</label><input id="accountEmail" name="email" type="email" autocomplete="email" required maxlength="254" value="${esc(ctx.identity.details?.email || '')}">` : ''}<label for="currentPassword">CONTRASEÑA ACTUAL</label><input id="currentPassword" name="currentPassword" type="password" autocomplete="current-password" required minlength="8" maxlength="128">${email ? '<p class="note">Confirma el cambio con tu contraseña actual. Esto no verifica la titularidad del correo.</p>' : '<label for="newPassword">NUEVA CONTRASEÑA</label><input id="newPassword" name="newPassword" type="password" autocomplete="new-password" required minlength="8" maxlength="128"><label for="confirmPassword">REPITE LA NUEVA CONTRASEÑA</label><input id="confirmPassword" name="confirmPassword" type="password" autocomplete="new-password" required minlength="8" maxlength="128"><p class="note">Al cambiar la contraseña se cerrarán las otras sesiones de tu cuenta.</p>'}<p id="accountStatus" role="status" aria-live="polite"></p><button id="saveCredentials" class="primary" type="submit">GUARDAR CAMBIOS</button></form><button id="accountBack" class="mode" type="button">VOLVER A MI CUENTA</button></div>`,
    );
    ctx.$('accountBack').onclick = () => profileScreen();
    bindForm(active, 'Guardando cambios…', async () => {
      const currentPassword = field('currentPassword').value;
      if (!email && field('newPassword').value !== field('confirmPassword').value)
        throw Error('Las contraseñas nuevas no coinciden.');
      /** @type {Record<string, string>} */
      const body = email
        ? { currentPassword, email: field('accountEmail').value.trim() }
        : { currentPassword, newPassword: field('newPassword').value };
      if ((await ctx.changeCredentials(kind, body)) && active())
        profileScreen(
          email
            ? 'Correo actualizado.'
            : 'Contraseña actualizada. Las otras sesiones se han cerrado.',
        );
    });
  }

  /** @param {string} token */
  function openReset(token) {
    resetToken = token;
    wantsQueue = false;
    continuation = null;
    ctx.afterAuth = null;
    if (ctx.offline) {
      openAccount();
      return;
    }
    if (!resetToken) {
      ctx.showModal(
        'account',
        '<div lang="es"><h2>ENLACE NO VÁLIDO</h2><p>Solicita un nuevo enlace de recuperación.</p><button id="newRecovery" class="mode" type="button">RECUPERAR CUENTA</button></div>',
      );
      ctx.$('newRecovery').onclick = recoveryScreen;
      return;
    }
    const active = ctx.showModal(
      'account',
      '<div lang="es"><h2>NUEVA CONTRASEÑA</h2><form id="accountForm" method="post" action="/api/account/password/reset"><label for="newPassword">NUEVA CONTRASEÑA</label><input id="newPassword" name="newPassword" type="password" autocomplete="new-password" required minlength="8" maxlength="128"><label for="confirmPassword">REPITE LA NUEVA CONTRASEÑA</label><input id="confirmPassword" name="confirmPassword" type="password" autocomplete="new-password" required minlength="8" maxlength="128"><p class="note">Las sesiones anteriores se cerrarán. Después podrás entrar con tu nueva contraseña.</p><p id="accountStatus" role="status" aria-live="polite"></p><button id="resetPassword" class="primary" type="submit">GUARDAR CONTRASEÑA</button></form><button id="showLogin" class="mode" type="button">VOLVER AL INICIO DE SESIÓN</button></div>',
    );
    ctx.$('showLogin').onclick = () => {
      resetToken = null;
      accessScreen('login');
    };
    bindForm(active, 'Guardando contraseña…', async () => {
      if (!resetToken) throw Error('Solicita un nuevo enlace de recuperación.');
      if (field('newPassword').value !== field('confirmPassword').value)
        throw Error('Las contraseñas nuevas no coinciden.');
      if (await ctx.resetPassword(resetToken, field('newPassword').value)) {
        resetToken = null;
        if (active())
          accessScreen('login', 'Contraseña actualizada. Entra con tu nueva contraseña.');
      }
    });
  }

  function openAccount(autoQueue = false, message = '') {
    wantsQueue = autoQueue === true;
    continuation = ctx.afterAuth;
    ctx.afterAuth = null;
    if (ctx.offline) {
      ctx.showModal(
        'account',
        '<div lang="es"><h2>CUENTA EN LÍNEA</h2><p>Abre la web del juego para crear una cuenta o iniciar sesión. El archivo autónomo permite práctica libre y partidos contra la CPU.</p></div>',
      );
      return;
    }
    function showAccount() {
      if (ctx.account && wantsQueue) void ctx.startQuickplay();
      else if (ctx.account && continuation) {
        const next = continuation;
        continuation = null;
        next();
      } else if (ctx.account) profileScreen(message);
      else accessScreen('login', message);
    }
    if (!ctx.identity.ready) {
      const active = ctx.showModal(
        'account',
        '<div lang="es"><h2>TU CUENTA</h2><p role="status">Comprobando la sesión…</p></div>',
      );
      ctx.identity
        .restore()
        .then(() => {
          if (active()) showAccount();
        })
        .catch((error) => {
          if (active()) accessScreen('login', messageOf(error));
        });
    } else showAccount();
  }

  function showPlayer() {
    if (!ctx.requireAccount(showPlayer)) return;
    const profile = ctx.account;
    if (!profile) return;
    let g = profile.progress;
    const active = ctx.showModal(
      'player',
      `<div class="career-top"><div><div class="eyebrow">ONE PLAYER / ALL MODES</div><h2>${esc(ctx.account.displayName || ctx.account.name)}</h2><p>${g.xp} XP · ${g.points} skill points · ${spent(g)}/${BUILD_BUDGET} build budget</p></div><div class="ovr"><strong>${ctx.account.ovr}</strong><small>OVERALL</small></div></div><label>PLAY STYLE<select id="buildType">${ARCHETYPES.map((k) => `<option value="${k}" ${g.type === k ? 'selected' : ''}>${ctx.TYPES[k].name}</option>`).join('')}</select></label><p class="note">Training and story use your full build. Ranked uses the same build with capped attribute bonuses (up to 9.75% per modifier). Choose your strengths: the build budget prevents maxing every attribute.</p><button class="mode" id="playerLooks">EDIT APPEARANCE</button><button class="mode" id="playerShop">INVENTORY / STORE</button><div class="career-grid two attrs">${Object.entries(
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
  return { openAccount, openReset, showPlayer };
}
