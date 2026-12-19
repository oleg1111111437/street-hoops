import { createInputBuffer, deadZone } from './input.js';

const actions = [
  'shoot',
  'sprint',
  'cross',
  'spin',
  'step',
  'fake',
  'steal',
  'block',
  'stance',
  'pass',
  'boost',
];
const bindings = Object.fromEntries(actions.map((action) => [action, 'touch-' + action]));

/** Conservative browser fallback when CrazyGames does not provide a device type.
 * A coarse pointer alone cannot distinguish a desktop touchscreen from a tablet.
 * iPadOS desktop browsing reports Macintosh but retains multiple touch points.
 * @param {{userAgent: string, maxTouchPoints: number}} device */
export function isMobileTouchDevice({ userAgent, maxTouchPoints }) {
  if (maxTouchPoints <= 0) return false;
  if (/Windows Phone|iPhone|iPad|iPod/i.test(userAgent)) return true;
  if (/Windows|CrOS/i.test(userAgent)) return false;
  if (/Android/i.test(userAgent)) return !/Android TV|GoogleTV|SmartTV/i.test(userAgent);
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

/** The stick is circular and preserves the direction even at full extension.
 * @param {number} dx @param {number} dz @param {number} radius */
export function stickVector(dx, dz, radius) {
  const magnitude = Math.hypot(dx, dz);
  if (!magnitude || radius <= 0) return { x: 0, z: 0 };
  const strength = deadZone(Math.min(1, magnitude / radius));
  return { x: (dx / magnitude) * strength, z: (dz / magnitude) * strength };
}

/** Touch actions stay in the same screen positions; a held control retains
 * its original action across a possession change until the finger lifts.
 * @param {boolean} hasBall @param {boolean} teamGame @param {boolean} boostReady */
export function touchLayout(hasBall, teamGame, boostReady) {
  return {
    cross: hasBall ? ['cross', 'CROSS'] : ['steal', 'STEAL'],
    spin: hasBall ? ['spin', 'SPIN'] : ['stance', 'GUARD'],
    step: hasBall ? ['step', 'STEP BACK'] : null,
    fake: hasBall ? ['fake', 'FAKE'] : null,
    pass: hasBall && teamGame ? ['pass', 'PASS'] : null,
    boost: boostReady ? ['boost', 'BOOST'] : null,
    sprint: ['sprint', 'SPRINT'],
    primary: hasBall ? ['shoot', 'SHOOT / DUNK'] : ['block', 'BLOCK'],
  };
}

/** @param {{root: HTMLElement, focus: () => void, canPlay: () => boolean}} ctx */
export function createTouchInput({ root, focus, canPlay }) {
  const buffer = createInputBuffer();
  const stick = /** @type {HTMLElement} */ (root.querySelector('[data-stick]'));
  const knob = /** @type {HTMLElement} */ (stick.querySelector('i'));
  /** @type {number|null} */
  let stickId = null;
  let vector = { x: 0, z: 0 };
  /** @type {Map<number,string>} */
  const pointers = new Map();

  /** @param {PointerEvent} event */
  function move(event) {
    if (stickId !== event.pointerId) return;
    const rect = stick.getBoundingClientRect();
    const radius = Math.max(1, rect.width * 0.32);
    vector = stickVector(
      event.clientX - rect.x - rect.width / 2,
      event.clientY - rect.y - rect.height / 2,
      radius,
    );
    knob.style.transform = `translate(${vector.x * radius}px, ${vector.z * radius}px)`;
  }
  function resetStick() {
    stickId = null;
    vector = { x: 0, z: 0 };
    knob.style.transform = '';
  }
  /** @param {PointerEvent} event */
  function release(event) {
    if (stickId === event.pointerId) resetStick();
    const action = pointers.get(event.pointerId);
    if (!action) return;
    pointers.delete(event.pointerId);
    if (![...pointers.values()].includes(action)) {
      buffer.release(bindings[action]);
      root.querySelector(`[data-action="${action}"]`)?.classList.remove('held');
    }
  }
  stick.addEventListener('pointerdown', (event) => {
    if (!canPlay() || stickId !== null) return;
    event.preventDefault();
    focus();
    stickId = event.pointerId;
    stick.setPointerCapture(event.pointerId);
    move(event);
  });
  stick.addEventListener('pointermove', move);
  const controls = Array.from(root.querySelectorAll('button[data-slot]')).filter(
    (button) => button instanceof HTMLButtonElement,
  );
  for (const button of controls) {
    button.addEventListener('pointerdown', (event) => {
      const action = button.dataset.action || '';
      if (!canPlay() || button.hidden || !bindings[action]) return;
      event.preventDefault();
      focus();
      pointers.set(event.pointerId, action);
      button.setPointerCapture(event.pointerId);
      buffer.press(bindings[action], bindings);
      button.classList.add('held');
    });
  }
  // Release even when a finger slides off a control or the browser cancels it.
  root.addEventListener('pointerup', release);
  root.addEventListener('lostpointercapture', release);
  root.addEventListener('pointercancel', () => clear());
  function clear() {
    resetStick();
    pointers.clear();
    buffer.clear();
    root.querySelectorAll('.held').forEach((button) => button.classList.remove('held'));
  }
  return {
    clear,
    /** @param {boolean} hasBall @param {boolean} teamGame @param {boolean} boostReady */
    updateContext(hasBall, teamGame, boostReady) {
      const layout = touchLayout(hasBall, teamGame, boostReady);
      for (const button of controls) {
        if (button.classList.contains('held')) continue;
        const slot = /** @type {keyof typeof layout} */ (button.dataset.slot);
        const value = layout[slot];
        button.hidden = !value;
        if (!value) continue;
        if (button.dataset.action !== value[0]) button.dataset.action = value[0];
        if (button.textContent !== value[1]) button.textContent = value[1];
      }
    },
    /** @param {ReturnType<ReturnType<typeof createInputBuffer>['sample']>} input */
    merge(input) {
      const touch = buffer.sample(bindings);
      if (vector.x || vector.z) {
        input.x = vector.x;
        input.z = vector.z;
      }
      for (const action of /** @type {const} */ ([
        'shoot',
        'sprint',
        'steal',
        'block',
        'stance',
        'boost',
      ])) {
        input[action] ||= touch[action];
      }
      input.move ||= touch.move;
      input.pass ||= touch.pass;
      return input;
    },
  };
}
