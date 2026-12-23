/** @import { TabSnapshot } from '@popup/state/live-tab-refresh' */
/** @import { NodeState } from '@popup/ui/keyed-list' */
/** @import { Tab, WindowNames } from '@core/types' */

// =============================================================
// popup/panels/dedup.js
// =============================================================

import { byId } from '@popup/ui/elements';
import { StorageService, TabsService } from '@platform';
import { closeMatchingTabs } from '@application/tab-actions';
import { duplicateKey } from '@core/duplicates';
import { createFilterState } from '@core/filters';
import { buildWindowContext } from '@core/windows';
import { bindBulkAction, withButtonLock } from '@popup/ui/buttons';
import { confirmCloseDuplicates, confirmCloseTabs } from '@popup/ui/close-tabs-dialog';
import { createDomainFilter } from '@popup/ui/domain-filter';
import { buildExpandableGroup } from '@popup/ui/expandable-group';
import { renderKeyedList } from '@popup/ui/keyed-list';
import { renderEmptyState } from '@popup/ui/empty-state';
import { showActionResult } from '@popup/ui/action-result';
import { errorMessage, showToast } from '@popup/ui/toast';
import { buildDuplicateModel } from '@application/dedupe-tabs';
import { closeDuplicateGroups, closeEntireDuplicateGroup } from '@popup/commands';

/** @param {TabSnapshot} snapshot */
export function init(snapshot) {
  const filterState = createFilterState();
  /** @type {Set<string | null>} */
  const expandedGroups = new Set();
  let keepNewest = true;
  /** @type {Tab[][]} */
  let visibleGroups = [];

  function render() {
    const allTabs = snapshot.current?.tabs;
    if (!allTabs) return;
    const { groups } = buildDuplicateModel(allTabs, filterState);
    visibleGroups = groups;
    const list = byId('dupList');
    const badge = byId('dupBadge');
    enableClose(groups.length > 0);
    const { windowNames } = buildWindowContext(allTabs);

    if (!groups.length) {
      badge.style.display = 'none';
      const msg = filterState.hasFilters() ? 'No duplicates in filtered domains' : 'No duplicate tabs!';
      renderEmptyState(list, { icon: '✓', title: msg, subtitle: 'All tabs are unique' });
      return;
    }

    badge.style.display = '';
    badge.textContent = String(groups.length);
    renderKeyedList(list, groups, tabs => duplicateKey(tabs[0]),
      (tabs, state) => buildDuplicateGroup(tabs, windowNames, state));
  }

  /**
   * @param {Tab[]} tabs
   * @param {WindowNames} windowNames
   * @param {NodeState & { key: string | null }} state
   */
  function buildDuplicateGroup(tabs, windowNames, state) {
    const key = state.key;
    const first = tabs[0];
    return buildExpandableGroup({
      classPrefix: 'dedup',
      title: first.cookieStoreId ? first.cookieStoreId + ' · ' + (first.title || first.url) : first.title,
      tabs,
      windowNames,
      removeGroupWhenSingle: true,
      onFocus: TabsService.focus,
      initiallyExpanded: expandedGroups.has(key),
      onExpandedChange: expanded => {
        if (expanded) expandedGroups.add(key);
        else expandedGroups.delete(key);
      },
      headerActions: [{
        label: '✕',
        className: 'close-tab-btn',
        title: 'Close all tabs in this duplicate group',
        opensDialog: true,
        onClick: ({ event }) => withButtonLock(/** @type {HTMLButtonElement} */ (event.currentTarget), async () => {
          try {
            if (!await confirmCloseTabs(tabs.length, 'in this duplicate group')) return;
            showActionResult(await closeEntireDuplicateGroup(tabs));
            await snapshot.refresh();
          } catch (err) {
            showToast('Could not close the duplicate group: ' + errorMessage(err), 'error');
          }
        }),
      }],
      rowActions: tab => [{
        label: '✕',
        className: 'close-tab-btn',
        title: 'Close this tab',
        onClick: async ({ removeTabRow }) => {
          const result = await closeMatchingTabs([tab]);
          if (result.closed) removeTabRow();
          showActionResult(result);
          await snapshot.refresh();
        },
      }],
    }, state);
  }

  async function closeAll() {
    const groups = visibleGroups;
    const options = { keepNewest };
    try {
      if (!await confirmCloseDuplicates(groups.length, options.keepNewest)) return;
      showActionResult(await closeDuplicateGroups(groups, options));
      await snapshot.refresh();
    } catch (err) {
      showToast('Could not close duplicate tabs: ' + errorMessage(err), 'error');
    }
  }

  /** @param {boolean} newest */
  function applyKeepUI(newest) {
    keepNewest = newest;
    const label = byId('keepModeLabel');
    if (!label) return;
    label.textContent = newest ? 'Newest' : 'Oldest';
    label.style.color = newest ? 'var(--accent)' : 'var(--warn)';
  }

  /** @param {boolean} newest */
  async function setKeepUI(newest) {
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
    snapshot.refresh().finally(() => { btn.textContent = '↻ Rescan'; });
  });

  const keepToggle = byId('keepModeToggle');
  if (keepToggle) {
    keepToggle.addEventListener('change', () => setKeepUI(keepToggle.checked));
  }

  loadKeepMode();
  return render;
}
