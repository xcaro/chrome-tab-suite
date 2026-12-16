import assert from 'node:assert/strict';
import test from 'node:test';
import { closeTabBranch, saveTabBranch } from '../popup/usecases/tab-branch.js';

const branch = [
  { id: 1, active: true },
  { id: 2, openerTabId: 1, pinned: true },
  { id: 3, openerTabId: 2 },
  { id: 4, openerTabId: 1 },
].map(tab => ({ ...tab, windowId: 1, index: tab.id, url: 'https://site.test/' + tab.id }));

function mockChrome(t, tabs) {
  const removed = [];
  const saved = [];
  globalThis.chrome = {
    tabs: {
      query: async query => tabs.filter(tab => tab.windowId === query.windowId),
      remove: async ids => removed.push(...ids),
    },
    bookmarks: { create: async item => { saved.push(item); return { id: 'folder' }; } },
  };
  t.after(() => { delete globalThis.chrome; });
  return { removed, saved };
}

test('branch close protects active and pinned tabs, siblings of the root, and other windows', async t => {
  const { removed, saved } = mockChrome(t, [
    ...branch, { ...branch[3], id: 5, openerTabId: undefined }, { ...branch[3], id: 6, windowId: 2 },
  ]);
  assert.deepEqual(await closeTabBranch(branch), { closed: 2, skipped: 2, failed: 0 });
  assert.deepEqual(removed, [3, 4]);
  assert.deepEqual(saved, []);
});

test('branch actions stop if the reviewed branch or protection state changed', async t => {
  const live = [];
  const { removed, saved } = mockChrome(t, live);
  for (const patch of [
    { active: true }, { pinned: true }, { url: 'https://new.test/' }, { pendingUrl: 'https://new.test/' },
    { windowId: 2 }, { incognito: true }, { openerTabId: 1 }, { openerTabId: undefined },
  ]) {
    live.splice(0, live.length, ...branch);
    live[2] = { ...live[2], ...patch };
    await assert.rejects(closeTabBranch(branch), /Branch changed/);
    await assert.rejects(saveTabBranch(branch), /Branch changed/);
  }
  live.splice(0, live.length, ...branch, { ...branch[2], id: 5 });
  await assert.rejects(closeTabBranch(branch), /Branch changed/);
  live.splice(0, 1);
  await assert.rejects(closeTabBranch(branch), /Branch changed/);
  assert.deepEqual(removed, []);
  assert.deepEqual(saved, []);
});

test('branch save deduplicates URLs, never closes tabs and skips incognito bookmarks', async t => {
  const tabs = branch.map(tab => ({ ...tab }));
  tabs[3].url = tabs[2].url;
  const { removed, saved } = mockChrome(t, tabs);
  const outcomes = await saveTabBranch(tabs);
  assert.equal(outcomes.get(4), 'duplicate');
  assert.deepEqual(saved.filter(item => item.url).map(item => item.url).sort(), tabs.slice(0, 3).map(tab => tab.url));
  saved.length = 0;
  for (const tab of tabs) tab.incognito = true;
  await saveTabBranch(tabs);
  assert.deepEqual(saved, []);
  assert.deepEqual(removed, []);
});
