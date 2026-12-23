import type { Windows } from '@platform/contracts';
import { listen } from './events.ts';

function liveWindow(win: chrome.windows.Window) {
  if (win?.id === undefined) throw new Error('Chrome did not return a window ID.');
  return { ...win, id: win.id };
}

export const WindowsService: Windows = {
  // Only live windows are queried, never session restore entries.
  all: async () => (await chrome.windows.getAll()).map(liveWindow),
  get: async (id) => liveWindow(await chrome.windows.get(id)),
  current: async () => liveWindow(await chrome.windows.getCurrent()),

  async createWithTab(tab) {
    const win = await chrome.windows.create({
      tabId: tab.id,
      focused: false,
      incognito: Boolean(tab.incognito),
    });
    if (win?.id === undefined) throw new Error('Chrome did not return a window ID.');
    return win.id;
  },

  onChanged(listener) {
    const { onCreated, onRemoved, onFocusChanged } = chrome.windows;
    const off = [listen(onCreated, listener), listen(onRemoved, listener), listen(onFocusChanged, listener)];
    return () => off.forEach((remove) => remove());
  },

  onFocusChanged(listener) {
    return listen(chrome.windows.onFocusChanged, (id) =>
      listener(id === chrome.windows.WINDOW_ID_NONE ? null : id),
    );
  },
};
