import { showToast } from './toast.js';

export function showActionResult({ closed, moved, skipped, failed }) {
  const movedTabs = moved !== undefined;
  const completed = movedTabs ? moved : closed;
  const notes = [`${movedTabs ? 'Moved' : 'Closed'} ${completed} tab(s)`];
  if (skipped) notes.push(`${skipped} skipped`);
  if (failed) notes.push(`${failed} failed`);
  showToast(notes.join(' · '), failed ? 'error' : skipped ? 'info' : 'success');
}
