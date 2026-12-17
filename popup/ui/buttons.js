// =============================================================
// popup/ui/buttons.js
// =============================================================

export async function withButtonLock(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try { return await fn(); } finally { btn.disabled = false; }
}

// Live renders can change eligibility while the previous selection is in flight.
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
