/** @import { TabSnapshot } from '../state/live-tab-refresh.js' */
/** @import { ManagerView } from '../../platform/chrome/storage.js' */
/** @import { FilterState, Tab, Edge } from '../../core/types.js' */

import { byId } from '../ui/elements.js';
import { TabsService } from '../../platform/chrome/tabs.js';
import { closeManagerTabs, moveTabsToNewWindow, moveTabsToWindowEdge } from '../commands.js';
import { createManagerState } from '../state/manager.js';
import { createDomainFilter } from '../ui/domain-filter.js';
import { showActionResult } from '../ui/action-result.js';
import { errorMessage, showToast } from '../ui/toast.js';
import { bindBulkAction } from '../ui/buttons.js';
import { confirmCloseTabs } from '../ui/close-tabs-dialog.js';
import { initMergeDialog } from '../ui/merge-dialog.js';
import { initTabSort } from '../ui/tab-sort.js';
import { initBranchDialog } from '../ui/branch-dialog.js';
import { initWindowFilter } from '../ui/window-filter.js';
import { initManagerList } from '../ui/manager-list.js';

/**
 * @param {FilterState} filterState
 * @param {TabSnapshot} snapshot
 * @param {() => ManagerView} [getView]
 */
export function init(filterState, snapshot, getView = () => 'list') {
  const hostToggle = byId('closerHostOnlyToggle');
  const blankToggle = byId('closerBlankOnlyToggle');
  const manager = createManagerState(filterState);
  /** @type {Tab[] | null} */
  let pendingMove = null;
  const moveDialog = byId('moveWindowConfirm');
  const btnAll = byId('btnCloserCloseAll');
  const btnNewWindow = byId('btnNewWindow');
  const renderMerge = initMergeDialog(snapshot);
  const renderTabSort = initTabSort(snapshot);
  const renderWindowFilter = initWindowFilter(manager, render);
  const renderList = initManagerList(manager, {
    isBookmarked: snapshot.bookmarks.has,
    onFocus: TabsService.focus,
    onCloseTab: (tab, removeRow) => closeTabs([tab], { removeRow }),
    onCloseGroup: requestClose,
    openBranchDialog: initBranchDialog(snapshot),
    requestMove, arrangeAtEdge,
  });

  /**
   * @param {Tab[]} tabs
   * @param {{ windows?: Set<number>, removeRow?: () => void }} [options]
   */
  async function closeTabs(tabs, { windows, removeRow } = {}) {
    try {
      const result = await closeManagerTabs(tabs, windows);
      if (result.closed) removeRow?.();
      showActionResult(result);
      await snapshot.refresh();
    } catch (err) {
      showToast('Could not close tabs: ' + errorMessage(err), 'error');
    }
  }

  /**
   * @param {Tab[]} tabs
   * @param {string} [root]
   */
  async function requestClose(tabs, root) {
    const windows = new Set(manager.selectedWindows);
    const scope = root ? `in “${root}”` : 'matching your filter';
    if (await confirmCloseTabs(tabs.length, scope)) await closeTabs(tabs, { windows });
  }

  /**
   * @param {Tab[]} targets
   * @param {number} windowId
   * @param {Edge} edge
   */
  async function arrangeAtEdge(targets, windowId, edge) {
    if (manager.arrangingWindows.has(windowId)) return;
    manager.arrangingWindows.add(windowId);
    try {
      render();
      showActionResult(await moveTabsToWindowEdge(targets, windowId, edge));
    } catch (err) {
      showToast('Could not arrange tabs: ' + errorMessage(err), 'error');
    } finally {
      manager.arrangingWindows.delete(windowId);
      await snapshot.refresh();
    }
  }

  function render() {
    const tabs = snapshot.current?.tabs;
    if (!tabs) return;
    const model = manager.update(tabs, {
      treeView: getView() === 'tree', hostOnly: hostToggle.checked, blankOnly: blankToggle.checked,
    });
    const { allowBulk } = model;
    const { windowNames } = model.windowContext;
    const canMerge = renderMerge(windowNames);
    const canSort = renderTabSort(windowNames);
    renderWindowFilter(model, canMerge || canSort);

    enableClose(allowBulk);
    btnNewWindow.disabled = !allowBulk;
    btnAll.style.display = btnNewWindow.style.display = allowBulk ? '' : 'none';
    renderList(model);
  }

  /**
   * @param {Tab[]} tabs
   * @param {string} [root]
   */
  function requestMove(tabs, root) {
    if (pendingMove || !tabs.length) return;
    pendingMove = tabs;
    const count = `${tabs.length} ${tabs.length === 1 ? 'tab' : 'tabs'}`;
    const selection = root ? `${count} from ${root}` : `${count} matching your filter`;
    byId('moveWindowNote').textContent = `${selection} will move. This cannot be undone.`;
    moveDialog.returnValue = 'cancel';
    moveDialog.showModal();
  }

  moveDialog.addEventListener('close', async () => {
    try {
      if (!pendingMove || moveDialog.returnValue !== 'move') return;
      showActionResult(await moveTabsToNewWindow(pendingMove));
      await snapshot.refresh();
    } catch (err) {
      showToast('Could not move tabs: ' + errorMessage(err), 'error');
    } finally {
      pendingMove = null;
    }
  });

  const hint  = byId('closerFilterHint');
  const badge = byId('closerFilterBadge');

  const domainFilter = createDomainFilter({
    tagsEl: byId('closerDomainTags'),
    inputEl: byId('closerDomainInput'),
    addBtn: byId('closerAddDomainBtn'),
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

  const enableClose = bindBulkAction(btnAll, () => requestClose(manager.visibleTabs));
  btnNewWindow.addEventListener('click', () => requestMove(manager.visibleTabs));
  return () => {
    syncFilter();
    return render();
  };
}
