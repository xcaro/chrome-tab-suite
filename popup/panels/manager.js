/** @import { TabSnapshot } from '@popup/state/live-tab-refresh' */
/** @import { ManagerView } from '@platform/chrome/storage' */
/** @import { FilterState, Tab, Edge } from '@core/types' */

import { byId } from '@popup/ui/elements';
import { TabsService } from '@platform/chrome/tabs';
import { closeManagerTabs, moveTabsToNewWindow, moveTabsToWindowEdge } from '@popup/commands';
import { createManagerState } from '@popup/state/manager';
import { createDomainFilter } from '@popup/ui/domain-filter';
import { showActionResult } from '@popup/ui/action-result';
import { errorMessage, showToast } from '@popup/ui/toast';
import { bindBulkAction } from '@popup/ui/buttons';
import { confirmCloseTabs } from '@popup/ui/close-tabs-dialog';
import { initMergeDialog } from '@popup/ui/merge-dialog';
import { initTabSort } from '@popup/ui/tab-sort';
import { initBranchDialog } from '@popup/ui/branch-dialog';
import { initWindowFilter } from '@popup/ui/window-filter';
import { initManagerList } from '@popup/ui/manager-list';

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
