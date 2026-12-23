import type { SnapshotData } from '@popup/state/live-tab-refresh';
import { byId } from './elements.ts';
import { countDuplicateGroups } from '@core/duplicates';

export function formatTabCount(shown: number, total: number) {
  return shown < total ? `${shown} of ${total}` : String(shown);
}

export function renderGlobalStats({ tabs, windowCount }: SnapshotData) {
  byId('gWindowsOpen').textContent = String(windowCount);
  byId('gTabsOpen').textContent = String(tabs.length);

  const dupCount = countDuplicateGroups(tabs);
  const badge = byId('gDupCount');
  badge.textContent = String(dupCount);
  badge.classList.toggle('zero', dupCount === 0);
}
