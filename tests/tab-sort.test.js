import assert from 'node:assert/strict';
import test from 'node:test';
import { registerTabSort } from '../background/features/sort-tabs.js';
import { planTabOrder } from '../core/tab-order.js';
import { registerTabOpeningOrder } from '../platform/chrome/tab-opening-order.js';

test('Sort keeps the first domain order and puts newly opened tabs on the right within each section', () => {
  const tabs = [
    { id: 1, pinned: true, url: 'https://example.co.uk/pinned' },
    { id: 2, url: 'https://blog.example.co.uk/new' },
    { id: 3, url: 'https://github.com/issues' },
    { id: 4, url: 'https://example.co.uk/unknown-1' },
    { id: 5, url: 'https://example.co.uk/unknown-2' },
    { id: 6, url: 'https://example.co.uk/old' },
    { id: 7, groupId: 3, url: 'https://github.com/grouped' },
    { id: 8, url: 'https://github.com/another' },
    { id: 9, url: 'https://example.co.uk/another' },
    { id: 10, url: 'https://github.com/old' },
    { id: 11, splitViewId: 2, url: 'https://example.co.uk/split' },
    { id: 12, splitViewId: 2, url: 'https://github.com/split' },
  ];

  assert.deepEqual(planTabOrder(tabs, { 2: 4, 6: 2, 8: 3, 10: 1 }),
    [1, 4, 5, 6, 2, 3, 7, 10, 8, 9, 11, 12]);
});

test('Sort uses recorded opening order after a worker restart and Undo refuses a changed strip', async t => {
  const windowId = 6;
  const strip = [
    { id: 3, url: 'https://example.com/new', active: true },
    { id: 2, url: 'https://github.com/' },
    { id: 1, url: 'https://example.com/old' },
    { id: 4, url: 'https://example.com/previously-open' },
  ].map(tab => ({ ...tab, windowId }));
  const storage = {};
  const events = {};
  const listen = name => ({ addListener: listener => { events[name] = listener; } });
  const order = () => strip.map(tab => tab.id);
  const arrange = undo => new Promise(resolve => {
    assert.equal(events.message({ type: 'sort-tabs', windowId, undo }, {}, resolve), true);
  });
  globalThis.chrome = {
    storage: { session: {
      get: async key => ({ [key]: structuredClone(storage[key]) }),
      set: async values => Object.assign(storage, structuredClone(values)),
    } },
    tabs: {
      onCreated: listen('created'), onRemoved: listen('removed'), onReplaced: listen('replaced'),
      query: async options => {
        assert.deepEqual(options, { windowId });
        return strip.map((tab, index) => ({ ...tab, index })).reverse();
      },
      move: async (id, { index }) => {
        const [tab] = strip.splice(strip.findIndex(tab => tab.id === id), 1);
        strip.splice(index, 0, tab);
        return { ...tab, index };
      },
    },
    windows: { get: async id => ({ id, type: 'normal' }) },
    runtime: { onMessage: listen('message') },
  };
  t.after(() => { delete globalThis.chrome; });

  registerTabOpeningOrder();
  registerTabSort();
  events.created({ id: 11 });
  events.replaced(1, 11);
  events.created({ id: 2 });
  events.created({ id: 3 });
  const first = (await arrange()).result;
  assert.deepEqual(order(), [4, 1, 3, 2]);
  assert.equal(strip.find(tab => tab.active).id, 3);
  assert.ok(first.undo);

  registerTabOpeningOrder();
  registerTabSort();
  assert.equal((await arrange(first.undo)).result.error, undefined);
  assert.deepEqual(order(), [3, 2, 1, 4]);
  const second = (await arrange()).result;
  assert.deepEqual(order(), [4, 1, 3, 2]);
  strip[0].pinned = true;
  assert.match((await arrange(second.undo)).result.error, /tab strip changed/i);
  assert.deepEqual(order(), [4, 1, 3, 2]);
});
