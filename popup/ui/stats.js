/** @import { SnapshotData } from '../state/live-tab-refresh.js' */

import { byId } from './elements.js';
import { countDuplicateGroups } from '../../core/duplicates.js';

/**
 * @param {number} shown
 * @param {number} total
 */
export function formatTabCount(shown, total) {
  return shown < total ? `${shown} of ${total}` : String(shown);
}

/** @param {SnapshotData} snapshot */
export function renderGlobalStats({ tabs, windowCount }) {
  byId('gWindowsOpen').textContent = String(windowCount);
  byId('gTabsOpen').textContent = String(tabs.length);

  const dupCount = countDuplicateGroups(tabs);
  const badge = byId('gDupCount');
  badge.textContent = String(dupCount);
  badge.classList.toggle('zero', dupCount === 0);
}
