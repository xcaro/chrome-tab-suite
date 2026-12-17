import { TabsService } from '../../platform/chrome/tabs.js';
import { createBookmarkCache } from '../../application/bookmark-cache.js';

function relevantUpdate(changes) {
  return ['url', 'pendingUrl', 'title', 'favIconUrl', 'pinned', 'status', 'openerTabId', 'groupId']
    .some(key => key in changes);
}

export function createTabSnapshot({
  readTabs = () => TabsService.all(),
  readWindows = () => chrome.windows.getAll(),
  onChange,
  onBookmarksChanged,
  onError = error => console.warn('Could not refresh tabs', error),
  debounceMs = 80,
} = {}) {
  let current;
  let pending;
  let timer;
  let bookmarkTimer;
  const bookmarks = createBookmarkCache();
  let invalidated = false;
  let disposed = false;
  const cleanups = [];

  function refresh() {
    if (disposed) return Promise.resolve(current);
    clearTimeout(timer);
    invalidated = true;
    if (pending) return pending;
    pending = refreshLoop().finally(() => {
      pending = undefined;
      if (invalidated && !disposed) schedule();
    });
    return pending;
  }

  async function refreshLoop() {
    while (invalidated && !disposed) {
      invalidated = false;
      try {
        const [tabs, windows] = await Promise.all([readTabs(), readWindows()]);
        if (!invalidated && !disposed) {
          current = { tabs, windows, windowCount: windows.length };
          bookmarks.retain(tabs);
          clearTimeout(bookmarkTimer);
          onChange?.(current);
        }
      } catch (error) {
        onError(error);
      }
    }
    return current;
  }

  function schedule() {
    invalidated = true;
    if (pending || disposed || document.hidden) return;
    clearTimeout(timer);
    timer = setTimeout(refresh, debounceMs);
  }

  function refreshBookmarks(url) {
    if (!bookmarks.invalidate(url) || document.hidden || disposed) return;
    clearTimeout(bookmarkTimer);
    bookmarkTimer = setTimeout(() => onBookmarksChanged?.(), debounceMs);
  }

  function watch(event, listener = schedule) {
    event.addListener(listener);
    cleanups.push(() => event.removeListener(listener));
  }

  function watchElement(element, event, handler) {
    element.addEventListener(event, handler);
    cleanups.push(() => element.removeEventListener(event, handler));
  }

  return {
    bookmarks,
    get current() { return current; },
    refresh,
    start() {
      const tabs = chrome.tabs;
      for (const event of [tabs.onCreated, tabs.onRemoved, tabs.onReplaced, tabs.onMoved,
        tabs.onAttached, tabs.onDetached, tabs.onActivated]) {
        watch(event);
      }
      watch(tabs.onUpdated, (_id, changes) => {
        if (relevantUpdate(changes)) schedule();
      });
      watch(chrome.bookmarks.onCreated, (_id, node) => {
        if (node.url) refreshBookmarks(node.url);
      });
      watch(chrome.bookmarks.onChanged, (_id, changes) => {
        if ('url' in changes) refreshBookmarks();
      });
      watch(chrome.bookmarks.onRemoved, (_id, info) => refreshBookmarks(info.node?.url));
      for (const event of [chrome.windows.onCreated, chrome.windows.onRemoved, chrome.windows.onFocusChanged]) {
        watch(event);
      }
      watchElement(document, 'visibilitychange', () => {
        if (!document.hidden) schedule();
      });
      watchElement(window, 'focus', schedule);
      return refresh();
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(bookmarkTimer);
      bookmarks.invalidate();
      cleanups.forEach(cleanup => cleanup());
    },
  };
}
