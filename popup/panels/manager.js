// =============================================================
// popup/panels/manager.js
// =============================================================

import { closeMatchingTabs, TabsService } from '../../platform/chrome/tabs.js';
import { groupTabsByWindow, windowHueForId } from '../../core/windows.js';
import { planTabEdgeMove } from '../../core/tab-actions.js';
import { createDomainFilter } from '../ui/domain-filter.js';
import { buildExpandableGroup } from '../ui/expandable-group.js';
import { renderEmptyState } from '../ui/empty-state.js';
import { formatTabCount } from '../ui/stats.js';
import { buildBookmarkRibbon, buildTabRow, reuseTabRow } from '../ui/tab-row.js';
import { renderKeyedList } from '../ui/keyed-list.js';
import { showActionResult } from '../ui/action-result.js';
import { showToast } from '../ui/toast.js';
import { withButtonLock } from '../ui/buttons.js';
import { initMergeDialog } from '../ui/merge-dialog.js';
import { initTabSort } from '../ui/tab-sort.js';
import { renderTabTree } from '../ui/tab-tree.js';
import { initBranchDialog } from '../ui/branch-dialog.js';
import {
  buildManagerModel, closeManagerGroup,
  moveTabsToNewWindow, moveTabsToWindowEdge, sortedRoots,
} from '../usecases/manage-tabs.js';

