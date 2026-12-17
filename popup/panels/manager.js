import { TabsService } from '../../platform/chrome/tabs.js';
import { closeMatchingTabs } from '../../application/tab-actions.js';
import { closeManagerGroup } from '../../application/manage-tabs.js';
import { moveTabsToNewWindow, moveTabsToWindowEdge } from '../commands.js';
import { createManagerState } from '../state/manager.js';
import { createDomainFilter } from '../ui/domain-filter.js';
import { showActionResult } from '../ui/action-result.js';
import { showToast } from '../ui/toast.js';
import { bindBulkAction } from '../ui/buttons.js';
import { initMergeDialog } from '../ui/merge-dialog.js';
import { initTabSort } from '../ui/tab-sort.js';
import { initBranchDialog } from '../ui/branch-dialog.js';
import { initWindowFilter } from '../ui/window-filter.js';
import { initManagerList } from '../ui/manager-list.js';

export function init(filterState, snapshot, getView = () => 'list') {
  const hostToggle = document.getElementById('closerHostOnlyToggle');
  const blankToggle = document.getElementById('closerBlankOnlyToggle');
  const manager = createManagerState(filterState);
  let pendingMove = null;
  const moveDialog = document.getElementById('moveWindowConfirm');
  const btnAll = document.getElementById('btnCloserCloseAll');
  const btnNewWindow = document.getElementById('btnNewWindow');
  const renderMerge = initMergeDialog(snapshot);
  const renderTabSort = initTabSort(snapshot);
  const renderWindowFilter = initWindowFilter(manager, render);
  const renderList = initManagerList(manager, {
    isBookmarked: snapshot.bookmarks.has,
    onFocus: TabsService.focus,
    onCloseTab: (tab, removeRow) => closeTabs([tab], { removeRow }),
    onCloseGroup: tabs => closeTabs(tabs, { group: true }),
    openBranchDialog: initBranchDialog(snapshot),
    requestMove, arrangeAtEdge,
  });

  async function closeTabs(tabs, { group = false, removeRow } = {}) {
    try {
      const result = group
        ? await closeManagerGroup(tabs, manager.selectedWindows)
        : await closeMatchingTabs(tabs);
      if (result.closed) removeRow?.();
      showActionResult(result);
      await snapshot.refresh();
    } catch (err) {
      showToast('Could not close tabs: ' + err.message, 'error');
    }
  }

  async function arrangeAtEdge(targets, windowId, edge) {
    if (manager.arrangingWindows.has(windowId)) return;
    manager.arrangingWindows.add(windowId);
    try {
      render();
      showActionResult(await moveTabsToWindowEdge(targets, windowId, edge));
    } catch (err) {
      showToast('Could not arrange tabs: ' + err.message, 'error');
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

  const enableClose = bindBulkAction(btnAll, () => closeTabs(manager.visibleTabs));
  btnNewWindow.addEventListener('click', () => requestMove(manager.visibleTabs));
  return () => {
    syncFilter();
    return render();
  };
}
