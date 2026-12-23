import assert from 'node:assert/strict';
import test from 'node:test';
import { createFilterState } from '@core/filters';
import { saveVault, saveSelectedVaultTabs } from '@application/save-vault';
import { installChrome, makeTab, required, type Bookmark } from '../helpers/fixtures.ts';

const tab = (id: number) => makeTab({ id, title: 'Page ' + id, url: 'https://site.test/' + id });
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

void test('Vault bounds 500 bookmark writes and waits for slow and failed writes before closing', async (t) => {
  const tabs = Array.from({ length: 500 }, (_, id) => tab(id));
  const removed: number[] = [];
  const progress: number[] = [];
  const writes: Bookmark[] = [];
  const failed = new Set([7, 251, 499]);
  let active = 0;
  let peak = 0;
  const { promise: slow, resolve: release } = Promise.withResolvers<void>();
  installChrome(t, {
    bookmarks: {
      create: async (node) => {
        if (!node.url) return { id: 'folder' };
        writes.push(node);
        peak = Math.max(peak, ++active);
        if (node.url === required(tabs[0]).url) await slow;
        else await tick();
        active--;
        if (failed.has(Number(node.url.split('/').at(-1)))) throw new Error('Rejected');
        return { id: node.url };
      },
    },
    tabs: {
      query: async () => structuredClone(tabs),
      remove: async (ids) => removed.push(...ids),
    },
  });
  const saving = saveVault({
    filterState: createFilterState(['site.test']),
    folderName: 'Bulk',
    closeTabs: true,
    onProgress: (value) => progress.push(value),
  });
  await tick();
  await tick();
  assert.equal(peak, 8);
  assert.ok(writes.length > peak); // A slow write does not block free slots.
  assert.deepEqual(removed, []);
  required(tabs[1]).active = true;
  required(tabs[2]).pinned = true;
  required(tabs[3]).pendingUrl = 'https://other.test/';
  release();
  const result = await saving;
  assert.equal(peak, 8);
  assert.equal(active, 0);
  assert.deepEqual(
    writes.map((item) => item.url),
    tabs.map((item) => item.url),
  );
  assert.ok(writes.every((item) => item.parentId === 'folder'));
  assert.equal(result.savedCount, 497);
  assert.equal(result.saveFailed, 3);
  assert.deepEqual(result.closure, { closed: 494, skipped: 3, failed: 0 });
  assert.deepEqual(
    removed,
    tabs.map((item) => item.id).filter((id) => !failed.has(id) && ![1, 2, 3].includes(id)),
  );
  assert.equal(progress.length, 501);
  assert.equal(progress.at(-1), 100);
  assert.ok(progress.every((value, index) => index === 0 || value >= required(progress[index - 1])));
});

void test('selected saves keep duplicate and private outcomes across worker slots', async (t) => {
  const tabs = Array.from({ length: 20 }, (_, id) => tab(id));
  tabs.push({ ...tab(0), id: 20 }, { ...tab(21), incognito: true });
  const written: string[] = [];
  installChrome(t, {
    bookmarks: {
      create: async (node) => {
        if (!node.url) return { id: 'folder' };
        written.push(node.url);
        if (node.url === required(tabs[9]).url) throw new Error('Rejected');
        return { id: node.url };
      },
    },
  });
  const outcomes = await saveSelectedVaultTabs(tabs);
  assert.deepEqual(
    [...outcomes.keys()],
    tabs.map((item) => item.id),
  );
  assert.equal(outcomes.get(9), 'failed');
  assert.equal(outcomes.get(19), 'saved');
  assert.equal(outcomes.get(20), 'duplicate');
  assert.equal(outcomes.get(21), 'private');
  assert.deepEqual(
    written,
    tabs.slice(0, 20).map((item) => item.url),
  );
});

void test('failed Vault folders, failed writes and navigation leave the reviewed tabs open', async (t) => {
  const pages = [tab(1), tab(2)];
  const removed: number[] = [];
  let folderAvailable = false;
  installChrome(t, {
    tabs: { query: async () => structuredClone(pages), remove: async (ids) => removed.push(...ids) },
    bookmarks: {
      async create(node) {
        if (!folderAvailable || node.url === required(pages[1]).url) throw Error('Write failed');
        if (!node.url) return { id: 'folder' };
        required(pages[0]).url += '/changed';
        return { id: 'saved' };
      },
    },
  });
  const save = () =>
    saveVault({ filterState: createFilterState(['site.test']), folderName: 'Review', closeTabs: true });
  const failed = await save();
  assert.equal(failed.savedCount, 0);
  assert.equal(failed.saveFailed, 2);
  assert.deepEqual(removed, []);
  folderAvailable = true;
  const partial = await save();
  assert.equal(partial.savedCount, 1);
  assert.equal(partial.saveFailed, 1);
  assert.deepEqual(partial.closure, { closed: 0, skipped: 1, failed: 0 });
  assert.deepEqual(removed, []);
});
