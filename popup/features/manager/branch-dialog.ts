import { handleAsync } from '@popup/ui/async';
import type { TabSnapshot } from '@popup/state/live-tab-refresh';
import type { Tab } from '@core/types';
import { byId } from '@popup/ui/elements';
import { canCloseInBranch } from '@application/tab-branch';
import { closeTabBranch, saveTabBranch } from '@popup/commands';
import { showActionResult } from '@popup/ui/action-result';
import { errorMessage, showToast } from '@popup/ui/toast';

export function initBranchDialog(snapshot: TabSnapshot): (tabs: Tab[]) => void {
  const dialog = byId('branchDialog');
  const save = byId('branchSave');
  const close = byId('branchClose');
  const list = byId('branchTabs');
  let pending: Tab[] | null | undefined;

  dialog.addEventListener(
    'close',
    handleAsync(async () => {
      if (!pending) return;
      try {
        if (dialog.returnValue === 'close') {
          showActionResult(await closeTabBranch(pending));
        } else if (dialog.returnValue === 'save') {
          const outcomes = await saveTabBranch(pending);
          const saved = outcomes.filter((value) => value === 'saved').length;
          const failed = outcomes.filter((value) => value === 'failed').length;
          showToast(
            'Saved ' + saved + ' · Skipped ' + (outcomes.length - saved - failed) + ' · Failed ' + failed,
            failed ? 'error' : 'success',
          );
        } else return;
        await snapshot.refresh();
      } catch (error) {
        showToast(errorMessage(error), 'error');
        await snapshot.refresh();
      } finally {
        pending = null;
        list.replaceChildren();
      }
    }),
  );

  return (tabs) => {
    if (pending) return;
    pending = tabs;
    const closable = tabs.filter(canCloseInBranch).length;
    byId('branchTitle').textContent = 'Branch · ' + tabs.length + ' tabs';
    list.replaceChildren(
      ...tabs.map((tab) => {
        const item = document.createElement('li');
        item.title = tab.url ?? '';
        item.textContent =
          (tab.pinned ? 'Pinned · ' : tab.active ? 'Active · ' : '') + (tab.title || tab.url);
        return item;
      }),
    );
    close.textContent = 'Close ' + closable + (closable === 1 ? ' tab' : ' tabs');
    close.disabled = !closable;
    save.disabled = tabs.some((tab) => tab.incognito);
    byId('branchNote').textContent =
      'Active and pinned tabs stay open. ' +
      (save.disabled
        ? 'Private tabs cannot be saved.'
        : 'Saving skips duplicate URLs and leaves all tabs open.');
    dialog.returnValue = 'cancel';
    dialog.showModal();
  };
}
