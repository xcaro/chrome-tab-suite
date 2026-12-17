// =============================================================
// popup/panels/dedup.js
// =============================================================

import { closeMatchingTabs, TabsService } from '../../platform/chrome/tabs.js';
import { duplicateKey } from '../../core/duplicates.js';
import { createFilterState } from '../../core/filters.js';
import { StorageService } from '../../platform/chrome/storage.js';
import { buildWindowContext } from '../../core/windows.js';
import { withButtonLock } from '../ui/buttons.js';
import { createDomainFilter } from '../ui/domain-filter.js';
import { buildExpandableGroup } from '../ui/expandable-group.js';
import { renderKeyedList } from '../ui/keyed-list.js';
import { renderEmptyState } from '../ui/empty-state.js';
import { showActionResult } from '../ui/action-result.js';
import { showToast } from '../ui/toast.js';
import {
  buildDuplicateModel, closeDuplicateGroups, closeEntireDuplicateGroup,
} from '../usecases/dedupe-tabs.js';

export function init(snapshot) {
  const filterState = createFilterState();
  const expandedGroups = new Set();
  let keepNewest = true;
  let visibleGroups = [];

  function render() {
    const allTabs = snapshot.current?.tabs;
    if (!allTabs) return;
    const { groups } = buildDuplicateModel(allTabs, filterState);
    visibleGroups = groups;
    const list = document.getElementById('dupList');
    const badge = document.getElementById('dupBadge');
    const btnClose = document.getElementById('btnDedupeClose');
    const { windowNames } = buildWindowContext(allTabs);

    if (!groups.length) {
      badge.style.display = 'none';
      btnClose.disabled = true;
      const msg = filterState.hasFilters() ? 'No duplicates in filtered domains' : 'No duplicate tabs!';
      renderEmptyState(list, { icon: '✓', title: msg, subtitle: 'All tabs are unique' });
      return;
    }

    badge.style.display = '';
    badge.textContent = groups.length;
    btnClose.disabled = false;
    renderKeyedList(list, groups, tabs => duplicateKey(tabs[0]),
      (tabs, state) => buildDuplicateGroup(tabs, windowNames, state));
  }

  function buildDuplicateGroup(tabs, windowNames, state) {
    const key = state.key;
    return buildExpandableGroup({
      classPrefix: 'dedup',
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
        onClick: ({ event }) => withButtonLock(event.currentTarget, async () => {
          try {
            showActionResult(await closeEntireDuplicateGroup(tabs));
            await snapshot.refresh();
          } catch (err) {
            showToast('Could not close the duplicate group: ' + err.message, 'error');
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
    await withButtonLock('btnDedupeClose', async () => {
      try {
        showActionResult(await closeDuplicateGroups(visibleGroups, { keepNewest }));
        await snapshot.refresh();
      } catch (err) {
        showToast('Could not close duplicate tabs: ' + err.message, 'error');
      }
    });
  }

  function applyKeepUI(newest) {
    keepNewest = newest;
    const label = document.getElementById('keepModeLabel');
    if (!label) return;
    label.textContent = newest ? 'Newest' : 'Oldest';
    label.style.color = newest ? 'var(--accent)' : 'var(--warn)';
  }

  async function setKeepUI(newest) {
    applyKeepUI(newest);
    await StorageService.setEnabled('keepNewest', newest);
  }

  async function loadKeepMode() {
    const newest = await StorageService.isEnabled('keepNewest', true);
    const keepToggle = document.getElementById('keepModeToggle');
    if (keepToggle) keepToggle.checked = newest;
    applyKeepUI(newest);
  }

  createDomainFilter({
    tagsEl: document.getElementById('dedupDomainTags'),
    inputEl: document.getElementById('dedupDomainInput'),
    addBtn: document.getElementById('dedupAddDomainBtn'),
    filterState,
    onChange: () => {
      document.getElementById('dedupFilterHint').style.display = filterState.hasFilters() ? '' : 'none';
      document.getElementById('dedupFilterBadge').style.display = filterState.hasFilters() ? '' : 'none';
      render();
    },
  });

  document.getElementById('btnDedupeClose').addEventListener('click', closeAll);

  document.getElementById('btnDedupeScan').addEventListener('click', () => {
    const btn = document.getElementById('btnDedupeScan');
    btn.textContent = '↻ Scanning...';
    snapshot.refresh().finally(() => { btn.textContent = '↻ Rescan'; });
  });

  const keepToggle = document.getElementById('keepModeToggle');
  if (keepToggle) {
    keepToggle.addEventListener('change', () => setKeepUI(keepToggle.checked));
  }

  loadKeepMode();
  return render;
}
