// =============================================================
// popup/ui/toast.ts
// =============================================================

import { byId } from './elements.ts';

let _toastTimer: ReturnType<typeof setTimeout> | undefined;

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function showToast(msg: string, type: 'success' | 'info' | 'error' = 'success') {
  const el = byId('toast');
  const pfx = { success: '✅ ', error: '❌ ', info: 'ℹ️ ' }[type] ?? '';
  el.textContent = pfx + msg;
  el.className = `toast ${type} show`;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => {
    el.className = 'toast';
  }, 3200);
}
