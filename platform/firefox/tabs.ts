import type { Tab, WindowInfo } from '@core/types';
import type { Tabs, Unsubscribe, Windows } from '@platform/contracts';
import { listen } from './events.ts';

// splitViewId was added after the latest published WebExtension type definitions.
type NativeTab = browser.tabs.Tab & { splitViewId?: number };

function container(tab: NativeTab) {
  return tab.cookieStoreId?.trim() || null;
}

function live(tab: NativeTab): Tab {
  if (tab?.id === undefined || tab.windowId === undefined) throw new Error('The tab is no longer available.');
  return {
    id: tab.id,
    windowId: tab.windowId,
    index: tab.index,
    active: tab.active,
    pinned: tab.pinned,
    incognito: tab.incognito,
    cookieStoreId: container(tab),
    loading: tab.status === 'loading',
    canMoveIndividually: (tab.splitViewId ?? -1) < 0,
    groupId: tab.groupId ?? -1,
    splitViewId: tab.splitViewId,
    openerTabId: tab.openerTabId,
    url: tab.url,
    title: tab.title,
    favIconUrl: tab.favIconUrl,
    lastAccessed: tab.lastAccessed,
  };
}

async function get(id: number) {
  const tab = live(await browser.tabs.get(id));
  if (tab.id !== id) throw new Error('The tab is no longer available.');
  return tab;
}

async function movable(id: number) {
  const tab = await get(id);
  if (tab.canMoveIndividually === false) throw new Error('Separate the split view before moving this tab.');
  return tab;
}

async function move(ids: number | number[], index: number, sourceId: number, destinationId?: number) {
  const requested = new Set(Array.isArray(ids) ? ids : [ids]);
  // Local sorting must never pull a tab back from a window it has since moved to.
  const options = destinationId === undefined ? { index } : { index, windowId: destinationId };
  const result = await browser.tabs.move(ids, options);
  const windowId = destinationId ?? sourceId;
  return (Array.isArray(result) ? result : [result])
    .filter((tab) => tab?.id !== undefined && tab.windowId === windowId && requested.delete(tab.id))
    .map(live);
}

async function moveOne(tab: Tab, index: number, destinationId?: number) {
  const [moved] = await move(tab.id, index, tab.windowId, destinationId);
  if (!moved || (index >= 0 && moved.index !== index)) {
    throw new Error('Firefox did not move the tab to the expected position.');
  }
  return moved;
}

export const TabsService: Tabs = {
  all: async () => (await browser.tabs.query({})).map(live),
  inWindow: async (windowId) => (await browser.tabs.query({ windowId })).map(live),
  get,
  async pin(id) {
    if (!(await browser.tabs.update(id, { pinned: true }))?.pinned) throw new Error('Could not pin the tab.');
  },
  async moveOneWithinWindow(id, index) {
    return moveOne(await movable(id), index);
  },
  async moveWithinWindow(ids, index) {
    if (!ids.length) return [];
    const tabs = await Promise.all(ids.map(get));
    const windowId = tabs[0]?.windowId;
    if (
      windowId === undefined ||
      tabs.some((tab) => tab.canMoveIndividually === false || tab.windowId !== windowId)
    )
      return [];
    return move(ids, index, windowId);
  },
  async appendToWindow(id, windowId) {
    const tab = await movable(id);
    const destination = await browser.windows.get(windowId);
    if (tab.incognito !== destination.incognito) throw new Error('Incompatible private browsing modes.');
    const index = tab.pinned ? (await browser.tabs.query({ windowId, pinned: true })).length : -1;
    return moveOne(tab, index, windowId);
  },
  async focus(target) {
    const tab = typeof target === 'number' ? await get(target) : target;
    await browser.tabs.update(tab.id, { active: true });
    await browser.windows.update(tab.windowId, { focused: true });
  },
  async close(ids) {
    const list = Array.isArray(ids) ? ids : [ids];
    if (list.length) await browser.tabs.remove(list);
  },
  watch({ created, removed, updated, moved, attached, detached, activated }) {
    const tabs = browser.tabs;
    const off: Unsubscribe[] = [];
    if (created)
      off.push(
        listen(tabs.onCreated, (tab) =>
          created({
            id: tab.id,
            url: tab.url,
            incognito: tab.incognito,
            cookieStoreId: container(tab),
          }),
        ),
      );
    if (updated) off.push(listen(tabs.onUpdated, (id, changes, tab) => updated(id, changes, live(tab))));
    if (removed) off.push(listen(tabs.onRemoved, removed));
    if (moved) off.push(listen(tabs.onMoved, moved));
    if (attached) off.push(listen(tabs.onAttached, attached));
    if (detached) off.push(listen(tabs.onDetached, detached));
    if (activated) off.push(listen(tabs.onActivated, activated));
    return () => off.forEach((remove) => remove());
  },
};

function liveWindow(win: browser.windows.Window): WindowInfo & { focused: boolean } {
  if (win.id === undefined) throw new Error('Firefox did not return a window ID.');
  return { id: win.id, type: win.type, incognito: win.incognito, focused: win.focused };
}

export const WindowsService: Windows = {
  all: async () => (await browser.windows.getAll()).map(liveWindow),
  get: async (id) => liveWindow(await browser.windows.get(id)),
  current: async () => liveWindow(await browser.windows.getCurrent()),
  async createWithTab(target) {
    const tab = await movable(target.id);
    if (
      tab.windowId !== target.windowId ||
      tab.url !== target.url ||
      tab.loading ||
      tab.incognito !== target.incognito ||
      tab.cookieStoreId !== target.cookieStoreId
    ) {
      throw new Error('The selected tab changed.');
    }
    const win = liveWindow(
      await browser.windows.create({ tabId: tab.id, incognito: tab.incognito, focused: false }),
    );
    const moved = await get(tab.id);
    if (moved.windowId !== win.id || moved.incognito !== tab.incognito || win.incognito !== tab.incognito) {
      throw new Error('Firefox did not move the tab into the new window.');
    }
    if (tab.pinned && !moved.pinned) await TabsService.pin(tab.id);
    return win.id;
  },
  onChanged(listener) {
    const { onCreated, onRemoved, onFocusChanged } = browser.windows;
    const off = [listen(onCreated, listener), listen(onRemoved, listener), listen(onFocusChanged, listener)];
    return () => off.forEach((remove) => remove());
  },
  onFocusChanged(listener) {
    return listen(browser.windows.onFocusChanged, (id) =>
      listener(id === browser.windows.WINDOW_ID_NONE ? null : id),
    );
  },
};
