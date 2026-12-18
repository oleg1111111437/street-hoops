import { recommendation } from '../../progress.js';
import { CHAPTERS } from '../../shared/content/chapters.js';
import { courtThemeId } from '../../graphics/court-themes.js';
import { esc, runScreenAction } from './ui.js';
import { DRILLS, drillMarkers } from '../../shared/training.js';
import { DEFAULT_TARGET } from '../../shared/game/config.js';

/** @param {import('./types.js').SoloContext} ctx */
export function createSoloScreen(ctx) {
  function showStory() {
    if (!ctx.requireAccount(showStory) || !ctx.account) return;
    let g = ctx.account.progress;
    ctx.showModal(
      'story',
      `<div class="eyebrow">STORY / ROAD TO LEGEND</div><h2>YOUR STORY.</h2><p>${g.cleared.length}/${CHAPTERS.length} chapters completed · ${ctx.account.ovr} OVR</p><div class="career-grid two">${CHAPTERS.map((c, i) => `<article class="career-feature"><div class="career-overline">CHAPTER 0${i + 1} · ${c.teamSize}V${c.teamSize}</div><h3>${c.name}</h3><p>${esc(c.stakes)}</p><small>${esc(c.rival)} · ${esc(ctx.THEMES[courtThemeId(c.map)].name)}</small><button class="${g.chapter === i ? 'primary' : 'mode'}" data-chapter="${i}" ${i > g.chapter ? 'disabled' : ''}>${i > g.chapter ? 'LOCKED' : g.cleared.includes(i) ? 'REPLAY' : 'CONTINUE'}</button></article>`).join('')}</div>`,
    );
    /** @type {NodeListOf<HTMLButtonElement>} */ (
      ctx.content.querySelectorAll('button[data-chapter]')
    ).forEach((b) => (b.onclick = () => storyChapter(Number(b.dataset.chapter))));
  }

  /** @param {number} index */
  function storyChapter(index) {
    if (!ctx.account || !CHAPTERS[index] || index > ctx.account.progress.chapter) {
      showStory();
      return;
    }
    let c = CHAPTERS[index],
      g = ctx.account.progress;
    const active = ctx.showModal(
      'story',
      `<div class="eyebrow">CHAPTER 0${index + 1} / ${c.name.toUpperCase()}</div><h2>${esc(c.name)}</h2><div class="story-scene"><span>COURT: ${ctx.THEMES[courtThemeId(c.map)].name.toUpperCase()}</span><p>${esc(c.intro)}</p></div><div class="story-dialogue">${c.dialogue.map((line) => `<p>${esc(line)}</p>`).join('')}</div><div class="story-stakes">${esc(c.stakes)}</div><p>First to ${DEFAULT_TARGET} · ${c.teamSize === 2 ? 'You and AI teammate Sol versus two AI rivals' : 'You versus ' + esc(c.rival)}. Your approach changes possession rules: patient play alternates after baskets; challenge play rewards the scoring team with the ball.</p>${g.cleared.includes(index) ? '<button id="replayStory" class="primary">REPLAY MATCH</button>' : c.choices.map(([id, text]) => `<button class="mode" data-choice="${id}">${esc(text)}</button>`).join('')}<button id="storyBack" class="ghost">← CHAPTERS</button>`,
    );
    ctx.$('storyBack').onclick = showStory;
    const replay = document.getElementById('replayStory');
    if (replay) replay.onclick = () => ctx.launchSolo('story', index);
    /** @type {NodeListOf<HTMLButtonElement>} */ (
      ctx.content.querySelectorAll('button[data-choice]')
    ).forEach(
      (b) =>
        (b.onclick = async () => {
          await runScreenAction(
            b,
            () => ctx.updateAccount('story/choice', { index, choice: b.dataset.choice }),
            active,
            () => ctx.launchSolo('story', index),
            ctx.showToast,
          );
        }),
    );
  }

  function openTraining() {
    let g = ctx.account?.progress,
      r = g ? recommendation(g) : null;
    ctx.showModal(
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
    /** @type {NodeListOf<HTMLButtonElement>} */ (
      ctx.content.querySelectorAll('button[data-drill]')
    ).forEach((b) => (b.onclick = () => ctx.launchSolo('training', b.dataset.drill || '')));
    if (r) ctx.$('coachDrill').onclick = () => ctx.launchSolo('training', r[1]);
    ctx.$('freePractice').onclick = () => ctx.startLocal(true);
    ctx.$('trainLab').onclick = ctx.startLab;
    ctx.$('trainCPU').onclick = () => ctx.startLocal(false);
    ctx.$('courtSettings').onclick = () => {
      ctx.hideModal();
      ctx.navigate('play');
    };
  }

  function updateSoloHud() {
    const el = ctx.$('careerHud');
    const title = ctx.$('careerHudTitle');
    const detail = ctx.$('careerHudDetail');
    if (!el || !title || !detail) return;
    if (!ctx.soloCurrent || ctx.soloReward) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    if (ctx.soloCurrent.kind === 'story') {
      title.textContent = CHAPTERS[ctx.soloCurrent.index].name;
      detail.textContent = `WIN THE MATCH · FIRST TO ${ctx.state.target}`;
      return;
    }
    const r = ctx.soloDrill;
    const d = DRILLS[ctx.soloCurrent.index];
    title.textContent = d.name;
    detail.textContent = r
      ? d.kind === 'shots'
        ? `${r.made}/${d.goal} makes · ${r.attempts}/${d.attempts} attempts`
        : d.kind === 'moves'
          ? `${r.moves.length}/${d.goal} moves · combo ${r.combo}`
          : d.kind === 'team'
            ? `${ctx.state.players[0].stats.passes}/${d.goal} passes · ${ctx.state.players[0].stats.assists}/${d.assists} assist`
            : `${r.cone}/${d.kind === 'cones' ? d.cones.length : 0} checkpoints`
      : 'WIN AND RECORD A STEAL OR BLOCK';
    if (r && d.kind === 'cones') ctx.renderer.markers = drillMarkers(ctx.soloCurrent.index, r.cone);
  }

  function showSoloResult() {
    if (!ctx.soloReward || !ctx.claimResult()) return;
    ctx.$('careerHud').hidden = true;
    let r = ctx.soloReward,
      ch = r.kind === 'story' ? CHAPTERS[r.index] : null;
    ctx.showModal(
      'solo-result',
      `<div class="eyebrow">${r.kind.toUpperCase()} / SESSION COMPLETE</div><h2>${r.passed ? 'MISSION COMPLETE' : 'TRY AGAIN'}</h2><div class="result">${esc(r.summary)} · ${r.grade}</div><p>${ch ? (r.passed ? ch.after : 'Your rival takes the court today. Train and return.') : r.passed ? 'Your training paid off.' : 'Focus on technique and try again.'}</p><div class="career-metrics"><div><span>XP</span><strong>+${r.xp}</strong></div><div><span>HC</span><strong>+${r.coins}</strong></div><div><span>OVR</span><strong>${ctx.account?.ovr ?? '—'}</strong></div></div><button id="soloNext" class="primary">${ch ? (r.passed ? (r.index === CHAPTERS.length - 1 ? 'CHAPTERS' : 'NEXT CHAPTER') : 'RETRY CHAPTER') : 'TRAINING CENTER'}</button><button id="soloPlayer" class="mode">UPGRADE MY PLAYER</button>`,
    );
    ctx.$('soloNext').onclick = () => {
      ctx.goMenu();
      if (!ch) openTraining();
      else if (r.passed && r.index >= CHAPTERS.length - 1) showStory();
      else storyChapter(r.passed ? r.index + 1 : r.index);
    };
    ctx.$('soloPlayer').onclick = () => {
      ctx.goMenu();
      ctx.showPlayer();
    };
  }
  return { showStory, openTraining, updateSoloHud, showSoloResult };
}
