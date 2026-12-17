import { isHttpTab } from '../core/urls.js';
import { BookmarkService } from '../platform/chrome/bookmarks.js';

const MAX_LOOKUPS = 64;

// One cache per open view. Never persist browsing history or look up private tabs.
export function createBookmarkCache() {
  const entries = new Map();
  const queued = new Map();
  const absent = Promise.resolve(false);
  let active = 0;

  async function runNext() {
    const [url, resolve] = queued.entries().next().value;
    queued.delete(url);
    const pending = entries.get(url);
    active++;
    try {
      const found = await BookmarkService.hasUrl(url);
      resolve(entries.get(url) === pending && found);
    } catch {
      // A failed search can be retried without evicting a newer lookup.
      if (entries.get(url) === pending) entries.delete(url);
      resolve(false);
    } finally {
      active--;
      if (queued.size) runNext();
    }
  }

  function has(tab) {
    if (tab.incognito || !isHttpTab(tab)) return absent;
    const { url } = tab;
    if (!entries.has(url)) {
      entries.set(url, new Promise(resolve => queued.set(url, resolve)));
      if (active < MAX_LOOKUPS) runNext();
    }
    return entries.get(url);
  }

  function invalidate(url) {
    if (url) {
      queued.get(url)?.(false);
      queued.delete(url);
      return entries.delete(url);
    }
    // URL edits omit the previous URL. Removed folders can contain whole subtrees.
    const changed = entries.size > 0;
    for (const resolve of queued.values()) resolve(false);
    queued.clear();
    entries.clear();
    return changed;
  }

  function retain(tabs) {
    if (!entries.size) return;
    const live = new Set(tabs.filter(tab => !tab.incognito).map(tab => tab.url));
    for (const url of entries.keys()) {
      if (!live.has(url)) invalidate(url);
    }
  }

  return { has, invalidate, retain };
}
