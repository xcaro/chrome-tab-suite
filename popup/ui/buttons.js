// =============================================================
// popup/ui/buttons.js
// =============================================================

/** @param {HTMLButtonElement} button */
function lockButton(button) {
  // A modal cannot return focus to its trigger while the trigger is disabled.
  const focused = document.activeElement === button;
  button.disabled = true;
  return (enabled = true) => {
    button.disabled = !enabled;
    const active = document.activeElement;
    if (focused && enabled && (active === document.body || active?.closest('dialog:not([open])'))) button.focus();
  };
}

/**
 * @template T
 * @param {HTMLButtonElement} btn
 * @param {() => Promise<T>} fn
 */
export async function withButtonLock(btn, fn) {
  if (btn.disabled) return;
  const unlock = lockButton(btn);
  try { return await fn(); } finally { unlock(); }
}

// Live renders can change eligibility while the previous selection is in flight.
/**
 * @param {HTMLButtonElement} button
 * @param {() => Promise<void>} action
 * @returns {(enabled: boolean) => void}
 */
export function bindBulkAction(button, action) {
  let running = false;
  let eligible = false;
  button.disabled = true;
  button.addEventListener('click', async () => {
    if (running || !eligible) return;
    running = true;
    const unlock = lockButton(button);
    try {
      await action();
    } finally {
      running = false;
      unlock(eligible);
    }
  });
  return enabled => {
    eligible = enabled;
    button.disabled = running || !eligible;
  };
}
