/**
 * Keeps keyboard navigation inside the active game dialog and returns it to
 * the control that opened it. Background controls cannot be activated through
 * the dialog. This changes presentation only; navigation still owns requests.
 * @param {{modal: HTMLElement, panel: HTMLElement, background: HTMLElement[], fallback: () => HTMLElement | null}} options
 */
export function createDialogFocus({ modal, panel, background, fallback }) {
  const document = modal.ownerDocument;
  /** @type {HTMLElement | null} */
  let returnTo = null;
  /** @type {Map<HTMLElement, boolean>} */
  const inertBefore = new Map();
  let opened = false;
  let revision = 0;

  function controls() {
    return Array.from(
      panel.querySelectorAll(
        'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ).filter(
      /** @returns {element is HTMLElement} */
      (element) =>
        element instanceof HTMLElement &&
        !element.hasAttribute('disabled') &&
        !element.closest('[hidden], [inert]') &&
        element.getClientRects().length > 0,
    );
  }

  return {
    open() {
      if (!opened) {
        returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        for (const element of background) {
          inertBefore.set(element, element.inert);
          element.inert = true;
        }
        opened = true;
      }
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
      panel.tabIndex = -1;
      const title = panel.querySelector('h2, h1, h3');
      if (title) {
        if (!title.id) title.id = 'activeDialogTitle';
        panel.setAttribute('aria-labelledby', title.id);
        panel.removeAttribute('aria-label');
      } else {
        panel.removeAttribute('aria-labelledby');
        panel.setAttribute('aria-label', 'Game menu');
      }
      const current = ++revision;
      const focusAtOpen = document.activeElement;
      queueMicrotask(() => {
        if (!opened || modal.hidden || current !== revision) return;
        // A screen may explicitly focus/select its own field after showModal
        // (for example the manual performance-report copy fallback).
        const focused = document.activeElement;
        if (focused !== focusAtOpen && focused && panel.contains(focused)) return;
        // Start on the heading so long scenes begin at the top and the title
        // is announced. Tab then reaches the close control and scene actions.
        const heading = title instanceof HTMLElement ? title : panel;
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
        panel.scrollTop = 0;
      });
    },
    /** @param {boolean} [restore] */
    close(restore = true) {
      if (!opened) return;
      opened = false;
      revision++;
      for (const [element, inert] of inertBefore) element.inert = inert;
      inertBefore.clear();
      if (restore) {
        const target =
          returnTo?.isConnected &&
          !returnTo.closest('[hidden], [inert]') &&
          returnTo.getClientRects().length
            ? returnTo
            : fallback();
        target?.focus({ preventScroll: true });
      }
      returnTo = null;
    },
    /** @param {KeyboardEvent} event */
    trap(event) {
      if (!opened || modal.hidden || event.key !== 'Tab') return false;
      const items = controls();
      const current = document.activeElement;
      const first = items[0];
      const last = items[items.length - 1];
      const outside = !(current instanceof HTMLElement) || !items.includes(current);
      if (!first) {
        event.preventDefault();
        panel.focus();
      } else if (event.shiftKey && (current === first || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || outside)) {
        event.preventDefault();
        first.focus();
      }
      return true;
    },
  };
}

/** Native controls keep their normal Space/Enter/arrows behavior. @param {Element | null} element */
export function isInterfaceControl(element) {
  return Boolean(
    element?.closest(
      'button, a[href], input, select, textarea, [contenteditable="true"], [role="button"], [role="slider"]',
    ),
  );
}
