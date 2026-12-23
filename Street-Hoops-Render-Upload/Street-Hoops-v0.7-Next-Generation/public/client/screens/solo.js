import { recommendation } from '../../progress.js';
import { CHAPTERS, STORY_CAMPAIGN } from '../../shared/content/chapters.js';
import { courtThemeId } from '../../graphics/court-themes.js';
import { esc } from './ui.js';
import {
  filmRoom,
  filmReply,
  callbackLine,
  createStorySubmission,
  savedStoryApproach,
  storyAftermath,
  storyCourtArt,
  storyCourtside,
  STORY_CHALLENGES,
  storyChallenge,
  storyDialogue,
  storyMatchApproach,
  storyProgress,
  storyRule,
} from './story-presentation.js';
import { DRILLS, drillMarkers } from '../../shared/training.js';
import { DEFAULT_TARGET, COURT, DUNK_DISTANCE } from '../../shared/game/config.js';

// SVG keeps navigation marks readable without relying on the system font.
const FORWARD_ICON =
  '<svg class="ui-arrow" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3 13 13 3M3 3h10v10" /></svg>';
const BACK_ICON =
  '<svg class="ui-arrow" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M13 8H3m5-5L3 8l5 5" /></svg>';
const COMPLETE_ICON =
  '<svg class="ui-arrow" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m3 8 3 3 7-7" /></svg>';

