import { isHttpTab } from '../../core/urls.js';
import { BookmarkService } from '../../platform/chrome/bookmarks.js';

// One cache per open view. Never persist browsing history or look up private tabs.
export function createBookmarkCache() {
  const entries = new Map();
  const absent = Promise.resolve(false);

  function has(tab) {
    if (tab.incognito || !isHttpTab(tab)) return absent;
    const { url } = tab;
    if (!entries.has(url)) {
      const pending = BookmarkService.hasUrl(url).then(
        found => entries.get(url) === pending && found,
        () => {
          // A failed search can be retried without evicting a newer lookup.
          if (entries.get(url) === pending) entries.delete(url);
          return false;
        }
      );
      entries.set(url, pending);
    }
    return entries.get(url);
  }

  function invalidate(url) {
    if (url) return entries.delete(url);
    // URL edits omit the previous URL. Removed folders can contain whole subtrees.
    const changed = entries.size > 0;
    entries.clear();
    return changed;
  }

  function retain(tabs) {
    if (!entries.size) return;
    const live = new Set(tabs.filter(tab => !tab.incognito).map(tab => tab.url));
    for (const url of entries.keys()) {
      if (!live.has(url)) entries.delete(url);
    }
  }

  return { has, invalidate, retain };
}
