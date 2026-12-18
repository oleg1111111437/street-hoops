import { button, field, esc } from './ui.js';
import { keyLabel } from '../play-feedback.js';
import {
  CLIENT_BUILD,
  buildLabel,
  compareServerBuild,
  readBuildDiagnostics,
  readServerBuild,
} from '../build-info.js';

const buildSection = `<section aria-label="Build and renderer"><strong>LOADED CLIENT</strong><p id="loadedBuild" class="note"></p><p id="buildSource" class="note"></p><p id="buildAssets" class="note"></p><strong>CURRENT SERVER</strong><p id="serverBuild" class="note" aria-live="polite">Checking…</p><strong>ACTUAL RENDERER</strong><p id="buildGraphics" class="note" style="white-space:pre-line"></p><button id="refreshBuildStatus" class="ghost">REFRESH BUILD STATUS</button></section>`;

/** @param {import('./types.js').SettingsContext} ctx */
export function createSettingsScreen(ctx) {
  let buildRequest = 0;

  /** @param {() => boolean} active */
  async function refreshBuildStatus(active) {
    const request = ++buildRequest;
    const refresh = button('refreshBuildStatus');
    refresh.disabled = true;
    ctx.$('loadedBuild').textContent = buildLabel();
    ctx.$('buildSource').textContent =
      CLIENT_BUILD.sourceState === 'modified'
        ? `LOCAL CHANGES · based on ${CLIENT_BUILD.baseCommit?.slice(0, 12) ?? 'unknown source'}. This is not a clean release.`
        : CLIENT_BUILD.sourceState === 'unbuilt'
          ? 'Unbuilt source modules. No compiled release identity is available.'
          : CLIENT_BUILD.sourceState === 'unidentified'
            ? 'Compiled locally without an identifiable source commit.'
            : CLIENT_BUILD.sourceState === 'provided'
              ? 'Source commit supplied by the build environment.'
              : 'Built from a clean Git checkout.';
    const match = readBuildDiagnostics().pageAssets.match;
    ctx.$('buildAssets').textContent =
      match === null
        ? 'Source mode: no compiled asset comparison.'
        : match
          ? 'HTML, CSS and JavaScript identify the same build.'
          : 'Page assets do not match this client. Reload after your match.';
    ctx.$('serverBuild').textContent = 'Checking the server separately from the loaded client…';
    ctx.updateDiagnostics();
    const server = await readServerBuild();
    if (!active() || request !== buildRequest) return;
    const comparison = compareServerBuild(CLIENT_BUILD, server);
    const detail =
      comparison === 'different-commit'
        ? 'DIFFERENT SERVER VERSION · Reload after your match to load the current release.'
        : comparison === 'same-commit'
          ? 'Same source commit as the loaded client.'
          : 'A clean client/server source comparison is not available.';
    ctx.$('serverBuild').textContent =
      server.status === 'offline'
        ? 'OFFLINE · This file does not use a game server.'
        : server.status === 'unavailable'
          ? 'Server version unavailable. The loaded client identity above is unchanged.'
          : `${server.version} · ${server.commit?.slice(0, 12) ?? 'UNIDENTIFIED SERVER'} · release ${server.buildHash?.slice(0, 12) ?? 'unverified'}. ${detail}`;
    refresh.disabled = false;
  }

  function updateResolutionStatus() {
    const status = document.getElementById('resolutionStatus');
    if (!status) return;
    const { canvas, adaptiveScale } = ctx.renderer;
    const reduced =
      canvas.width + 1 < canvas.clientWidth || canvas.height + 1 < canvas.clientHeight;
    const policy = ctx.settings.adaptive
      ? `AUTOMATIC · ${Math.round(adaptiveScale * 100)}% of the selected preset.`
      : 'FIXED · the selected preset stays steady.';
    status.textContent = `${policy} Drawing ${canvas.width} × ${canvas.height} pixels for a ${canvas.clientWidth} × ${canvas.clientHeight} view.${
      reduced
        ? ' Drawing fewer pixels can soften edges. Low quality and renderer pixel limits can also reduce resolution.'
        : ''
    }`;
    button('restoreSharpness').disabled = !ctx.settings.adaptive && adaptiveScale >= 1;
  }

  function applyPictureSettings() {
    ctx.applyResolution();
    ctx.persist();
    ctx.updateDiagnostics();
    updateResolutionStatus();
  }

  function openSettings() {
    const active = ctx.showModal(
      'settings',
      `<h2>SETTINGS</h2><section aria-labelledby="pictureHeading"><h3 id="pictureHeading">PICTURE & CLARITY</h3><label for="quality">GRAPHICS QUALITY</label><select id="quality"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="ultra">Ultra</option></select><label for="adaptive">RESOLUTION PRIORITY</label><select id="adaptive" aria-describedby="resolutionHelp"><option value="off">Fixed — keep picture clarity</option><option value="on">Automatic — allow lower resolution for smoother play</option></select><p id="resolutionHelp" class="note">Fixed keeps your chosen preset steady and may run slower. Automatic can reduce resolution during a match, making the picture softer. Your saved choice is respected.</p><p id="resolutionStatus" class="note" aria-live="polite"></p><button id="restoreSharpness" class="mode">RESTORE SHARPNESS</button></section><label for="diagnostics">PERFORMANCE OVERLAY</label><select id="diagnostics"><option value="on">Show</option><option value="off">Hide</option></select><label for="reducedMotion">MENU MOTION</label><select id="reducedMotion"><option value="off">Normal</option><option value="on">Reduced</option></select><label for="volume">GAMEPLAY AUDIO</label><input id="volume" type="range" min="0" max="100" value="${Math.round(ctx.settings.volume * 100)}"><label for="winByTwo">WIN BY TWO</label><select id="winByTwo"><option value="yes">Enabled</option><option value="no">Disabled</option></select><p id="gameplayControls">Hold ${esc(keyLabel(ctx.settings.keys.shoot))} to charge a shot; release when the marker reaches the green zone. Use dribble moves to create space; sprint drains stamina. Hold ${esc(keyLabel(ctx.settings.keys.stance))} to defend and use ${esc(keyLabel(ctx.settings.keys.block))} to contest shots.</p><p class="note">Standard gamepads: left stick move, RT sprint, LT defend, X/Square shoot, A/Cross block, B/Circle steal, RB crossover, LB spin, Y/Triangle step-back. Controller navigation is not yet supported.</p><button id="rebind" class="mode">CUSTOMIZE CONTROLS</button><details><summary>TECHNICAL DIAGNOSTICS</summary>${buildSection}<button id="forceFallback" class="mode">USE SOFTWARE RENDERER</button></details><button id="copyDiagnostics" class="mode">COPY PERFORMANCE REPORT</button><button id="doneSettings" class="primary">DONE</button>`,
    );
    field('quality').value = ctx.settings.quality;
    field('adaptive').value = ctx.settings.adaptive ? 'on' : 'off';
    field('adaptive').onchange = () => {
      ctx.settings.adaptive = field('adaptive').value === 'on';
      applyPictureSettings();
    };
    ctx.$('restoreSharpness').onclick = () => {
      ctx.settings.adaptive = false;
      field('adaptive').value = 'off';
      applyPictureSettings();
    };
    for (let key of /** @type {const} */ (['diagnostics', 'reducedMotion'])) {
      field(key).value = ctx.settings[key] ? 'on' : 'off';
      field(key).onchange = () => {
        ctx.settings[key] = field(key).value === 'on';
        ctx.persist();
        ctx.updateDiagnostics();
      };
    }
    ctx.$('copyDiagnostics').onclick = copyReport;
    ctx.$('forceFallback').onclick = () => {
      ctx.fallbackRenderer('Manually selected');
      openSettings();
    };
    field('winByTwo').value = ctx.settings.winByTwo ? 'yes' : 'no';
    field('winByTwo').onchange = () => {
      ctx.settings.winByTwo = field('winByTwo').value === 'yes';
      ctx.persist();
    };
    field('quality').onchange = () => {
      ctx.settings.quality = field('quality').value;
      applyPictureSettings();
    };
    field('volume').oninput = () => {
      ctx.settings.volume = Number(field('volume').value) / 100;
      ctx.persist();
    };
    ctx.$('rebind').onclick = bindings;
    ctx.$('doneSettings').onclick = ctx.hideModal;
    ctx.$('refreshBuildStatus').onclick = () => void refreshBuildStatus(active);
    updateResolutionStatus();
    void refreshBuildStatus(active);
  }

  function bindings() {
    ctx.showModal(
      'bindings',
      `<h2>CONTROLS</h2><p>Select an action, then press a new keyboard key.</p><table>${Object.entries(
        ctx.settings.keys,
      )
        .map(
          ([k, v]) =>
            `<tr><td>${k.toUpperCase()}</td><td><button class="ghost" data-key="${k}">${v.replace(/^Key/, '')}</button></td></tr>`,
        )
        .join('')}</table><button id="bindingBack" class="primary">BACK</button>`,
    );
    /** @type {NodeListOf<HTMLButtonElement>} */ (
      ctx.content.querySelectorAll('button[data-key]')
    ).forEach(
      (b) =>
        (b.onclick = () => {
          b.textContent = 'PRESS KEY';
          ctx.pendingBind = b.dataset.key ?? null;
        }),
    );
    ctx.$('bindingBack').onclick = () => {
      ctx.pendingBind = null;
      openSettings();
    };
  }

  async function copyReport() {
    let data = JSON.stringify(ctx.report(), null, 2);
    try {
      await navigator.clipboard.writeText(data);
      ctx.showToast('Performance report copied.');
    } catch {
      ctx.showModal(
        'settings',
        `<h2>PERFORMANCE REPORT</h2><textarea id="reportText" rows="18" readonly></textarea><button class="mode" id="reportBack">BACK</button>`,
      );
      const reportText = field('reportText');
      reportText.value = data;
      if (reportText instanceof HTMLTextAreaElement) reportText.select();
      ctx.$('reportBack').onclick = openSettings;
    }
  }
  return { openSettings, bindings, copyReport, updateResolutionStatus };
}
