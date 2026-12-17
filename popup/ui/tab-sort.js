/** @import { TabSnapshot } from '../state/live-tab-refresh.js' */
/** @import { WindowChoice, WindowNames } from '../../core/types.js' */
/** @import { SortUndo } from '../../platform/chrome/command-types.js' */

import { byId } from './elements.js';
import { errorMessage } from './toast.js';
import { buildWindowChoices } from '../../core/windows.js';
import { runCommand } from '../../platform/chrome/commands.js';

/**
 * @param {TabSnapshot} snapshot
 * @returns {(windowNames: WindowNames) => boolean}
 */
export function initTabSort(snapshot) {
  const sort = byId('sortTabs');
  const dialog = byId('tabSortDialog');
  const target = byId('tabSortWindow');
  const undoButton = byId('undoTabSort');
  const status = byId('tabSortStatus');
  /** @type {WindowChoice[]} */
  let available = [];
  /** @type {{ windowId: number, order: SortUndo } | null | undefined} */
  let undo;
  let busy = false;

  /**
   * @param {number} windowId
   * @param {SortUndo} [previousOrder]
   */
  async function arrange(windowId, previousOrder) {
    if (busy) return;
    const revert = Boolean(previousOrder);
    busy = sort.disabled = undoButton.disabled = true;
    status.textContent = revert ? 'Restoring tab order…' : 'Sorting tabs…';
    try {
      const result = await runCommand('sort-tabs', { windowId, undo: previousOrder });
      if (result.undo) undo = { windowId, order: result.undo };
      else if (revert || result.moved) undo = null;
      undoButton.hidden = !undo;
      status.textContent = result.error || (revert ? 'Tab order restored.'
        : result.moved ? 'Tabs arranged by domain.' : 'Tabs are already arranged by domain.');
      await snapshot.refresh();
    } catch (error) {
      status.textContent = errorMessage(error);
    } finally {
      busy = sort.disabled = undoButton.disabled = false;
      if (revert && !undo) sort.focus();
    }
  }

  sort.addEventListener('click', async () => {
    if (sort.disabled || dialog.open || !available.length) return;
    if (available.length === 1) {
      await arrange(available[0].id);
      return;
    }

    sort.disabled = undoButton.disabled = true;
    try {
      const { id: currentId } = await chrome.windows.getCurrent();
      if (!available.length) return;
      target.replaceChildren(...available.map(win => new Option([
        win.label, win.id === currentId ? 'Current' : '', win.incognito ? 'Incognito' : '', win.title,
      ].filter(Boolean).join(' · '), String(win.id))));
      if (available.some(win => win.id === currentId)) target.value = String(currentId);
      dialog.returnValue = '';
      // Keep Sort focusable so the dialog can restore focus to it on close.
      sort.disabled = false;
      dialog.showModal();
    } catch (error) {
      status.textContent = errorMessage(error);
    } finally {
      sort.disabled = undoButton.disabled = false;
    }
  });

  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'sort') arrange(Number(target.value));
  });
  undoButton.addEventListener('click', () => {
    if (undo) arrange(undo.windowId, undo.order);
  });

  return windowNames => {
    if (!snapshot.current) return false;
    available = buildWindowChoices(snapshot.current.tabs, snapshot.current.windows, windowNames);
    sort.hidden = available.length === 0;
    if (available.length > 1) sort.setAttribute('aria-haspopup', 'dialog');
    else sort.removeAttribute('aria-haspopup');
    return !sort.hidden;
  };
}
