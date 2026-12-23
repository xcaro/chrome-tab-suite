/** @import { Tab, WindowInfo } from '@core/types' */
/** @import { TabChanges } from '@platform/contracts' */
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

import { BookmarkService, TabsService, WindowsService } from '@platform';
import { createBookmarkCache } from '@application/bookmark-cache';

/** @param {TabChanges} changes */
function relevantUpdate(changes) {
  return ['url', 'pendingUrl', 'title', 'favIconUrl', 'pinned', 'status', 'openerTabId', 'groupId', 'splitViewId']
    .some(key => key in changes);
}

/**
 * Coalesce live events and publish only the latest completed read.
 * @param {SnapshotOptions} [options]
 */
export function createTabSnapshot({
  readTabs = () => TabsService.all(),
  readWindows = () => WindowsService.all(),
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
      cleanups.push(TabsService.watch({
        created: schedule, removed: schedule, replaced: schedule, moved: schedule,
        attached: schedule, detached: schedule, activated: schedule,
        updated(_id, changes) {
          if (relevantUpdate(changes)) schedule();
        },
      }));
      cleanups.push(BookmarkService.onUrlsChanged(refreshBookmarks));
      cleanups.push(WindowsService.onChanged(schedule));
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
