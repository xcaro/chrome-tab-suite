// =============================================================
// popup/panels/manager.js
// =============================================================

import { closeMatchingTabs, TabsService } from '../../platform/chrome/tabs.js';
import { BookmarkService } from '../../platform/chrome/bookmarks.js';
import { groupTabsByWindow, windowHueForId } from '../../core/windows.js';
import { planTabEdgeMove } from '../../core/tab-actions.js';
import { createDomainFilter } from '../ui/domain-filter.js';
import { buildExpandableGroup } from '../ui/expandable-group.js';
import { renderEmptyState } from '../ui/empty-state.js';
import { buildBookmarkRibbon, buildTabRow } from '../ui/tab-row.js';
import { showActionResult } from '../ui/action-result.js';
import { showToast } from '../ui/toast.js';
import { withButtonLock } from '../ui/buttons.js';
import {
  buildManagerModel,
  mergeWindowsInto, moveTabsToNewWindow, moveTabsToWindowEdge, sortedRoots,
} from '../usecases/manage-tabs.js';

function hideMergeControls() {
  const root = document.getElementById('mergeWindowActions');
  if (!root) return;
  root.style.display = 'none';
  root.replaceChildren();
}

export function init(filterState, snapshot) {
  let hostOnly = false;
  let visibleTabs = [];
  let pendingMove = null;
  const moveDialog = document.getElementById('moveWindowConfirm');
  const selectedWindows = new Set();
  const expandedRoots = new Set();
  const arrangingWindows = new Set();
  const bookmarkLookups = new Map();

  function renderTabRow(tab, options) {
    const row = buildTabRow(tab, options);
    if (tab.incognito || !tab.url) return row;

    if (!bookmarkLookups.has(tab.url)) {
      bookmarkLookups.set(tab.url, BookmarkService.hasUrl(tab.url).catch(() => false));
    }
    bookmarkLookups.get(tab.url).then(bookmarked => {
      if (bookmarked) row.appendChild(buildBookmarkRibbon());
    });
    return row;
  }

  function selectedWindowIds(windowNames) {
    return [...windowNames.keys()].filter(id => selectedWindows.has(id));
  }

  function renderMergeControls(windowNames) {
    const selected = selectedWindowIds(windowNames);
    const root = document.getElementById('mergeWindowActions');
    if (!root || selected.length < 2) {
      hideMergeControls();
      return;
    }

    root.style.display = '';
    root.replaceChildren();

    selected.forEach(targetWindowId => {
      const targetLabel = windowNames.get(targetWindowId);
      const sourceWindowIds = selected.filter(id => id !== targetWindowId);
      const sourceLabels = sourceWindowIds.map(id => windowNames.get(id)).join(', ');

      const btn = document.createElement('button');
      btn.className = 'btn btn-ghost';
      btn.dataset.targetWindowId = String(targetWindowId);
      btn.dataset.sourceWindowIds = sourceWindowIds.join(',');
      btn.innerHTML = `<span>⤷</span> Append into ${targetLabel}`;
      btn.title = `Move all tabs from ${sourceLabels} into ${targetLabel}`;
      btn.addEventListener('click', e => mergeWindowsFromButton(e.currentTarget));
      root.appendChild(btn);
    });
  }

  async function mergeWindowsFromButton(btn) {
    const targetWindowId = Number(btn.dataset.targetWindowId);
    const sourceWindowIds = (btn.dataset.sourceWindowIds || '')
      .split(',')
      .map(id => Number(id))
      .filter(id => id && id !== targetWindowId);
    if (!targetWindowId || !sourceWindowIds.length) return;

    await withButtonLock(btn, async () => {
      try {
        const result = await mergeWindowsInto({ sourceWindowIds, targetWindowId });
        selectedWindows.clear();
        showActionResult(result);
        await snapshot.refresh();
      } catch (err) {
        showToast('Could not merge windows: ' + err.message, 'error');
      }
    });
  }

  function setEmptyState(list, badge, btnAll, btnNewWindow, message) {
    badge.style.display = btnAll.style.display = btnNewWindow.style.display = 'none';
    btnAll.disabled = btnNewWindow.disabled = true;
    renderEmptyState(list, {
      icon: '✓',
      title: message,
      subtitle: filterState.hasFilters() ? 'No open tabs match the current filter' : 'No tabs are currently open',
    });
  }

  function renderWindowFilter(windowNames, windowTabCounts) {
    const row  = document.getElementById('closerWindowFilterRow');
    const list = document.getElementById('closerWindowTags');
    if (!row || !list) return;

    if (filterState.hasFilters() || windowNames.size < 2) {
      row.style.display = 'none';
      selectedWindows.clear();
      return;
    }

    for (const winId of selectedWindows) {
      if (!windowNames.has(winId)) selectedWindows.delete(winId);
    }

    row.style.display = '';
    const tags = new Map();
    for (const tag of [...list.children]) {
      const winId = Number(tag.dataset.windowId);
      if (windowNames.has(winId)) tags.set(winId, tag);
      else tag.remove();
    }

    let index = 0;
    for (const [winId, label] of windowNames) {
      let tag = tags.get(winId);
      if (!tag) {
        tag = document.createElement('button');
        tag.type = 'button';
        tag.className = 'tag window-tag';
        tag.dataset.windowId = String(winId);
        tag.addEventListener('click', () => {
          selectedWindows.has(winId) ? selectedWindows.delete(winId) : selectedWindows.add(winId);
          render();
        });
      }
      const selected = selectedWindows.has(winId);
      const count = windowTabCounts.get(winId);
      const text = count ? `${label} (${count})` : label;
      if (tag.textContent !== text) tag.textContent = text;
      tag.classList.toggle('window-tag-active', selected);
      tag.setAttribute('aria-pressed', String(selected));
      tag.style.setProperty('--w-hue', windowHueForId(windowNames, winId));
      tag.title = `${selected ? 'Deselect' : 'Select'} ${label}`;
      if (list.children[index] !== tag) list.insertBefore(tag, list.children[index] ?? null);
      index++;
    }
  }

  function closeRowAction(tab) {
    return {
      label: '✕', className: 'close-tab-btn', title: 'Close this tab',
      onClick: async ({ removeTabRow } = {}) => {
        const result = await closeMatchingTabs([tab]);
        if (result.closed) removeTabRow?.();
        showActionResult(result);
        await snapshot.refresh();
      },
    };
  }

  function makeGroupActions(root, tabs) {
    const actions = [];
    if (tabs.length > 1) {
      actions.push({
        label: '⧉',
        className: 'tab-group-btn',
        title: `Move "${root}" tabs to new window`,
        onClick: () => requestMove(tabs, root),
      });
    }

    actions.push({
      label: '✕',
      className: 'tab-group-btn',
      title: `Close all "${root}" tabs`,
      onClick: async () => {
        showActionResult(await closeMatchingTabs(tabs));
        await snapshot.refresh();
      },
    });

    return actions;
  }

  async function arrangeAtEdge(targets, windowId, edge) {
    if (arrangingWindows.has(windowId)) return;
    arrangingWindows.add(windowId);
    try {
      render();
      showActionResult(await moveTabsToWindowEdge(targets, windowId, edge));
    } catch (err) {
      showToast('Could not arrange tabs: ' + err.message, 'error');
    } finally {
      arrangingWindows.delete(windowId);
      await snapshot.refresh();
    }
  }

  function renderGrouped({ allTabs, scopedTabs, visibleTabs, tree }, list, badge, btnAll, btnNewWindow, windowNames) {
    if (!scopedTabs.length) return setEmptyState(list, badge, btnAll, btnNewWindow, 'No open tabs');
    if (!visibleTabs.length) return setEmptyState(list, badge, btnAll, btnNewWindow, 'No open tabs');

    badge.style.display = '';
    badge.textContent = visibleTabs.length;
    btnAll.style.display = btnNewWindow.style.display = 'none';
    const groups = document.createDocumentFragment();
    const allByWindow = groupTabsByWindow(allTabs);

    for (const root of sortedRoots(tree)) {
      const tabs = tree.get(root);
      const byWindow = groupTabsByWindow(tabs);
      const winCount = byWindow.size;
      const group = buildExpandableGroup({
        classPrefix: 'manager',
        title: root,
        tabs,
        countLabel: tabs.length > 1 ? `${tabs.length}` : '',
        headerActions: makeGroupActions(root, tabs),
        windowActions: (windowId, label) => {
          const targets = byWindow.get(windowId);
          return ['left', 'right'].map(edge => {
            const plan = planTabEdgeMove(targets, allByWindow.get(windowId), edge);
            return {
              label: edge === 'left' ? '⇤' : '⇥',
              className: 'window-edge-btn',
              title: `Move unpinned ${root} tabs to the ${edge} edge of ${label}`,
              disabled: arrangingWindows.has(windowId) || !plan.ids.length,
              onClick: () => arrangeAtEdge(targets, windowId, edge),
            };
          });
        },
        rowActions: tab => [closeRowAction(tab)],
        renderTabRow,
        windowNames,
        onFocus: TabsService.focus,
        initiallyExpanded: expandedRoots.has(root),
        onExpandedChange: expanded => {
          if (expanded) expandedRoots.add(root);
          else expandedRoots.delete(root);
        },
      });

      if (tabs.length > 1) {
        const countEl = group.querySelector('.manager-count');
        const winBadge = document.createElement('span');
        winBadge.className = 'manager-count win-count-badge';
        winBadge.textContent = `${winCount}w`;
        winBadge.title = `${winCount} window${winCount > 1 ? 's' : ''}`;
        countEl?.after(winBadge);
      }

      groups.appendChild(group);
    }
    list.replaceChildren(groups);
  }

  function renderFiltered({ visibleTabs }, list, badge, btnAll, btnNewWindow) {

    if (!visibleTabs.length) return setEmptyState(list, badge, btnAll, btnNewWindow, 'No matching tabs');

    badge.style.display = '';
    badge.textContent = visibleTabs.length;
    btnAll.disabled = btnNewWindow.disabled = hostOnly;
    btnAll.style.display = btnNewWindow.style.display = hostOnly ? 'none' : '';
    list.innerHTML = '';
    visibleTabs.forEach(tab => list.appendChild(renderTabRow(tab, {
      actions: [closeRowAction(tab)],
      onFocus: TabsService.focus,
      classPrefix: 'manager',
    })));
  }

  function render() {
    const tabs = snapshot.current?.tabs;
    if (!tabs) return;
    bookmarkLookups.clear();
    const list = document.getElementById('closerList');
    const badge = document.getElementById('closerBadge');
    const btnAll = document.getElementById('btnCloserCloseAll');
    const btnNewWindow = document.getElementById('btnNewWindow');
    const model = buildManagerModel(tabs, {
      filterState,
      hostOnly,
      selectedWindowIds: selectedWindows,
    });
    visibleTabs = model.visibleTabs;
    const { windowContext } = model;
    const { windowNames, windowTabCounts } = windowContext;

    renderWindowFilter(windowNames, windowTabCounts);
    renderMergeControls(windowNames);
    if (filterState.hasFilters()) renderFiltered(model, list, badge, btnAll, btnNewWindow);
    else renderGrouped(model, list, badge, btnAll, btnNewWindow, windowNames);
  }

  async function closeAll() {
    await withButtonLock('btnCloserCloseAll', async () => {
      try {
        showActionResult(await closeMatchingTabs(visibleTabs));
        await snapshot.refresh();
      } catch (err) {
        showToast('Could not close tabs: ' + err.message, 'error');
      }
    });
  }

  function requestMove(tabs, root) {
    if (pendingMove || !tabs.length) return;
    pendingMove = tabs;
    const count = `${tabs.length} ${tabs.length === 1 ? 'tab' : 'tabs'}`;
    const selection = root ? `${count} from ${root}` : `${count} matching your filter`;
    document.getElementById('moveWindowNote').textContent = `${selection} will move. This cannot be undone.`;
    moveDialog.returnValue = 'cancel';
    moveDialog.showModal();
  }

  moveDialog.addEventListener('close', async () => {
    try {
      if (!pendingMove || moveDialog.returnValue !== 'move') return;
      showActionResult(await moveTabsToNewWindow(pendingMove));
      await snapshot.refresh();
    } catch (err) {
      showToast('Could not move tabs: ' + err.message, 'error');
    } finally {
      pendingMove = null;
    }
  });

  const hint  = document.getElementById('closerFilterHint');
  const badge = document.getElementById('closerFilterBadge');
  const label = document.getElementById('closerListLabel');

  const domainFilter = createDomainFilter({
    tagsEl: document.getElementById('closerDomainTags'),
    inputEl: document.getElementById('closerDomainInput'),
    addBtn: document.getElementById('closerAddDomainBtn'),
    filterState,
    onChange: () => {
      syncFilter();
      render();
    },
  });

  function syncFilter() {
    domainFilter.render();
    const hasFilter = filterState.hasFilters();
    hint.style.display = hasFilter ? '' : 'none';
    badge.style.display = hasFilter ? '' : 'none';
    if (label) label.textContent = hasFilter ? 'Matched tabs' : 'All tabs';
  }

  document.getElementById('closerHostOnlyToggle').addEventListener('change', e => {
    hostOnly = e.target.checked;
    render();
  });

  document.getElementById('btnCloserCloseAll').addEventListener('click', closeAll);
  document.getElementById('btnNewWindow').addEventListener('click', () => requestMove(visibleTabs));
  return () => {
    syncFilter();
    return render();
  };
}
