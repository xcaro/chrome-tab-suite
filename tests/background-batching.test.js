import assert from 'node:assert/strict';
import test from 'node:test';
import { getTabOpeningOrder, registerTabOpeningOrder } from '@platform';

function event() {
  const listeners = [];
  return {
    addListener: fn => listeners.push(fn),
    dispatch: (...args) => Promise.all(listeners.map(fn => fn(...args))),
  };
}

function mockWorker(t) {
  const data = {};
  const counts = { reads: 0, writes: 0, queries: 0 };
  const live = new Map();
  const removed = [];
  const session = {
    async get() { counts.reads++; return structuredClone(data); },
    async set(values) { counts.writes++; Object.assign(data, structuredClone(values)); },
  };
  const tabs = {
    onCreated: event(), onUpdated: event(), onReplaced: event(), onRemoved: event(),
    async query() { counts.queries++; return [...live.values()]; },
    async remove(ids) { removed.push(...ids); ids.forEach(id => live.delete(id)); },
  };
  globalThis.chrome = {
    storage: {
      local: { get: async defaults => ({ ...defaults, autoDetect: true }) },
      onChanged: event(), session,
    },
    tabs,
  };
  t.after(() => { delete globalThis.chrome; });
  return { data, counts, live, removed, tabs, session };
}

test('opening order batches 500 creations, replacements and removals in event order', async t => {
  const { tabs, data, counts, session } = mockWorker(t);
  registerTabOpeningOrder();
  for (let id = 1; id <= 500; id++) tabs.onCreated.dispatch({ id });
  tabs.onReplaced.dispatch(700, 1);
  tabs.onRemoved.dispatch(2);
  tabs.onReplaced.dispatch(300, 900);
  const firstWrite = session.set;
  let secondRead;
  session.set = async values => {
    if (!secondRead) {
      tabs.onCreated.dispatch({ id: 800 });
      secondRead = getTabOpeningOrder();
    }
    await firstWrite(values);
  };
  await getTabOpeningOrder();
  const order = await secondRead;
  assert.equal(counts.writes, 2);
  assert.equal(counts.reads, 4); // Two read-modify-writes and two explicit reads.
  assert.equal(data.tabSortOpenedOrder.last, 501);
  assert.equal(order[700], 1);
  assert.equal(order[500], 500);
  assert.equal(order[800], 501);
  assert.equal(Object.keys(order).length, 499);
  for (const id of [1, 2, 300]) assert.equal(order[id], undefined);
});

test('Auto Dedup scans once for 100 events and limits actions to still matching triggers', async t => {
  const { live, counts, removed, tabs } = mockWorker(t);
  const { registerAutoDedup } = await import('@background/features/auto-dedup');
  registerAutoDedup({ batchMs: 0 });
  const complete = tab => tabs.onUpdated.dispatch(tab.id, { status: 'complete' }, tab);
  for (let id = 0; id < 500; id++) live.set(id, { id, url: 'https://example.org/' + id });
  await Promise.all([...live.values()].slice(0, 100).map(complete));
  assert.deepEqual(counts, { reads: 1, writes: 0, queries: 1 });

  for (const id of [0, 10, 20, 30]) {
    live.get(id).active = true;
    live.get(id + 1).url = live.get(id).url;
  }
  live.get(2).url = live.get(0).url;
  live.get(2).incognito = true;
  live.get(3).url = live.get(0).url;
  live.get(3).incognito = true;
  live.get(3).pinned = true;
  live.get(12).url = live.get(10).url;
  live.get(12).pendingUrl = 'https://other.org/';
  const redirected = { ...live.get(22), url: live.get(20).url };
  await Promise.all([tabs.onCreated.dispatch(live.get(1)), complete(live.get(1)),
    complete(live.get(12)), complete(redirected)]);
  assert.deepEqual(removed, [1]);
  assert.equal(counts.queries, 2);

  // The second batch must run even if its event arrived during a removal.
  const remove = tabs.remove;
  let next;
  tabs.remove = async ids => {
    if (!next) next = complete(live.get(21));
    await remove(ids);
  };
  await complete(live.get(11));
  await next;
  assert.deepEqual(removed, [1, 11, 21]);
  assert.equal(counts.queries, 4);

  const query = tabs.query;
  tabs.query = async () => {
    await chrome.storage.onChanged.dispatch({ enabledFeatures: { newValue: { dedup: false } } }, 'local');
    return query();
  };
  await complete(live.get(31));
  await complete(live.get(31));
  assert.equal(counts.queries, 5);
  assert.deepEqual(removed, [1, 11, 21]);
});

test('worker preferences retry an initial failure and preserve local edits during a slow read', async t => {
  mockWorker(t);
  const { getBackgroundPreferences } = await import('@background/preferences?retry');
  const gate = Promise.withResolvers();
  let reads = 0;
  chrome.storage.local.get = async defaults => {
    if (++reads === 1) throw Error('Storage unavailable');
    await gate.promise;
    return defaults;
  };
  await assert.rejects(getBackgroundPreferences(), /Storage unavailable/);
  const pending = [getBackgroundPreferences(), getBackgroundPreferences()];
  await chrome.storage.onChanged.dispatch({ autoDetect: { newValue: true } }, 'local');
  await chrome.storage.onChanged.dispatch({ keepNewest: { newValue: false } }, 'sync');
  gate.resolve();
  const expected = { autoDetect: true, keepNewest: true, enabledFeatures: {} };
  assert.deepEqual(await Promise.all(pending), [expected, expected]);
  await chrome.storage.onChanged.dispatch({ autoDetect: { oldValue: true } }, 'local');
  assert.deepEqual(await getBackgroundPreferences(), { ...expected, autoDetect: false });
  assert.equal(reads, 2);
});
