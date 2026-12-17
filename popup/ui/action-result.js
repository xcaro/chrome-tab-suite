/** @import { CloseResult, MoveResult } from '../../core/types.js' */

import { showToast } from './toast.js';

/** @param {CloseResult | MoveResult} result */
export function showActionResult(result) {
  const { skipped, failed } = result;
  const movedTabs = 'moved' in result;
  const completed = movedTabs ? result.moved : result.closed;
  const notes = [`${movedTabs ? 'Moved' : 'Closed'} ${completed} tab(s)`];
  if (skipped) notes.push(`${skipped} skipped`);
  if (!movedTabs && result.unknownOrder) notes.push(`Opening order unknown for ${result.unknownOrder} duplicate(s)`);
  if (failed) notes.push(`${failed} failed`);
  showToast(notes.join(' · '), failed ? 'error' : skipped ? 'info' : 'success');
}
