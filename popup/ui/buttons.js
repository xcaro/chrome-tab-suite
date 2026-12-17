// =============================================================
// popup/ui/buttons.js
// =============================================================

/**
 * @template T
 * @param {HTMLButtonElement} btn
 * @param {() => Promise<T>} fn
 */
export async function withButtonLock(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try { return await fn(); } finally { btn.disabled = false; }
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
  function update() {
    button.disabled = running || !eligible;
  }
  update();
  button.addEventListener('click', async () => {
    if (running || !eligible) return;
    running = true;
    update();
    try {
      await action();
    } finally {
      running = false;
      update();
    }
  });
  return enabled => {
    eligible = enabled;
    update();
  };
}
