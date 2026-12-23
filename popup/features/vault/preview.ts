import type { FilterState } from '@core/types';
import type { TabSnapshot } from '@popup/state/live-tab-refresh';
import { TabsService } from '@platform';
import { collectVaultTabs } from '@application/save-vault';
import { byId } from '@popup/ui/elements';
import { handleAsync } from '@popup/ui/async';
import { renderEmptyState } from '@popup/ui/empty-state';
import { buildTabRow, reuseTabRow } from '@popup/ui/lists/tab-row';
import { renderKeyedList } from '@popup/ui/lists/keyed-list';

export function renderVaultPreview(snapshot: TabSnapshot, filterState: FilterState) {
  const section = byId('vaultMatchSection');
  const list = byId('vaultMatchList');
  const badge = byId('vaultMatchBadge');
  const onBadge = byId('vaultFilterBadge');

  onBadge.style.display = filterState.hasFilters() ? '' : 'none';

  if (!filterState.hasFilters()) {
    section.style.display = 'none';
    return;
  }

  const tabs = snapshot.current?.tabs;
  if (!tabs) return;
  const matched = collectVaultTabs(tabs, {
    filterState,
    skipPinned: byId('skipPinned').checked,
    skipDupes: byId('skipDupes').checked,
  });
  section.style.display = '';
  badge.textContent = String(matched.length);

  if (!matched.length) {
    renderEmptyState(list, {
      icon: '⚠',
      title: 'No tabs match',
      subtitle: 'No open tabs match the current filter',
      titleColor: 'var(--danger)',
    });
    return;
  }

  renderKeyedList(
    list,
    matched,
    (tab) => tab.id,
    (tab, state) =>
      reuseTabRow(state, tab, () => buildTabRow(tab, { onFocus: handleAsync(TabsService.focus) })),
  );
}
