// =============================================================
// popup/panels/dedup.js
// =============================================================

import { duplicateKey } from '../../core/duplicates.js';
import { createFilterState } from '../../core/filters.js';
import { StorageService } from '../../core/storage.js';
import { buildWindowContext } from '../../core/windows.js';
import { withButtonLock } from '../ui/buttons.js';
import { createDomainFilter } from '../ui/domain-filter.js';
import { buildExpandableGroup } from '../ui/expandable-group.js';
import { renderEmptyState } from '../ui/empty-state.js';
import { showActionResult } from '../ui/action-result.js';
import { showToast } from '../ui/toast.js';
import {
  buildDuplicateModel, closeDuplicateGroups, closeEntireDuplicateGroup, closeTabBestEffort, focusTab,
} from '../usecases/dedupe-tabs.js';

const _filter = createFilterState();
const _expandedGroups = new Set();
let _snapshot;
let _keepNewest = true;
let _visibleGroups = [];

function render() {
  const allTabs = _snapshot.current?.tabs;
  if (!allTabs) return;
  const { groups } = buildDuplicateModel(allTabs, _filter);
  _visibleGroups = groups;
  const list = document.getElementById('dupList');
  const badge = document.getElementById('dupBadge');
  const btnClose = document.getElementById('btnDedupeClose');
  const { windowNames } = buildWindowContext(allTabs);

  if (!groups.length) {
    badge.style.display = 'none';
    btnClose.disabled = true;
    const msg = _filter.hasFilters() ? 'No duplicates in filtered domains' : 'No duplicate tabs!';
    renderEmptyState(list, { icon: '✓', title: msg, subtitle: 'All tabs are unique' });
    return;
  }

  badge.style.display = '';
  badge.textContent = groups.length;
  btnClose.disabled = false;
  list.innerHTML = '';
  for (const tabs of groups) list.appendChild(buildDuplicateGroup(tabs, windowNames));
}

function buildDuplicateGroup(tabs, windowNames) {
  const key = duplicateKey(tabs[0]);
  return buildExpandableGroup({
    classPrefix: 'dedup',
    tabs,
    windowNames,
    removeGroupWhenSingle: true,
    onFocus: focusTab,
    initiallyExpanded: _expandedGroups.has(key),
    onExpandedChange: expanded => {
      if (expanded) _expandedGroups.add(key);
      else _expandedGroups.delete(key);
    },
    headerActions: [{
      label: '✕',
      className: 'close-tab-btn',
      title: 'Close all tabs in this duplicate group',
      onClick: ({ event }) => withButtonLock(event.currentTarget, async () => {
        try {
          showActionResult(await closeEntireDuplicateGroup(tabs));
          await _snapshot.refresh();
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
        const result = await closeTabBestEffort(tab);
        if (result.closed) removeTabRow();
        showActionResult(result);
        await _snapshot.refresh();
      },
    }],
  });
}

async function closeAll() {
  await withButtonLock('btnDedupeClose', async () => {
    try {
      showActionResult(await closeDuplicateGroups(_visibleGroups, { keepNewest: _keepNewest }));
      await _snapshot.refresh();
    } catch (err) {
      showToast('Could not close duplicate tabs: ' + err.message, 'error');
    }
  });
}

function applyKeepUI(newest) {
  _keepNewest = newest;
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

export function init(snapshot) {
  _snapshot = snapshot;
  createDomainFilter({
    tagsEl: document.getElementById('dedupDomainTags'),
    inputEl: document.getElementById('dedupDomainInput'),
    addBtn: document.getElementById('dedupAddDomainBtn'),
    filterState: _filter,
    onChange: () => {
      document.getElementById('dedupFilterHint').style.display = _filter.hasFilters() ? '' : 'none';
      document.getElementById('dedupFilterBadge').style.display = _filter.hasFilters() ? '' : 'none';
      render();
    },
  });

  document.getElementById('btnDedupeClose').addEventListener('click', closeAll);

  document.getElementById('btnDedupeScan').addEventListener('click', () => {
    const btn = document.getElementById('btnDedupeScan');
    btn.textContent = '↻ Scanning...';
    _snapshot.refresh().finally(() => { btn.textContent = '↻ Rescan'; });
  });

  const keepToggle = document.getElementById('keepModeToggle');
  if (keepToggle) {
    keepToggle.addEventListener('change', () => setKeepUI(keepToggle.checked));
  }

  loadKeepMode();
  return render;
}
