/** @import { TabSnapshot } from '../state/live-tab-refresh.js' */
/** @import { Tab } from '../../core/types.js' */

import { byId } from './elements.js';
import { canCloseInBranch } from '../../application/tab-branch.js';
import { closeTabBranch, saveTabBranch } from '../commands.js';
import { showActionResult } from './action-result.js';
import { errorMessage, showToast } from './toast.js';

/**
 * @param {TabSnapshot} snapshot
 * @returns {(tabs: Tab[]) => void}
 */
export function initBranchDialog(snapshot) {
  const dialog = byId('branchDialog');
  const save = byId('branchSave');
  const close = byId('branchClose');
  const list = byId('branchTabs');
  /** @type {Tab[] | null | undefined} */
  let pending;

  dialog.addEventListener('close', async () => {
    if (!pending) return;
    try {
      if (dialog.returnValue === 'close') {
        showActionResult(await closeTabBranch(pending));
      } else if (dialog.returnValue === 'save') {
        const outcomes = await saveTabBranch(pending);
        const saved = outcomes.filter(value => value === 'saved').length;
        const failed = outcomes.filter(value => value === 'failed').length;
        showToast('Saved ' + saved + ' · Skipped ' + (outcomes.length - saved - failed)
          + ' · Failed ' + failed, failed ? 'error' : 'success');
      } else return;
      await snapshot.refresh();
    } catch (error) {
      showToast(errorMessage(error), 'error');
      await snapshot.refresh();
    } finally {
      pending = null;
      list.replaceChildren();
    }
  });

  return tabs => {
    if (pending) return;
    pending = tabs;
    const closable = tabs.filter(canCloseInBranch).length;
    byId('branchTitle').textContent = 'Branch · ' + tabs.length + ' tabs';
    list.replaceChildren(...tabs.map(tab => {
      const item = document.createElement('li');
      item.title = tab.url ?? '';
      item.textContent = (tab.pinned ? 'Pinned · ' : tab.active ? 'Active · ' : '') + (tab.title || tab.url);
      return item;
    }));
    close.textContent = 'Close ' + closable + (closable === 1 ? ' tab' : ' tabs');
    close.disabled = !closable;
    save.disabled = tabs.some(tab => tab.incognito);
    byId('branchNote').textContent = 'Active and pinned tabs stay open. '
      + (save.disabled ? 'Private tabs cannot be saved.' : 'Saving skips duplicate URLs and leaves all tabs open.');
    dialog.returnValue = 'cancel';
    dialog.showModal();
  };
}
