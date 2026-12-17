import { canCloseInBranch } from '../../application/tab-branch.js';
import { closeTabBranch, saveTabBranch } from '../commands.js';
import { showActionResult } from './action-result.js';
import { showToast } from './toast.js';

export function initBranchDialog(snapshot) {
  const dialog = document.getElementById('branchDialog');
  const save = document.getElementById('branchSave');
  const close = document.getElementById('branchClose');
  const list = document.getElementById('branchTabs');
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
      showToast(error.message, 'error');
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
    document.getElementById('branchTitle').textContent = 'Branch · ' + tabs.length + ' tabs';
    list.replaceChildren(...tabs.map(tab => {
      const item = document.createElement('li');
      item.title = tab.url;
      item.textContent = (tab.pinned ? 'Pinned · ' : tab.active ? 'Active · ' : '') + (tab.title || tab.url);
      return item;
    }));
    close.textContent = 'Close ' + closable + (closable === 1 ? ' tab' : ' tabs');
    close.disabled = !closable;
    save.disabled = tabs.some(tab => tab.incognito);
    document.getElementById('branchNote').textContent = 'Active and pinned tabs stay open. '
      + (save.disabled ? 'Private tabs cannot be saved.' : 'Saving skips duplicate URLs and leaves all tabs open.');
    dialog.returnValue = 'cancel';
    dialog.showModal();
  };
}
