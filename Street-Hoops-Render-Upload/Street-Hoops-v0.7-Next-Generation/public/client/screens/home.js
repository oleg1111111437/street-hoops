import { DEFAULT_THEME, THEMES, courtThemeId } from '../../graphics/court-themes.js';
import { CHAPTERS, STORY_CAMPAIGN } from '../../shared/content/chapters.js';
import { element, esc } from './ui.js';

/** @param {(typeof THEMES)[keyof typeof THEMES]} theme */
function courtPlan(theme) {
  return `<svg viewBox="0 0 160 88" aria-hidden="true" focusable="false"><rect x="1" y="1" width="158" height="86" rx="2" fill="${esc(theme.floor)}"/><path d="M58 2h44v42H58z" fill="${esc(theme.paint)}"/><g fill="none" stroke="${esc(theme.line)}" stroke-width="1.3"><path d="M7 7h146v74H7zM58 7v38h44V7M42 7v12a38 38 0 0 0 76 0V7"/><path d="M58 45a22 22 0 0 0 44 0M58 45a22 22 0 0 1 44 0"/><path d="M69 12h22" stroke-width="2"/><circle cx="80" cy="18" r="4"/><path d="M67 81a13 13 0 0 1 26 0"/></g><path d="M1 1h158" stroke="${esc(theme.accent)}" stroke-width="3"/></svg>`;
}

/**
 * Owns presentation of the home hub and the existing court catalogue.
 * Selection is delegated to the application so the preview and match options
 * continue to use the same value as the native court selector.
 * @param {{selectCourt: (id: string) => void, offline: boolean}} ctx
 */
export function createHomeScreen(ctx) {
  const gallery = element('courtGallery');
  const courts = Object.entries(THEMES);
  element('courtCount').textContent = `${courts.length} LOCATIONS`;
  element('homeStoryTitle').textContent = STORY_CAMPAIGN.title;
  gallery.innerHTML = courts
    .map(
      ([id, theme], index) =>
        `<button type="button" class="venue-card" data-court="${esc(id)}" aria-pressed="false" aria-label="${esc(theme.name + '. ' + theme.tag)}"><span class="venue-card-index" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span><span class="venue-card-selected" aria-hidden="true">SELECTED</span>${courtPlan(theme)}<strong>${esc(theme.name)}</strong><small>${esc(theme.tag)}</small></button>`,
    )
    .join('');
  /** @type {NodeListOf<HTMLButtonElement>} */
  const buttons = gallery.querySelectorAll('button[data-court]');
  buttons.forEach((button) => {
    button.onclick = () => ctx.selectCourt(button.dataset.court || DEFAULT_THEME);
  });

  /** @param {string} id */
  function updateCourt(id) {
    const selected = courtThemeId(id);
    const theme = THEMES[selected];
    buttons.forEach((button) => {
      const active = button.dataset.court === selected;
      button.classList.toggle('selected', active);
      button.setAttribute('aria-pressed', String(active));
    });
    element('courtName').textContent = theme.name;
    element('courtIdentity').textContent = theme.identity;
    const activeButton = gallery.querySelector('.venue-card.selected');
    if (activeButton && gallery.clientWidth && gallery.scrollWidth > gallery.clientWidth) {
      const cardBounds = activeButton.getBoundingClientRect();
      const galleryBounds = gallery.getBoundingClientRect();
      if (cardBounds.left < galleryBounds.left || cardBounds.right > galleryBounds.right) {
        gallery.scrollLeft += cardBounds.left - galleryBounds.left - 7;
      }
    }
  }

  /** @param {Record<string, any>|null} profile */
  function updateProfile(profile) {
    const completed = new Set(
      (Array.isArray(profile?.progress?.cleared) ? profile.progress.cleared : []).filter(
        (/** @type {unknown} */ index) =>
          typeof index === 'number' &&
          Number.isInteger(index) &&
          index >= 0 &&
          index < CHAPTERS.length,
      ),
    ).size;
    const savedChapter = profile?.progress?.chapter;
    const next = Number.isInteger(savedChapter)
      ? Math.max(0, Math.min(CHAPTERS.length - 1, savedChapter))
      : 0;
    const finished = completed === CHAPTERS.length;
    element('homeSession').textContent = ctx.offline
      ? 'OFFLINE EDITION'
      : profile
        ? 'SIGNED IN'
        : 'GUEST SESSION';
    element('homeStoryMeta').textContent = profile
      ? `${completed} / ${CHAPTERS.length} COMPLETE`
      : `${CHAPTERS.length} CHAPTERS`;
    element('homeStoryDetail').textContent =
      profile && !finished
        ? `CHAPTER ${String(next + 1).padStart(2, '0')} · ${CHAPTERS[next].name}`
        : STORY_CAMPAIGN.tagline;
    element('homeStoryAction').textContent = !profile
      ? 'EXPLORE THE STORY'
      : finished
        ? 'REVISIT YOUR STORY'
        : 'CONTINUE YOUR STORY';
    element('homeStoryProgress').style.width = `${(completed / CHAPTERS.length) * 100}%`;
  }

  return { updateCourt, updateProfile };
}
