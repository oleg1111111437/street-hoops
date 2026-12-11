/** @param {unknown} v */
export const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );

/** @param {unknown} error */
export function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * @param {HTMLButtonElement|HTMLSelectElement|HTMLInputElement|HTMLTextAreaElement} control
 * @param {() => Promise<boolean>} command
 * @param {() => boolean} active
 * @param {() => void} complete
 * @param {(message: string) => void} showError
 */
export async function runScreenAction(control, command, active, complete, showError) {
  if (control.disabled) return;
  control.disabled = true;
  control.setAttribute('aria-busy', 'true');
  try {
    if ((await command()) && active()) complete();
  } catch (error) {
    if (active()) showError(messageOf(error));
  } finally {
    control.disabled = false;
    control.removeAttribute('aria-busy');
  }
}

/** @param {string} id */
export function element(id) {
  const match = document.getElementById(id);
  if (!match) throw Error('Missing client element #' + id);
  return match;
}

/** @param {string} id */
export function field(id) {
  const match = element(id);
  if (
    match instanceof HTMLInputElement ||
    match instanceof HTMLSelectElement ||
    match instanceof HTMLTextAreaElement
  )
    return match;
  throw Error('Expected form field #' + id);
}

/** @param {string} id */
export function button(id) {
  const match = element(id);
  if (match instanceof HTMLButtonElement) return match;
  throw Error('Expected button #' + id);
}
