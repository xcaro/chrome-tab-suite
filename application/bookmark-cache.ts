import type { Tab } from '@core/types';
import { isHttpTab } from '@core/urls';
import { BookmarkService } from '@platform';

const MAX_LOOKUPS = 64;

// One cache per open view. Never persist browsing history or look up private tabs.
export function createBookmarkCache() {
  const entries = new Map<string, Promise<boolean>>();
  const queued = new Map<string, (found: boolean) => void>();
  const absent = Promise.resolve(false);
  let active = 0;

  async function runNext() {
    const next = queued.entries().next();
    if (next.done) return;
    const [url, resolve] = next.value;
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
      if (queued.size) void runNext();
    }
  }

  function has(tab: Pick<Tab, 'url' | 'incognito'>): Promise<boolean> {
    if (tab.incognito || !isHttpTab(tab)) return absent;
    const { url } = tab;
    const cached = entries.get(url);
    if (cached) return cached;
    const pending: Promise<boolean> = new Promise((resolve) => queued.set(url, resolve));
    entries.set(url, pending);
    if (active < MAX_LOOKUPS) void runNext();
    return pending;
  }

  function invalidate(url?: string) {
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

  function retain(tabs: Tab[]) {
    if (!entries.size) return;
    const live = new Set(tabs.filter((tab) => !tab.incognito).map((tab) => tab.url));
    for (const url of entries.keys()) {
      if (!live.has(url)) invalidate(url);
    }
  }

  return { has, invalidate, retain };
}
