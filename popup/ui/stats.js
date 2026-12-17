import { countDuplicateGroups } from '../../core/duplicates.js';

export function formatTabCount(shown, total) {
  return shown < total ? `${shown} of ${total}` : String(shown);
}

export function renderGlobalStats({ tabs, windowCount }) {
  document.getElementById('gWindowsOpen').textContent = windowCount;
  document.getElementById('gTabsOpen').textContent = tabs.length;

  const dupCount = countDuplicateGroups(tabs);
  const badge = document.getElementById('gDupCount');
  badge.textContent = dupCount;
  badge.classList.toggle('zero', dupCount === 0);
}
