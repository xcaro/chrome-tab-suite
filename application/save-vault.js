/** @import { Tab, WebTab, FilterState, Progress, BookmarkOutcome } from '../core/types.js' */
/** @typedef {{ skipPinned?: boolean, skipDupes?: boolean }} VaultFilters */
/** @typedef {{ folderName: string, grouped?: boolean, skipDupes?: boolean, onProgress?: Progress }} BookmarkOptions */

import { BookmarkService } from '../platform/chrome/bookmarks.js';
import { TabsService } from '../platform/chrome/tabs.js';
import { closeMatchingTabs } from './tab-actions.js';
import { smartTitle } from '../core/titles.js';
import { createFilterState } from '../core/filters.js';
import { normalizeUrl, parseDomainLevels } from '../core/urls.js';

const MAX_BOOKMARK_WRITES = 8;

export function formatVaultDate(d = new Date()) {
  return `Tabs - ${d.getFullYear()}/${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getDate()).padStart(2,'0')}`;
}

/**
 * @param {FilterState} filterState
 * @param {VaultFilters} [options]
 */
export async function previewVaultTabs(filterState, { skipPinned = false, skipDupes = false } = {}) {
  return collectVaultTabs(await TabsService.all(), { filterState, skipPinned, skipDupes });
}

/** @param {WebTab[]} tabs */
function uniqueVaultTabs(tabs) {
  /** @type {Set<string>} */
  const seen = new Set();
  return tabs.filter(tab => {
    const key = normalizeUrl(tab.url) ?? tab.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Apply the same privacy, pin, filter and duplicate rules for preview and save.
 * @param {Tab[]} allTabs
 * @param {VaultFilters & { filterState: FilterState }} options
 */
export function collectVaultTabs(allTabs, { filterState, skipPinned, skipDupes }) {
  const eligible = allTabs.filter(tab => !tab.incognito && (!skipPinned || !tab.pinned));
  const matching = filterState.filterTabs(eligible);
  return skipDupes ? uniqueVaultTabs(matching) : matching;
}

/**
 * Record an outcome per tab ID so failed or skipped bookmarks stay out of the close set.
 * @param {WebTab[]} tabs
 * @param {BookmarkOptions} options
 */
async function saveBookmarks(tabs, { folderName, grouped = false, skipDupes = false, onProgress }) {
  /** @type {Map<number, BookmarkOutcome>} */
  const outcomes = new Map(tabs.map(tab => [tab.id, tab.incognito ? 'private' : 'duplicate']));
  const eligible = tabs.filter(tab => !tab.incognito);
  const candidates = skipDupes ? uniqueVaultTabs(eligible) : eligible;
  for (const tab of candidates) outcomes.set(tab.id, 'failed');
  if (!candidates.length) return outcomes;

  let finished = 0;
  /**
   * @param {WebTab[]} items
   * @param {string} parentId
   */
  async function writeTabs(items, parentId) {
    // Workers claim the next item synchronously. A slow bookmark only occupies
    // its own slot, and the folder finishes before any tabs can be closed.
    let next = 0;
    async function worker() {
      while (next < items.length) {
        const tab = items[next++];
        try {
          await BookmarkService.createBookmark(parentId, await smartTitle(tab), tab.url);
          outcomes.set(tab.id, 'saved');
        } catch {
          // Leave the failed result in place and continue with the next tab.
        } finally {
          onProgress?.(50 + Math.round((++finished / candidates.length) * 45));
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(MAX_BOOKMARK_WRITES, items.length) }, worker));
  }

  let folder;
  try {
    folder = await BookmarkService.createFolder('1', folderName);
  } catch {
    return outcomes;
  }

  if (!grouped) {
    await writeTabs(candidates, folder.id);
    return outcomes;
  }

  /** @type {Map<string, Map<string | null, WebTab[]>>} */
  const tree = new Map();
  for (const tab of candidates) {
    const { root, sub } = parseDomainLevels(new URL(tab.url).hostname);
    let subdomains = tree.get(root);
    if (!subdomains) {
      subdomains = new Map();
      tree.set(root, subdomains);
    }
    const group = subdomains.get(sub);
    if (group) group.push(tab);
    else subdomains.set(sub, [tab]);
  }

  for (const root of [...tree.keys()].sort()) {
    let domainFolder;
    try {
      domainFolder = await BookmarkService.createFolder(folder.id, root);
    } catch {
      continue;
    }
    const subdomains = tree.get(root);
    if (!subdomains) continue;
    const direct = subdomains.get(null);
    if (direct) await writeTabs(direct, domainFolder.id);
    for (const sub of [...subdomains.keys()].sort()) {
      if (!sub) continue;
      let target;
      try {
        target = await BookmarkService.createFolder(domainFolder.id, sub);
      } catch {
        continue;
      }
      await writeTabs(subdomains.get(sub) ?? [], target.id);
    }
  }
  return outcomes;
}

/**
 * Only successfully saved pages may enter the live close check.
 * @param {VaultFilters & { filterState: FilterState, folderName: string, closeTabs?: boolean, onProgress?: Progress }} options
 */
export async function saveVault({ filterState: selection, folderName, skipDupes, closeTabs, skipPinned, onProgress }) {
  // A filter edit during tabs.query must only affect the next save.
  const filterState = createFilterState(selection.filters);
  const tabs = await previewVaultTabs(filterState, { skipPinned, skipDupes });
  const filterNote = filterState.hasFilters() ? ` (${filterState.filters.join(', ')})` : '';
  const outcomes = await saveBookmarks(tabs, { folderName, grouped: !filterState.hasFilters(), onProgress });
  const saved = tabs.filter(tab => outcomes.get(tab.id) === 'saved');
  let closure;

  if (closeTabs && saved.length) {
    try {
      closure = await closeMatchingTabs(saved, { protect: tab => tab.active || tab.pinned });
    } catch {
      closure = { closed: 0, skipped: saved.length, failed: 0 };
    }
  }
  onProgress?.(100);

  return { savedCount: saved.length, saveFailed: tabs.length - saved.length, closure, filterNote };
}

/** @param {WebTab[]} tabs */
export function saveSelectedVaultTabs(tabs) {
  return saveBookmarks(tabs, { folderName: formatVaultDate(), skipDupes: true });
}
