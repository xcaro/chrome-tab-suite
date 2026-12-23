/** @import { Windows } from '@platform/contracts' */

import { listen } from './events.js';

/** @type {Windows} */
export const WindowsService = {
  // Only live windows are queried, never session restore entries.
  all: () => /** @type {ReturnType<Windows['all']>} */ (chrome.windows.getAll()),
  get: id => /** @type {ReturnType<Windows['get']>} */ (chrome.windows.get(id)),
  current: () => /** @type {ReturnType<Windows['current']>} */ (chrome.windows.getCurrent()),

  async createWithTab(tab) {
    const win = await chrome.windows.create({
      tabId: tab.id, focused: false, incognito: Boolean(tab.incognito),
    });
    if (win?.id === undefined) throw new Error('Chrome did not return a window ID.');
    return win.id;
  },

  onChanged(listener) {
    const { onCreated, onRemoved, onFocusChanged } = chrome.windows;
    const off = [listen(onCreated, listener), listen(onRemoved, listener), listen(onFocusChanged, listener)];
    return () => off.forEach(remove => remove());
  },

  onFocusChanged(listener) {
    return listen(chrome.windows.onFocusChanged, id =>
      listener(id === chrome.windows.WINDOW_ID_NONE ? null : id));
  },
};
