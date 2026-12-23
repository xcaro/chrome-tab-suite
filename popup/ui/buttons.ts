// =============================================================
// popup/ui/buttons.ts
// =============================================================

import { handleAsync } from './async.ts';

function lockButton(button: HTMLButtonElement) {
  // A modal cannot return focus to its trigger while the trigger is disabled.
  const focused = document.activeElement === button;
  button.disabled = true;
  return (enabled = true) => {
    button.disabled = !enabled;
    const active = document.activeElement;
    if (focused && enabled && (active === document.body || active?.closest('dialog:not([open])')))
      button.focus();
  };
}

export async function withButtonLock<T>(btn: HTMLButtonElement, fn: () => Promise<T>) {
  if (btn.disabled) return;
  const unlock = lockButton(btn);
  try {
    return await fn();
  } finally {
    unlock();
  }
}

// Live renders can change eligibility while the previous selection is in flight.
export function bindBulkAction(
  button: HTMLButtonElement,
  action: () => Promise<void>,
): (enabled: boolean) => void {
  let running = false;
  let eligible = false;
  button.disabled = true;
  button.addEventListener(
    'click',
    handleAsync(async () => {
      if (running || !eligible) return;
      running = true;
      const unlock = lockButton(button);
      try {
        await action();
      } finally {
        running = false;
        unlock(eligible);
      }
    }),
  );
  return (enabled) => {
    eligible = enabled;
    button.disabled = running || !eligible;
  };
}
