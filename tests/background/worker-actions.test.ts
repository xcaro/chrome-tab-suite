import assert from 'node:assert/strict';
import test from 'node:test';
import { registerTabSort } from '@background/features/sort-tabs';
import { registerWindowActions } from '@background/features/window-actions';
import { registerTabActions } from '@background/features/tab-actions';
import { createFilterState } from '@core/filters';
import { runCommand } from '@platform';
import {
  closeDuplicateGroups,
  closeTabBranch,
  moveTabsToNewWindow,
  moveTabsToWindowEdge,
  saveTabBranch,
  saveVault,
} from '@popup/commands';
import { required } from '../helpers/fixtures.ts';
import { extension, settle, tab } from '../helpers/extension.ts';

void test('Sort, Merge and moves share reservations including a newly created window, then release them', async (t) => {
  const tabs = [tab(1, 'a.test'), tab(2, 'b.test')];
  const { api: chrome, live } = extension(t, [...tabs, tab(3, 'c.test', { windowId: 3 })]);
  registerWindowActions();
  registerTabSort();
  const gate = Promise.withResolvers<void>();
  const moves: [number, number | undefined][] = [];
  chrome.windows.get = async (id) => ({ id, type: 'normal' });
  chrome.windows.create = async () => ({ id: 2 });
  chrome.tabs.move = async (id, { windowId }) => {
    assert.ok(!Array.isArray(id));
    moves.push([id, windowId]);
    await gate.promise;
    return { ...required(live.get(id)), windowId };
  };
  const moving = moveTabsToNewWindow(tabs);
  await settle();
  assert.deepEqual(moves, [[2, 2]]);
  const sort = (windowId: number) => runCommand('sort-tabs', { windowId });
  for (const id of [1, 2]) await assert.rejects(sort(id), /already being arranged/);
  await assert.rejects(moveTabsToWindowEdge(tabs, 1, 'right'), /already being arranged/);
  await assert.rejects(
    runCommand('merge-windows', {
      targetWindowId: 3,
      sources: [{ id: 1, tabIds: [1, 2] }],
    }),
    /already being arranged/,
  );
  assert.equal((await sort(3)).moved, 0);
  gate.resolve();
  assert.deepEqual(await moving, { moved: 2, skipped: 0, failed: 0 });
  assert.equal((await sort(1)).moved, 0);
  assert.equal((await sort(2)).moved, 0);
});

void test('a failed window command releases all sources and forwards the cause to its caller', async (t) => {
  const { api: chrome } = extension(t, [tab(1, 'a.test'), tab(2, 'b.test')]);
  registerWindowActions();
  await assert.rejects(
    runCommand('merge-windows', {
      targetWindowId: 2,
      sources: [{ id: 1, tabIds: [1] }],
    }),
    /destination window has closed/,
  );
  const moves: [number[], number][] = [];
  chrome.tabs.move = async (ids, { index }) => {
    assert.ok(Array.isArray(ids));
    moves.push([ids, index]);
    return ids.map((id) => ({ id, windowId: 1, index: 1 }));
  };
  const result = await moveTabsToWindowEdge([tab(1, 'a.test')], 1, 'right');
  assert.deepEqual(moves, [[[1], -1]]);
  assert.deepEqual(result, { moved: 1, skipped: 0, failed: 0 });
});

void test('opposite keep modes from different views re-query after the previous pass', async (t) => {
  const group = [tab(1, 'a.test'), tab(2, 'a.test')];
  const { api: chrome, removed, records } = extension(t, group);
  records.session.tabSortOpenedOrder = { last: 2, tabs: { 1: 1, 2: 2 } };
  registerTabActions();
  const gate = Promise.withResolvers<void>();
  const remove = chrome.tabs.remove;
  chrome.tabs.remove = async (ids) => {
    await gate.promise;
    await remove(ids);
  };
  const first = closeDuplicateGroups([group], { keepNewest: true });
  const second = closeDuplicateGroups([group], { keepNewest: false });
  await settle();
  gate.resolve();
  assert.deepEqual(await first, { closed: 1, skipped: 0, failed: 0 });
  assert.deepEqual(await second, { closed: 0, skipped: 1, failed: 0 });
  assert.deepEqual(removed, [1]);
});

void test('Vault progress is scoped to each view and a rejected command does not block the next save', async (t) => {
  const { saved } = extension(t, [
    tab(1, 'a.test'),
    tab(2, 'b.test'),
    tab(3, 'b.test', { url: 'https://b.test/p' }),
  ]);
  registerTabActions();
  const malformed = { filters: [], folderName: '', skipDupes: false, skipPinned: false, closeTabs: false };
  Reflect.deleteProperty(malformed, 'filters');
  await assert.rejects(runCommand('save-vault', malformed), /Missing Vault filters/);
  assert.deepEqual(saved, []);
  const first: number[] = [];
  const second: number[] = [];
  const save = (host: string, progress: number[]) =>
    saveVault({
      filterState: createFilterState([host]),
      folderName: host,
      skipDupes: false,
      skipPinned: false,
      closeTabs: false,
      onProgress: (value) => progress.push(value),
    });
  const results = await Promise.all([save('a.test', first), save('b.test', second)]);
  assert.deepEqual(
    results.map((result) => result.savedCount),
    [1, 2],
  );
  assert.deepEqual(first, [95, 100]);
  assert.deepEqual(second, [73, 95, 100]);
});

void test('branch messages preserve the opener and protection state and return JSON outcomes', async (t) => {
  const tabs = [tab(1, 'a.test', { pinned: true }), tab(2, 'b.test', { openerTabId: 1 })];
  const { removed, live } = extension(t, tabs);
  registerTabActions();
  assert.deepEqual(await saveTabBranch(tabs), ['saved', 'saved']);
  live.set(2, { ...required(tabs[1]), active: true });
  await assert.rejects(closeTabBranch(tabs), /Branch changed/);
  assert.deepEqual(removed, []);
  live.set(2, required(tabs[1]));
  assert.deepEqual(await closeTabBranch(tabs), { closed: 1, skipped: 1, failed: 0 });
  assert.deepEqual(removed, [2]);
});

void test('Auto Dedup waits for manual removal before making a conflicting keep decision', async (t) => {
  const group = [tab(1, 'a.test'), tab(2, 'a.test')];
  const { api: chrome, records, removed } = extension(t, group);
  records.local.autoDetect = true;
  records.local.keepNewest = false;
  records.session.tabSortOpenedOrder = { last: 2, tabs: { 1: 1, 2: 2 } };
  registerTabActions();
  const { registerAutoDedup } = await import('@background/features/auto-dedup');
  registerAutoDedup({ batchMs: 0 });
  const gate = Promise.withResolvers<void>();
  const remove = chrome.tabs.remove;
  chrome.tabs.remove = async (ids) => {
    if (ids.includes(1)) await gate.promise;
    await remove(ids);
  };
  const manual = closeDuplicateGroups([group], { keepNewest: true });
  await settle();
  const auto = Promise.all(chrome.tabs.onUpdated.emit(2, { status: 'complete' }, required(group[1])));
  await new Promise((resolve) => setTimeout(resolve, 10).ref());
  gate.resolve();
  await Promise.all([manual, auto]);
  assert.deepEqual(removed, [1]);
});
