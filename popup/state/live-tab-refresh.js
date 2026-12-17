/** @import { Tab, WindowInfo } from '../../core/types.js' */
/** @typedef {{ tabs: Tab[], windows: WindowInfo[], windowCount: number }} SnapshotData */
/** @typedef {ReturnType<typeof createTabSnapshot>} TabSnapshot */
/**
 * @typedef {object} SnapshotOptions
 * @property {() => Promise<Tab[]>} [readTabs]
 * @property {() => Promise<WindowInfo[]>} [readWindows]
 * @property {(data: SnapshotData) => void} [onChange]
 * @property {() => void} [onBookmarksChanged]
 * @property {(error: unknown) => void} [onError]
 * @property {number} [debounceMs]
 */

import { TabsService } from '../../platform/chrome/tabs.js';
import { createBookmarkCache } from '../../application/bookmark-cache.js';

/** @param {chrome.tabs.OnUpdatedInfo} changes */
function relevantUpdate(changes) {
  return ['url', 'pendingUrl', 'title', 'favIconUrl', 'pinned', 'status', 'openerTabId', 'groupId']
    .some(key => key in changes);
}

/**
 * Coalesce live events and publish only the latest completed read.
 * @param {SnapshotOptions} [options]
 */
export function createTabSnapshot({
  readTabs = () => TabsService.all(),
  readWindows = () => /** @type {Promise<WindowInfo[]>} */ (chrome.windows.getAll()),
  onChange,
  onBookmarksChanged,
  onError = error => console.warn('Could not refresh tabs', error),
  debounceMs = 80,
} = {}) {
  /** @type {SnapshotData | undefined} */
  let current;
  /** @type {Promise<SnapshotData | undefined> | undefined} */
  let pending;
  /** @type {number | undefined} */
  let timer;
  /** @type {number | undefined} */
  let bookmarkTimer;
  const bookmarks = createBookmarkCache();
  let invalidated = false;
  let disposed = false;
  /** @type {Array<() => void>} */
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

  /** @param {string} [url] */
  function refreshBookmarks(url) {
    if (!bookmarks.invalidate(url) || document.hidden || disposed) return;
    clearTimeout(bookmarkTimer);
    bookmarkTimer = setTimeout(() => onBookmarksChanged?.(), debounceMs);
  }

  /**
   * @template T
   * @param {{ addListener(listener: T): void, removeListener(listener: T): void }} event
   * @param {T} listener
   */
  function watch(event, listener) {
    event.addListener(listener);
    cleanups.push(() => event.removeListener(listener));
  }

  /** @param {Array<{ addListener(listener: () => void): void, removeListener(listener: () => void): void }>} events */
  function watchChanges(events) {
    for (const event of events) watch(event, schedule);
  }

  /**
   * @param {EventTarget} element
   * @param {string} event
   * @param {EventListener} handler
   */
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
      watchChanges([tabs.onCreated, tabs.onRemoved, tabs.onReplaced, tabs.onMoved,
        tabs.onAttached, tabs.onDetached, tabs.onActivated]);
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
      watchChanges([chrome.windows.onCreated, chrome.windows.onRemoved, chrome.windows.onFocusChanged]);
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
