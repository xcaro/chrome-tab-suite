import { showToast } from './toast.js';

export function showActionResult({ closed, moved, skipped, failed, unknownOrder }) {
  const movedTabs = moved !== undefined;
  const completed = movedTabs ? moved : closed;
  const notes = [`${movedTabs ? 'Moved' : 'Closed'} ${completed} tab(s)`];
  if (skipped) notes.push(`${skipped} skipped`);
  if (unknownOrder) notes.push(`Opening order unknown for ${unknownOrder} duplicate(s)`);
  if (failed) notes.push(`${failed} failed`);
  showToast(notes.join(' · '), failed ? 'error' : skipped ? 'info' : 'success');
}
