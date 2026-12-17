import { byId } from './elements.js';

/**
 * @param {string} title
 * @param {string} note
 * @param {string} action
 * @returns {Promise<boolean>}
 */
async function confirmClose(title, note, action) {
  const dialog = byId('closeTabsConfirm');
  if (dialog.open) return false;
  byId('closeTabsTitle').textContent = title;
  byId('closeTabsNote').textContent = note;
  byId('closeTabsAction').textContent = action;
  // Escape leaves returnValue unchanged, even after a previous confirmation.
  dialog.returnValue = 'cancel';
  dialog.showModal();
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
  });
}

/**
 * @param {number} count
 * @param {string} scope
 */
export function confirmCloseTabs(count, scope) {
  if (count === 1) {
    return confirmClose('Close this tab?', `This will close 1 tab ${scope}, even if it is active or pinned.`, 'Close tab');
  }
  return confirmClose(
    'Close all tabs?',
    `This will close ${count} tabs ${scope}, including any active or pinned tabs.`,
    'Close tabs'
  );
}

/**
 * @param {number} count
 * @param {boolean} keepNewest
 */
export function confirmCloseDuplicates(count, keepNewest) {
  const groups = count === 1 ? '1 group' : `${count} groups`;
  return confirmClose(
    `Close duplicates in ${groups}?`,
    'Active and pinned tabs stay open. Other groups keep the '
      + `${keepNewest ? 'newest' : 'oldest'} tab, or all tabs if the opening order is unknown.`,
    'Close duplicates'
  );
}
