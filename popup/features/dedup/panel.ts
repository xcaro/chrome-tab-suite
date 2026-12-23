import { initDuplicateList } from './list.ts';
import { handleAsync, reportUiError } from '@popup/ui/async';
import type { TabSnapshot } from '@popup/state/live-tab-refresh';
import type { Tab } from '@core/types';
import { byId } from '@popup/ui/elements';
import { StorageService, TabsService } from '@platform';
import { closeMatchingTabs } from '@application/tab-actions';
import { createFilterState } from '@core/filters';
import { buildWindowContext } from '@core/windows';
import { bindBulkAction, withButtonLock } from '@popup/ui/buttons';
import { confirmCloseDuplicates, confirmCloseTabs } from '@popup/ui/close-tabs-dialog';
import { createDomainFilter } from '@popup/ui/domain-filter';
import { showActionResult } from '@popup/ui/action-result';
import { errorMessage, showToast } from '@popup/ui/toast';
import { filterDuplicateGroups } from '@core/duplicates';
import { closeDuplicateGroups, closeEntireDuplicateGroup } from '@popup/commands';

export function init(snapshot: TabSnapshot) {
  const filterState = createFilterState();
  const renderList = initDuplicateList({
    focus: handleAsync(TabsService.focus),
    async closeGroup(tabs, button) {
      await withButtonLock(button, async () => {
        try {
          if (!(await confirmCloseTabs(tabs.length, 'in this duplicate group'))) return;
          showActionResult(await closeEntireDuplicateGroup(tabs));
          await snapshot.refresh();
        } catch (err) {
          showToast('Could not close the duplicate group: ' + errorMessage(err), 'error');
        }
      });
    },
    async closeTab(tab, removeTabRow) {
      const result = await closeMatchingTabs([tab]);
      if (result.closed) removeTabRow();
      showActionResult(result);
      await snapshot.refresh();
    },
  });
  let keepNewest = true;
  let visibleGroups: Tab[][] = [];

  function render() {
    if (!snapshot.current) return;
    const { tabs: allTabs, duplicateGroups } = snapshot.current;
    const groups = filterDuplicateGroups(duplicateGroups, filterState.filters);
    visibleGroups = groups;
    enableClose(groups.length > 0);
    renderList(groups, buildWindowContext(allTabs).windowNames, filterState.hasFilters());
  }

  async function closeAll() {
    const groups = visibleGroups;
    const options = { keepNewest };
    try {
      if (!(await confirmCloseDuplicates(groups.length, options.keepNewest))) return;
      showActionResult(await closeDuplicateGroups(groups, options));
      await snapshot.refresh();
    } catch (err) {
      showToast('Could not close duplicate tabs: ' + errorMessage(err), 'error');
    }
  }

  function applyKeepUI(newest: boolean) {
    keepNewest = newest;
    const label = byId('keepModeLabel');
    if (!label) return;
    label.textContent = newest ? 'Newest' : 'Oldest';
    label.style.color = newest ? 'var(--accent)' : 'var(--warn)';
  }

  async function setKeepUI(newest: boolean) {
    applyKeepUI(newest);
    await StorageService.setEnabled('keepNewest', newest);
  }

  async function loadKeepMode() {
    const newest = await StorageService.isEnabled('keepNewest', true);
    const keepToggle = byId('keepModeToggle');
    if (keepToggle) keepToggle.checked = newest;
    applyKeepUI(newest);
  }

  createDomainFilter({
    tagsEl: byId('dedupDomainTags'),
    inputEl: byId('dedupDomainInput'),
    addBtn: byId('dedupAddDomainBtn'),
    filterState,
    onChange: () => {
      byId('dedupFilterHint').style.display = filterState.hasFilters() ? '' : 'none';
      byId('dedupFilterBadge').style.display = filterState.hasFilters() ? '' : 'none';
      render();
    },
  });

  const enableClose = bindBulkAction(byId('btnDedupeClose'), closeAll);

  byId('btnDedupeScan').addEventListener('click', () => {
    const btn = byId('btnDedupeScan');
    btn.textContent = '↻ Scanning...';
    void snapshot.refresh().finally(() => {
      btn.textContent = '↻ Rescan';
    });
  });

  const keepToggle = byId('keepModeToggle');
  if (keepToggle) {
    keepToggle.addEventListener(
      'change',
      handleAsync(() => setKeepUI(keepToggle.checked)),
    );
  }

  loadKeepMode().catch(reportUiError);
  return render;
}