/** @param {import('./types.js').SoloContext} ctx */
export function createSoloScreen(ctx) {
  /** @param {number} index */
  function canViewChapter(index) {
    return (
      Number.isInteger(index) &&
      !!CHAPTERS[index] &&
      storyProgress(ctx.account?.progress).status(index) !== 'locked'
    );
  }

  /** @param {string} html @param {number} index */
  function storyView(html, index) {
    ctx.previewCourt?.(CHAPTERS[index].map);
    return ctx.showModal('story', `<div class="story-shell">${html}</div>`);
  }

  function showStory() {
    const progress = ctx.account?.progress;
    const journey = storyProgress(progress);
    const current = CHAPTERS[journey.current];
    const completed = CHAPTERS.filter((_, index) => journey.status(index) === 'complete');
    storyView(
      `<div class="story-hub-head"><div><div class="eyebrow">A STREET HOOPS STORY</div><h2>${esc(STORY_CAMPAIGN.title)}</h2><p class="story-tagline">${esc(STORY_CAMPAIGN.tagline)}</p></div><div class="story-progress"><span>${ctx.account ? 'YOUR JOURNEY' : 'THE CIRCUIT'}</span><strong>${journey.completed}<small> / ${CHAPTERS.length}</small></strong><div role="progressbar" aria-label="Chapters completed" aria-valuemin="0" aria-valuemax="${CHAPTERS.length}" aria-valuenow="${journey.completed}" class="story-progress-track"><i style="width:${(journey.completed / CHAPTERS.length) * 100}%"></i></div></div></div>
      <section class="story-feature">${storyCourtArt(current, journey.current)}<div class="story-feature-copy"><span class="story-kicker">${journey.finished ? 'THE LIGHTS ARE STILL ON' : `CHAPTER ${String(journey.current + 1).padStart(2, '0')} / ${esc(current.act)}`}</span><h3>${journey.finished ? 'You brought it home.' : esc(current.name)}</h3><p>${esc(journey.finished ? CHAPTERS.at(-1)?.after : ctx.account ? current.stakes : STORY_CAMPAIGN.prologue)}</p><button id="storyContinue" class="primary">${journey.finished ? 'REVISIT THE FINAL' : ctx.account ? 'CONTINUE YOUR STORY' : 'BEGIN THE STORY'}${FORWARD_ICON}</button><span class="story-save-note">${ctx.account ? `${esc(ctx.account.displayName || ctx.account.name)} · ${ctx.account.ovr} OVR · Progress saved to your account` : 'Read the opening. Sign in when you are ready to play.'}</span></div></section>
      <div class="story-route-heading"><h3>THE ROAD HOME</h3><span>01 — ${String(CHAPTERS.length).padStart(2, '0')}</span></div><ol class="story-route">${CHAPTERS.map(
        (chapter, index) => {
          const status = journey.status(index);
          const replayable =
            status === 'complete' && storyMatchApproach(chapter, progress?.choices?.[index], true);
          return `<li data-status="${status}"><button class="story-chapter" data-chapter="${index}" ${status === 'locked' ? 'disabled' : ''} aria-label="Chapter ${index + 1}: ${esc(chapter.name)}. ${status === 'complete' ? (replayable ? 'Completed. Replay available.' : 'Completed. Review available.') : status === 'locked' ? 'Locked.' : 'Available.'}"><span class="story-route-number">${status === 'complete' ? COMPLETE_ICON : String(index + 1).padStart(2, '0')}</span><span class="story-route-place">${esc(chapter.place)}</span><strong>${esc(chapter.name)}</strong><span class="story-route-status">${status === 'locked' ? 'LOCKED' : status === 'complete' ? (replayable ? 'REPLAY CHAPTER' : 'REVIEW CHAPTER') : 'OPEN CHAPTER'} ${status === 'locked' ? '' : FORWARD_ICON}</span></button></li>`;
        },
      ).join('')}</ol>
      ${
        completed.length
          ? `<details class="story-journal"><summary>YOUR STORY SO FAR <span>${completed.length} completed ${completed.length === 1 ? 'chapter' : 'chapters'}</span></summary>${CHAPTERS.map(
              (chapter, index) => {
                if (journey.status(index) !== 'complete') return '';
                const approach = savedStoryApproach(chapter, progress?.choices?.[index]);
                return `<article><span>CHAPTER ${String(index + 1).padStart(2, '0')} · ${esc(approach?.title || 'COMPLETED')}</span><h4>${esc(chapter.name)}</h4><p>${esc(approach?.epilogue || storyAftermath(chapter, progress?.choices?.[index], true).note)}</p></article>`;
              },
            ).join('')}</details>`
          : `<p class="story-campaign-note">${esc(STORY_CAMPAIGN.synopsis)}</p>`
      }`,
      journey.current,
    );
    ctx.$('storyContinue').onclick = () => storyChapter(journey.current);
    /** @type {NodeListOf<HTMLButtonElement>} */ (
      ctx.content.querySelectorAll('button[data-chapter]')
    ).forEach((button) => {
      button.onclick = () => storyChapter(Number(button.dataset.chapter));
    });
  }

  /** @param {number} index @param {number} [beat] */
  function storyChapter(index, beat = 0) {
    if (!canViewChapter(index)) return;
    const chapter = CHAPTERS[index];
    const line = chapter.dialogue[beat];
    if (!line) return showStoryBrief(index);
    storyView(
      `<div class="story-topline"><button id="storyBack" class="ghost">${BACK_ICON} THE ROAD HOME</button><span>CHAPTER ${String(index + 1).padStart(2, '0')} / ${esc(chapter.act)}</span></div>
      <div class="story-scene-layout"><section class="story-scene-setting">${storyCourtArt(chapter, index)}<div class="story-setting-copy"><span>${esc(chapter.time)}</span><h2>${esc(chapter.name)}</h2><p>${esc(chapter.intro)}</p></div></section><section class="story-conversation" aria-label="Chapter conversation"><div class="story-beat-track" aria-label="Scene ${beat + 1} of ${chapter.dialogue.length}">${chapter.dialogue.map((_, at) => `<i class="${at <= beat ? 'seen' : ''}"></i>`).join('')}</div>${beat === 0 ? callbackLine(index, ctx.account?.progress) : ''}${storyDialogue(line)}<div class="story-conversation-actions"><button id="storyNextLine" class="primary">${beat < chapter.dialogue.length - 1 ? 'NEXT' : 'MAKE YOUR APPROACH'} ${FORWARD_ICON}</button>${beat > 0 ? '<button id="storyPreviousLine" class="ghost">PREVIOUS</button>' : ''}<button id="storySkipScene" class="ghost">SKIP TO MATCH BRIEF</button></div></section></div>`,
      index,
    );
    ctx.$('storyBack').onclick = showStory;
    ctx.$('storyNextLine').onclick = () => storyChapter(index, beat + 1);
    const previous = ctx.content.querySelector('#storyPreviousLine');
    if (previous instanceof HTMLButtonElement)
      previous.onclick = () => storyChapter(index, beat - 1);
    ctx.$('storySkipScene').onclick = () => showStoryBrief(index);
  }

  /** @param {number} index */
  function showStoryBrief(index) {
    if (!canViewChapter(index)) return;
    const chapter = CHAPTERS[index];
    const progress = ctx.account?.progress;
    const completed = storyProgress(progress).status(index) === 'complete';
    const selected = progress?.choices?.[index];
    const replayApproach = storyMatchApproach(chapter, selected, completed);
    const replayMessage = !replayApproach
      ? 'Your earlier save has no recorded approach, so this chapter cannot be replayed. Your completion and rewards are preserved.'
      : replayApproach.legacy
        ? 'The approach in your earlier save is not part of this story. Replay uses the original alternating-possession rules.'
        : 'Completed decisions stay with your story. Replay the match with your saved rule.';
    storyView(
      `<div class="story-topline"><button id="storyBack" class="ghost">${BACK_ICON} THE ROAD HOME</button><span>CHAPTER ${String(index + 1).padStart(2, '0')} / MATCH BRIEF</span></div><div class="story-brief-head"><span class="story-kicker">${esc(chapter.place)}</span><h2>${esc(chapter.name)}</h2><p>${esc(chapter.stakes)}</p></div>
      <div class="story-brief-grid"><aside class="story-scout"><span class="story-kicker">KNOW YOUR RIVAL</span><h3>${esc(chapter.rival)}</h3><span class="story-scout-style">${esc(chapter.scout.style)}</span><p>${esc(chapter.scout.danger)}</p><div class="story-coach-note"><span>${esc(chapter.coach)} / GAME PLAN</span><p>${esc(chapter.scout.plan)}</p></div>${filmRoom(index)}<div class="story-side-brief"><small>OPTIONAL SIDE CHALLENGE</small><strong>${esc(STORY_CHALLENGES[index].title)}</strong><p>${esc(STORY_CHALLENGES[index].description)}</p></div><div class="story-match-facts"><span><strong>${chapter.teamSize}V${chapter.teamSize}</strong>${chapter.teamSize === 2 ? 'You and Sol' : 'You and your rival'}</span><span><strong>FIRST TO ${DEFAULT_TARGET}</strong>Win by two</span><span><strong>${esc(ctx.THEMES[courtThemeId(chapter.map)].name)}</strong>Home court for this chapter</span></div></aside><section class="story-choices"><span class="story-kicker">${completed ? (replayApproach && !replayApproach.legacy ? 'YOUR SAVED APPROACH' : 'YOUR EARLIER RUN') : 'HOW WILL YOU ANSWER?'}</span><p class="story-choice-explainer">${completed ? 'Completed chapters keep their original result and first-clear rewards.' : 'Your approach changes who gets the ball after a basket. Both paths lead to the next chapter when you win.'}</p>${completed ? `<article class="story-saved-choice"><h3>${esc(replayApproach?.title || 'COMPLETED CHAPTER')}</h3><p>${esc(replayMessage)}</p><button id="replayStory" class="primary" ${replayApproach ? '' : 'disabled'}>${replayApproach ? 'REPLAY THIS MATCH' : 'REPLAY UNAVAILABLE'} ${FORWARD_ICON}</button></article>` : chapter.choices.map(([id, label, rule], choiceIndex) => `<button class="story-choice" data-choice="${esc(id)}"><span class="story-choice-index">0${choiceIndex + 1}</span><span><strong>${esc(chapter.approaches[id].title)}</strong><em>“${esc(label)}”</em><small>${esc(storyRule(rule).title)}</small><span class="story-choice-rule">${esc(storyRule(rule).detail)}</span></span><b aria-hidden="true">${FORWARD_ICON}</b></button>`).join('')}<button id="storyRewatch" class="ghost">REWATCH THE SCENE</button></section></div>`,
      index,
    );
    ctx.$('storyBack').onclick = showStory;
    const board = ctx.content.querySelector('.film-room');
    if (board instanceof HTMLElement) {
      const picks = board.querySelectorAll('button');
      const answer = board.querySelector('.film-answer');
      picks.forEach((button) => {
        button.onclick = () => {
          const result = filmReply(index, Number(button.dataset.read));
          picks.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
          board.classList.toggle('solved', result.good);
          if (answer) answer.textContent = chapter.coach + ' · ' + result.line;
        };
      });
    }
    ctx.$('storyRewatch').onclick = () => storyChapter(index);
    const replay = ctx.content.querySelector('#replayStory');
    if (replay instanceof HTMLButtonElement && replayApproach)
      replay.onclick = () => showStoryApproach(index, selected);
    /** @type {NodeListOf<HTMLButtonElement>} */ (
      ctx.content.querySelectorAll('button[data-choice]')
    ).forEach((button) => {
      button.onclick = () => showStoryApproach(index, button.dataset.choice || '');
    });
  }

  /** @param {number} index @param {unknown} selected */
  function showStoryApproach(index, selected) {
    if (!canViewChapter(index)) return;
    const chapter = CHAPTERS[index];
    const progress = ctx.account?.progress;
    const completed = storyProgress(progress).status(index) === 'complete';
    if (completed && progress?.choices?.[index] !== selected) return;
    const approach = storyMatchApproach(chapter, selected, completed);
    if (!approach) return;
    const rule = storyRule(approach.makeItTakeIt);
    const active = storyView(
      `<div class="story-topline"><button id="storyBack" class="ghost">${BACK_ICON} MATCH BRIEF</button><span>CHAPTER ${String(index + 1).padStart(2, '0')} / ${esc(chapter.act)}</span></div><div class="story-decision-layout"><div class="story-decision-scene">${storyCourtArt(chapter, index)}<div class="story-decision-caption"><span>${esc(chapter.place)}</span><h2>${esc(chapter.name)}</h2></div></div><section class="story-decision"><span class="story-kicker">${completed ? (approach.legacy ? 'YOUR EARLIER RUN' : 'YOUR SAVED APPROACH') : 'YOUR APPROACH'}</span><h3>${esc(approach.title)}</h3>${approach.legacy ? '<p class="story-player-line">The approach in your earlier save is not part of this story. Replay uses the original alternating-possession rules. Your original completion stays saved.</p>' : `<p class="story-player-line">“${esc(approach.playerLine)}”</p>${approach.response ? storyDialogue(approach.response) : ''}`}<div class="story-rule-confirmation"><strong>${esc(rule.title)}</strong><span>${esc(rule.detail)}</span></div><button id="enterStoryCourt" data-story-submit-control class="primary">${ctx.account ? (completed ? 'REPLAY THE MATCH' : 'ENTER THE COURT') : 'SIGN IN & PLAY'} ${FORWARD_ICON}</button>${completed ? '<p class="story-save-note">Your original completion stays saved. First-clear rewards are already collected.</p>' : '<button id="storyChangeChoice" data-story-submit-control class="ghost">CHANGE APPROACH</button>'}</section></div>`,
      index,
    );
    ctx.$('storyBack').onclick = () => showStoryBrief(index);
    const change = ctx.content.querySelector('#storyChangeChoice');
    if (change instanceof HTMLButtonElement) change.onclick = () => showStoryBrief(index);
    const controls = /** @type {NodeListOf<HTMLButtonElement>} */ (
      ctx.content.querySelectorAll('[data-story-submit-control]')
    );
    const submit = createStorySubmission({
      isActive: active,
      save: (id) =>
        completed
          ? Promise.resolve(true)
          : ctx.updateAccount('story/choice', { index, choice: id }),
      launch: () => ctx.launchSolo('story', index),
      setBusy: (busy) =>
        controls.forEach((button) => {
          button.disabled = busy;
          button.setAttribute('aria-busy', String(busy));
        }),
      showError: ctx.showToast,
    });
    ctx.$('enterStoryCourt').onclick = () => {
      if (!ctx.requireAccount(() => showStoryApproach(index, selected)) || !ctx.account) return;
      void submit(approach.id || '');
    };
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
        )}</div><button class="primary" id="dunkPractice">DUNK PRACTICE</button><p class="note">Start near the basket. Hold shoot and release when DUNK READY appears in the green zone. Free practice, no XP.</p><button class="mode" id="freePractice">FREE PRACTICE</button><button class="mode" id="trainLab">MOVE LAB</button><button class="mode" id="trainCPU">PLAY VS CPU</button><button class="ghost" id="courtSettings">COURT & RULES</button>`,
    );
    /** @type {NodeListOf<HTMLButtonElement>} */ (
      ctx.content.querySelectorAll('button[data-drill]')
    ).forEach((b) => (b.onclick = () => ctx.launchSolo('training', b.dataset.drill || '')));
    if (r) ctx.$('coachDrill').onclick = () => ctx.launchSolo('training', r[1]);
    ctx.$('dunkPractice').onclick = () =>
      ctx.startLocal(true, [COURT.hoopX, COURT.hoopZ + DUNK_DISTANCE - 0.15]);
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
      const chapter = CHAPTERS[ctx.soloCurrent.index];
      const heading = `CHAPTER ${String(ctx.soloCurrent.index + 1).padStart(2, '0')} · ${chapter.name}`;
      const [ours, theirs] = ctx.state.score;
      const margin = ours - theirs;
      const label =
        Math.max(ours, theirs) < ctx.state.target - 1
          ? 'FIRST TO ' + ctx.state.target
          : margin === 0
            ? 'TIED · WIN BY TWO'
            : margin > 0
              ? 'GAME POINT · CLOSE IT OUT'
              : 'GAME POINT · GET A STOP';
      const message = `${label} / ${chapter.coach}: ${storyCourtside(chapter, ctx.state)}`;
      if (title.textContent !== heading) title.textContent = heading;
      if (detail.textContent !== message) detail.textContent = message;
      const challenge = storyChallenge(ctx.soloCurrent.index, ctx.state.players[0].stats);
      const side = ctx.$('storySideChallenge');
      side.hidden = !challenge;
      if (challenge) {
        const text = challenge.complete
          ? 'SIDE CHALLENGE COMPLETE'
          : challenge.progress
              .map((g) => `${g.label}: ${Math.min(g.value, g.target)}/${g.target}`)
              .join(' · ');
        if (side.textContent !== text) side.textContent = text;
        side.classList.toggle('complete', challenge.complete);
      }
      return;
    }
    ctx.$('storySideChallenge').hidden = true;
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
    const result = ctx.soloReward;
    const chapter = result.kind === 'story' ? CHAPTERS[result.index] : null;
    if (chapter) {
      const index = Number(result.index);
      const aftermath = storyAftermath(
        chapter,
        ctx.account?.progress?.choices?.[index],
        !!result.passed,
      );
      const challenge = storyChallenge(index, ctx.state.players[0].stats);
      const finished = result.passed && index === CHAPTERS.length - 1;
      const canContinue = result.passed && index + 1 < CHAPTERS.length && canViewChapter(index + 1);
      ctx.showModal(
        'solo-result',
        `<div class="story-shell story-result"><div class="story-kicker">CHAPTER ${String(index + 1).padStart(2, '0')} / ${esc(chapter.act)}</div><h2>${result.passed ? (finished ? 'HOME, AT LAST.' : result.first ? 'A PLACE EARNED.' : 'ONE MORE RUN.') : 'NOT THE LAST WORD.'}</h2><div class="story-result-score"><strong>${esc(result.summary)}</strong><span>${esc(result.grade)} GRADE · ${result.passed ? 'VICTORY' : 'DEFEAT'}</span></div><div class="story-result-story"><p>${esc(aftermath.text)}</p>${aftermath.note !== aftermath.text ? `<p class="story-result-note">${esc(aftermath.note)}</p>` : ''}</div><div class="career-metrics"><div><span>XP EARNED</span><strong>+${esc(result.xp)}</strong></div><div><span>HOOPS COINS</span><strong>+${esc(result.coins)}</strong></div><div><span>YOUR PLAYER</span><strong>${esc(ctx.account?.ovr ?? '—')} OVR</strong></div></div>${challenge ? `<div class="story-side-summary"><small>OPTIONAL SIDE CHALLENGE</small><strong>${esc(challenge.title)} · ${challenge.complete ? 'COMPLETED' : 'NOT COMPLETED'}</strong><p>${challenge.progress.map((g) => esc(g.label) + ' ' + Math.min(g.value, g.target) + '/' + g.target).join(' · ')}</p></div>` : ''}<div class="story-result-actions"><button id="soloNext" class="primary">${canContinue ? 'NEXT CHAPTER' : result.passed ? 'THE ROAD HOME' : 'TRY THIS CHAPTER AGAIN'} ${FORWARD_ICON}</button><button id="soloPlayer" class="mode">UPGRADE MY PLAYER</button><button id="storyResultChapters" class="ghost">CHAPTERS & JOURNAL</button></div>${result.passed && !result.first ? '<p class="story-save-note">Replay complete. Your original decision and first-clear rewards stay saved.</p>' : ''}</div>`,
      );
      ctx.$('soloNext').onclick = () => {
        ctx.goMenu();
        if (canContinue) storyChapter(index + 1);
        else if (!result.passed) showStoryBrief(index);
        else showStory();
      };
      ctx.$('storyResultChapters').onclick = () => {
        ctx.goMenu();
        showStory();
      };
    } else {
      ctx.showModal(
        'solo-result',
        `<div class="eyebrow">${esc(result.kind.toUpperCase())} / SESSION COMPLETE</div><h2>${result.passed ? 'MISSION COMPLETE' : 'TRY AGAIN'}</h2><div class="result">${esc(result.summary)} · ${esc(result.grade)}</div><p>${result.passed ? 'Your training paid off.' : 'Focus on technique and try again.'}</p><div class="career-metrics"><div><span>XP</span><strong>+${esc(result.xp)}</strong></div><div><span>HC</span><strong>+${esc(result.coins)}</strong></div><div><span>OVR</span><strong>${esc(ctx.account?.ovr ?? '—')}</strong></div></div><button id="soloNext" class="primary">TRAINING CENTER</button><button id="soloPlayer" class="mode">UPGRADE MY PLAYER</button>`,
      );
      ctx.$('soloNext').onclick = () => {
        ctx.goMenu();
        openTraining();
      };
    }
    ctx.$('soloPlayer').onclick = () => {
      ctx.goMenu();
      ctx.showPlayer();
    };
  }
  return { showStory, openTraining, updateSoloHud, showSoloResult };
}
