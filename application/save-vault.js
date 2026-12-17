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

export async function previewVaultTabs(filterState, { skipPinned = false, skipDupes = false } = {}) {
  return collectVaultTabs(await TabsService.all(), { filterState, skipPinned, skipDupes });
}

function uniqueVaultTabs(tabs) {
  const seen = new Set();
  return tabs.filter(tab => {
    const key = normalizeUrl(tab.url) ?? tab.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function collectVaultTabs(allTabs, { filterState, skipPinned, skipDupes }) {
  const eligible = allTabs.filter(tab => !tab.incognito && (!skipPinned || !tab.pinned));
  const matching = filterState.filterTabs(eligible);
  return skipDupes ? uniqueVaultTabs(matching) : matching;
}

async function saveBookmarks(tabs, { folderName, grouped = false, skipDupes = false, onProgress }) {
  const outcomes = new Map(tabs.map(tab => [tab.id, tab.incognito ? 'private' : 'duplicate']));
  const eligible = tabs.filter(tab => !tab.incognito);
  const candidates = skipDupes ? uniqueVaultTabs(eligible) : eligible;
  for (const tab of candidates) outcomes.set(tab.id, 'failed');
  if (!candidates.length) return outcomes;

  let finished = 0;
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

  const tree = new Map();
  for (const tab of candidates) {
    const { root, sub } = parseDomainLevels(new URL(tab.url).hostname);
    if (!tree.has(root)) tree.set(root, new Map());
    const subdomains = tree.get(root);
    if (!subdomains.has(sub)) subdomains.set(sub, []);
    subdomains.get(sub).push(tab);
  }

  for (const root of [...tree.keys()].sort()) {
    let domainFolder;
    try {
      domainFolder = await BookmarkService.createFolder(folder.id, root);
    } catch {
      continue;
    }
    const subdomains = tree.get(root);
    if (subdomains.has(null)) await writeTabs(subdomains.get(null), domainFolder.id);
    for (const sub of [...subdomains.keys()].filter(Boolean).sort()) {
      let target;
      try {
        target = await BookmarkService.createFolder(domainFolder.id, sub);
      } catch {
        continue;
      }
      await writeTabs(subdomains.get(sub), target.id);
    }
  }
  return outcomes;
}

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

export function saveSelectedVaultTabs(tabs) {
  return saveBookmarks(tabs, { folderName: formatVaultDate(), skipDupes: true });
}
