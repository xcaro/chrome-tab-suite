import { BookmarkService } from '../../core/bookmarks.js';
import { closeMatchingTabs } from '../../core/tab-actions.js';
import { TabsService } from '../../core/tabs.js';
import { smartTitle } from '../../core/titles.js';
import { normalizeUrl, parseDomainLevels } from '../../core/urls.js';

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
    await Promise.all(items.map(async tab => {
      try {
        await BookmarkService.createBookmark(parentId, await smartTitle(tab), tab.url);
        outcomes.set(tab.id, 'saved');
      } catch {
        // Preserve the failed result for this tab and wait for the other writes.
      } finally {
        onProgress?.(50 + Math.round((++finished / candidates.length) * 45));
      }
    }));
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

export async function saveVault({ filterState, folderName, skipDupes, closeTabs, skipPinned, onProgress }) {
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

export function focusTab(tab) {
  return TabsService.focus(tab);
}