export function init(filterState, snapshot, getView = () => 'list') {
  const hostToggle = document.getElementById('closerHostOnlyToggle');
  const blankToggle = document.getElementById('closerBlankOnlyToggle');
  let visibleTabs = [];
  let pendingMove = null;
  const moveDialog = document.getElementById('moveWindowConfirm');
  const selectedWindows = new Set();
  const expandedRoots = new Set();
  const collapsedBranches = new Set();
  const expandedWindows = new Set();
  const treeWindowActions = document.getElementById('treeWindowActions');
  const arrangingWindows = new Set();
  const isBookmarked = snapshot.bookmarks.has;

  const renderMerge = initMergeDialog(snapshot);
  const renderTabSort = initTabSort(snapshot);
  const openBranchDialog = initBranchDialog(snapshot);

  function renderTabRow(tab, options, state, extra = []) {
    const lookup = isBookmarked(tab);
    return reuseTabRow(state, tab, () => {
      const row = buildTabRow(tab, options);
      lookup.then(bookmarked => {
        if (bookmarked) row.appendChild(buildBookmarkRibbon());
      });
      return row;
    }, [lookup, ...extra]);
  }

  function refreshGroupBookmarks(state, header, tabs) {
    const lookups = tabs.map(isBookmarked);
    if (state.bookmarkHeader === header && lookups.length === state.lookups.length
        && lookups.every((lookup, i) => lookup === state.lookups[i])) return;
    state.bookmarkHeader = header;
    state.lookups = lookups;
    header.querySelector('.bookmark-ribbon')?.remove();
    Promise.all(lookups).then(matches => {
      if (state.lookups === lookups && matches.every(Boolean)) {
        header.appendChild(buildBookmarkRibbon('All tabs in this group are bookmarked'));
      }
    });
  }

  function renderWindowFilter(windowNames, windowTabCounts, showActions) {
    const row  = document.getElementById('closerWindowFilterRow');
    const list = document.getElementById('closerWindowTags');
    if (!row || !list) return;

    const hasDomainFilter = filterState.hasFilters();
    const showTags = !hasDomainFilter && windowNames.size >= 2;
    list.style.display = showTags ? '' : 'none';
    document.getElementById('windowFilterLabel').textContent = showTags ? 'Filter by window' : 'Windows';
    row.style.display = !hasDomainFilter && (showTags || showActions) ? '' : 'none';
    if (!showTags) {
      selectedWindows.clear();
      return;
    }

    for (const winId of selectedWindows) {
      if (!windowNames.has(winId)) selectedWindows.delete(winId);
    }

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
        title: `Move tabs from "${root}" to a new window`,
        onClick: () => requestMove(tabs, root),
      });
    }

    actions.push({
      label: '✕',
      className: 'tab-group-btn',
      title: `Close all tabs in "${root}"`,
      onClick: async () => {
        showActionResult(await closeManagerGroup(tabs, selectedWindows));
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

  function renderGrouped({ allTabs, tree, windowContext }, list) {
    const { windowNames } = windowContext;
    const onlyBlankTabs = blankToggle.checked && !hostToggle.checked;
    const allByWindow = groupTabsByWindow(allTabs);

    renderKeyedList(list, sortedRoots(tree), root => 'domain-' + root, (root, state) => {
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
              title: `Move unpinned tabs from "${root}" to the ${edge} edge of ${label}`,
              disabled: arrangingWindows.has(windowId) || !plan.ids.length,
              onClick: () => arrangeAtEdge(targets, windowId, edge),
            };
          });
        },
        rowActions: tab => [closeRowAction(tab)],
        renderTabRow,
        windowNames,
        onFocus: TabsService.focus,
        collapsible: !onlyBlankTabs,
        initiallyExpanded: expandedRoots.has(root),
        onExpandedChange: expanded => {
          if (expanded) expandedRoots.add(root);
          else expandedRoots.delete(root);
        },
      }, state);

      if (tabs.length > 1) {
        const countEl = group.querySelector('.manager-count');
        let winBadge = group.querySelector('.win-count-badge');
        if (!winBadge) {
          winBadge = document.createElement('span');
          winBadge.className = 'manager-count win-count-badge';
          countEl.after(winBadge);
        }
        if (winBadge.textContent !== `${winCount}w`) {
          winBadge.textContent = `${winCount}w`;
          winBadge.title = `${winCount} window${winCount > 1 ? 's' : ''}`;
        }
      }

      refreshGroupBookmarks(state, group.firstElementChild, tabs);
      return group;
    });
  }

  function renderRows(model, list, treeView, filtered) {
    const renderRow = (tab, state, extra) => renderTabRow(tab, {
      actions: [closeRowAction(tab)],
      onFocus: TabsService.focus,
      classPrefix: 'manager',
    }, state, extra);
    if (treeView) {
      renderTabTree(list, model, {
        filtered, collapsed: collapsedBranches, expandedWindows, treeWindowActions,
        renderRow, onBranch: openBranchDialog,
      });
    } else {
      renderKeyedList(list, model.visibleTabs, tab => tab.id, renderRow);
    }
  }

  function render() {
    const tabs = snapshot.current?.tabs;
    if (!tabs) return;
    const list = document.getElementById('closerList');
    const badge = document.getElementById('closerBadge');
    const btnAll = document.getElementById('btnCloserCloseAll');
    const btnNewWindow = document.getElementById('btnNewWindow');
    const treeView = getView() === 'tree';
    const model = buildManagerModel(tabs, {
      filterState,
      hostOnly: hostToggle.checked,
      blankOnly: blankToggle.checked,
      selectedWindowIds: selectedWindows,
      groupByDomain: !treeView,
    });
    visibleTabs = model.visibleTabs;
    if (!treeView || !visibleTabs.length) treeWindowActions.replaceChildren();
    const { windowNames, windowTabCounts } = model.windowContext;

    const canMerge = renderMerge(windowNames);
    const canSort = renderTabSort(windowNames);
    renderWindowFilter(windowNames, windowTabCounts, canMerge || canSort);

    const hasDomainFilter = filterState.hasFilters();
    const hasTypeFilter = hostToggle.checked || blankToggle.checked;
    const filtered = hasDomainFilter || hasTypeFilter;
    const allowBulk = hasDomainFilter && !hasTypeFilter && visibleTabs.length > 0;
    btnAll.disabled = btnNewWindow.disabled = !allowBulk;
    btnAll.style.display = btnNewWindow.style.display = allowBulk ? '' : 'none';
    label.textContent = filtered ? 'Matched tabs'
      : visibleTabs.length < model.totalTabs ? 'Visible tabs' : 'All tabs';
    badge.style.display = model.totalTabs ? '' : 'none';
    badge.textContent = formatTabCount(visibleTabs.length, model.totalTabs);

    if (!visibleTabs.length) {
      if (!model.totalTabs) {
        return renderEmptyState(list, { title: 'No open tabs', subtitle: 'No tabs are currently open' });
      }
      if (hasDomainFilter && blankToggle.checked && !hostToggle.checked) {
        return renderEmptyState(list, {
          title: 'Domain filters only match web tabs',
          subtitle: 'Remove the domain filter to see blank tabs and Chrome pages.',
        });
      }
      return renderEmptyState(list, {
        title: filtered ? 'No matching tabs' : 'No tabs to display',
        subtitle: filtered ? 'No open tabs match the current filter' : 'Window totals include tabs with unsupported URLs.',
      });
    }
    if (treeView || hasDomainFilter) renderRows(model, list, treeView, filtered);
    else renderGrouped(model, list);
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
    hint.textContent = getView() === 'tree'
      ? 'Actions apply only to matches. “Opened by” rows show parent tabs.'
      : 'Showing only tabs matching domain filter';
    hint.style.display = hasFilter ? '' : 'none';
    badge.style.display = hasFilter ? '' : 'none';
  }

  hostToggle.addEventListener('change', render);
  blankToggle.addEventListener('change', render);

  document.getElementById('btnCloserCloseAll').addEventListener('click', closeAll);
  document.getElementById('btnNewWindow').addEventListener('click', () => requestMove(visibleTabs));
  return () => {
    syncFilter();
    return render();
  };
}
