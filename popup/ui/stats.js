import { countDuplicateGroups } from '../../core/duplicates.js';
import { isHttpTab } from '../../core/urls.js';

export function renderGlobalStats({ tabs, windowCount }) {
  document.getElementById('gWindowsOpen').textContent = windowCount;
  const webTabs = tabs.filter(isHttpTab);
  document.getElementById('gTabsOpen').textContent = webTabs.length;

  const dupCount = countDuplicateGroups(webTabs);
  const badge = document.getElementById('gDupCount');
  badge.textContent = dupCount;
  badge.classList.toggle('zero', dupCount === 0);
}
