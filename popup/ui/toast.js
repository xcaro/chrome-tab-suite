// =============================================================
// popup/ui/toast.js
// =============================================================

import { byId } from './elements.js';

/** @type {number | undefined} */
let _toastTimer;

/** @param {unknown} error */
export function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * @param {string} msg
 * @param {'success' | 'info' | 'error'} [type]
 */
export function showToast(msg, type = 'success') {
  const el = byId('toast');
  const pfx = { success: '✅ ', error: '❌ ', info: 'ℹ️ ' }[type] ?? '';
  el.textContent = pfx + msg;
  el.className   = `toast ${type} show`;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { el.className = 'toast'; }, 3200);
}
