import type { Tab, WebTab, FilterState, Progress, BookmarkOutcome } from '@core/types';
import { BookmarkService, TabsService } from '@platform';
import { closeMatchingTabs } from './tab-actions.ts';
import { smartTitle } from '@core/titles';
import { createFilterState } from '@core/filters';
import { normalizeUrl, parseDomainLevels } from '@core/urls';

type VaultFilters = { skipPinned?: boolean; skipDupes?: boolean };
type BookmarkOptions = { folderName: string; grouped?: boolean; skipDupes?: boolean; onProgress?: Progress };

const MAX_BOOKMARK_WRITES = 8;

export function formatVaultDate(d = new Date()) {
  return `Tabs - ${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}

export async function previewVaultTabs(
  filterState: FilterState,
  { skipPinned = false, skipDupes = false }: VaultFilters = {},
) {
  return collectVaultTabs(await TabsService.all(), { filterState, skipPinned, skipDupes });
}

function uniqueVaultTabs(tabs: WebTab[]) {
  const seen = new Set<string>();
  return tabs.filter((tab) => {
    const key = normalizeUrl(tab.url) ?? tab.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Apply the same privacy, pin, filter and duplicate rules for preview and save.
export function collectVaultTabs(
  allTabs: Tab[],
  { filterState, skipPinned, skipDupes }: VaultFilters & { filterState: FilterState },
) {
  const eligible = allTabs.filter((tab) => !tab.incognito && (!skipPinned || !tab.pinned));
  const matching = filterState.filterTabs(eligible);
  return skipDupes ? uniqueVaultTabs(matching) : matching;
}

// Record an outcome per tab ID so failed or skipped bookmarks stay out of the close set.
async function saveBookmarks(
  tabs: WebTab[],
  { folderName, grouped = false, skipDupes = false, onProgress }: BookmarkOptions,
) {
  const outcomes: Map<number, BookmarkOutcome> = new Map(
    tabs.map((tab) => [tab.id, tab.incognito ? 'private' : 'duplicate']),
  );
  const eligible = tabs.filter((tab) => !tab.incognito);
  const candidates = skipDupes ? uniqueVaultTabs(eligible) : eligible;
  for (const tab of candidates) outcomes.set(tab.id, 'failed');
  if (!candidates.length) return outcomes;

  let finished = 0;
  async function writeTabs(items: WebTab[], parentId: string) {
    // Workers claim the next item synchronously. A slow bookmark only occupies
    // its own slot, and the folder finishes before any tabs can be closed.
    const queue = items.values();
    async function worker() {
      for (const tab of queue) {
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
    folder = await BookmarkService.createVaultFolder(folderName);
  } catch {
    return outcomes;
  }

  if (!grouped) {
    await writeTabs(candidates, folder.id);
    return outcomes;
  }

  const tree = new Map<string, Map<string | null, WebTab[]>>();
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

// Only successfully saved pages may enter the live close check.
export async function saveVault({
  filterState: selection,
  folderName,
  skipDupes = false,
  closeTabs,
  skipPinned = false,
  onProgress,
}: VaultFilters & {
  filterState: FilterState;
  folderName: string;
  closeTabs?: boolean;
  onProgress?: Progress;
}) {
  // A filter edit during tabs.query must only affect the next save.
  const filterState = createFilterState(selection.filters);
  const tabs = await previewVaultTabs(filterState, { skipPinned, skipDupes });
  const filterNote = filterState.hasFilters() ? ` (${filterState.filters.join(', ')})` : '';
  const outcomes = await saveBookmarks(tabs, {
    folderName,
    grouped: !filterState.hasFilters(),
    ...(onProgress && { onProgress }),
  });
  const saved = tabs.filter((tab) => outcomes.get(tab.id) === 'saved');
  let closure;

  if (closeTabs && saved.length) {
    try {
      closure = await closeMatchingTabs(saved, { protect: (tab) => tab.active || tab.pinned });
    } catch {
      closure = { closed: 0, skipped: saved.length, failed: 0 };
    }
  }
  onProgress?.(100);

  return { savedCount: saved.length, saveFailed: tabs.length - saved.length, closure, filterNote };
}

export function saveSelectedVaultTabs(tabs: WebTab[]) {
  return saveBookmarks(tabs, { folderName: formatVaultDate(), skipDupes: true });
}
