import assert from 'node:assert/strict';
import test from 'node:test';
import type { SortUndo, SortResult } from '@platform/command-types';
import { registerTabSort } from '@background/features/sort-tabs';
import { isFixedTab, planTabMoves, planTabOrder } from '@core/tab-order';
import { registerTabOpeningOrder, runCommand } from '@platform';
import {
  installChrome,
  makeTab,
  mockEvent,
  required,
  type MessageListener,
  type TestTab,
  type Values,
} from '../helpers/fixtures.ts';
import { extension, tab } from '../helpers/extension.ts';

function sendSort(listener: MessageListener, windowId: number, undo?: SortUndo | null) {
  return new Promise<{ result: SortResult }>((resolve, reject) => {
    const deferred = listener({ type: 'sort-tabs', windowId, undo }, {}, (response) => {
      if (response && typeof response === 'object' && 'result' in response)
        resolve({ result: response.result as SortResult });
      else reject(new Error('Expected sort response'));
    });
    assert.equal(deferred, true);
  });
}

void test('Sort keeps the first domain order and puts newly opened tabs on the right within each section', () => {
  const tabs = [
    makeTab({ id: 1, pinned: true, url: 'https://example.co.uk/pinned' }),
    makeTab({ id: 2, url: 'https://blog.example.co.uk/new' }),
    makeTab({ id: 3, url: 'https://github.com/issues' }),
    makeTab({ id: 4, url: 'https://example.co.uk/unknown-1' }),
    makeTab({ id: 5, url: 'https://example.co.uk/unknown-2' }),
    makeTab({ id: 6, url: 'https://example.co.uk/old' }),
    makeTab({ id: 7, groupId: 3, url: 'https://github.com/grouped' }),
    makeTab({ id: 8, url: 'https://github.com/another' }),
    makeTab({ id: 9, url: 'https://example.co.uk/another' }),
    makeTab({ id: 10, url: 'https://github.com/old' }),
    makeTab({ id: 11, splitViewId: 2, url: 'https://example.co.uk/split' }),
    makeTab({ id: 12, splitViewId: 2, url: 'https://github.com/split' }),
  ];

  assert.deepEqual(planTabOrder(tabs, { 2: 4, 6: 2, 8: 3, 10: 1 }), [1, 4, 5, 6, 2, 3, 7, 10, 8, 9, 11, 12]);
});

function replay(tabs: TestTab[], target: number[]) {
  const strip = tabs.slice();
  const moves = planTabMoves(tabs, target);
  for (const { id, from, index } of moves) {
    assert.equal(required(strip[from]).id, id);
    assert.notEqual(index, from);
    assert.equal(strip.slice(Math.min(from, index), Math.max(from, index) + 1).some(isFixedTab), false);
    strip.splice(index, 0, required(strip.splice(from, 1)[0]));
  }
  assert.deepEqual(
    strip.map((tab) => tab.id),
    target,
  );
  return moves.length;
}

void test('Sort plans the minimum number of single-tab moves for all 7-tab permutations', () => {
  // An independent breadth-first search gives the exact distance to every permutation.
  const ids = [0, 1, 2, 3, 4, 5, 6];
  const tabs = ids.map((id) => makeTab({ id }));
  const queue = new Map([[ids.join(), { order: ids, distance: 0 }]]);
  for (const { order, distance } of queue.values()) {
    assert.equal(replay(tabs, order), distance);
    for (let i = 0; i < ids.length; i++) {
      for (let j = 0; j < ids.length; j++) {
        const next = order.slice();
        next.splice(j, 0, required(next.splice(i, 1)[0]));
        const key = next.join();
        if (!queue.has(key)) queue.set(key, { order: next, distance: distance + 1 });
      }
    }
  }
  assert.equal(queue.size, 5040);
});

void test('Sort and Undo keep each move between fixed boundaries and reject invalid orders', () => {
  const tabs = Array.from({ length: 10 }, (_, id) => makeTab({ id }));
  required(tabs[0]).pinned = true;
  required(tabs[4]).groupId = 0;
  required(tabs[7]).splitViewId = 1;
  const target = [0, 2, 3, 1, 4, 6, 5, 7, 9, 8];
  assert.equal(replay(tabs, target), 3);
  assert.equal(
    replay(
      target.map((id) => required(tabs[id])),
      tabs.map((t) => t.id),
    ),
    3,
  );
  assert.throws(() => planTabMoves(tabs, [0, 5, 3, 1, 4, 6, 2, 7, 9, 8]), /across/);
  assert.throws(() => planTabMoves(tabs, [0, 2, 3, 1, 4, 6, 5, 7, 9, 9]), /Invalid/);
});

void test('one misplaced domain in 500 tabs takes one move and three queries, including verification', async (t) => {
  const strip = Array.from({ length: 500 }, (_, id) =>
    makeTab({
      id,
      windowId: 1,
      url: id === 1 ? 'https://other.test/' : 'https://example.org/' + id,
    }),
  );
  let queries = 0;
  let listener: MessageListener | undefined;
  const moves: [number, number][] = [];
  installChrome(t, {
    storage: { session: { get: async () => ({}) } },
    windows: { get: async (id) => ({ id, type: 'normal' }) },
    runtime: {
      onMessage: {
        addListener(fn) {
          listener = fn;
        },
      },
    },
    tabs: {
      query: async () => {
        queries++;
        return strip.map((tab, index) => ({ ...tab, index }));
      },
      move: async (id, { index }) => {
        moves.push([id, index]);
        strip.splice(
          index,
          0,
          required(
            strip.splice(
              strip.findIndex((t) => t.id === id),
              1,
            )[0],
          ),
        );
        return makeTab({ id, index, windowId: 1 });
      },
    },
  });
  registerTabSort();
  const arrange = (undo?: SortUndo | null) => sendSort(required(listener), 1, undo);
  const { result } = await arrange();
  assert.deepEqual(moves, [[1, 499]]);
  assert.equal(queries, 3);
  assert.equal((await arrange(result.undo)).result.moved, 1);
  assert.deepEqual(moves[1], [1, 1]);
  assert.ok(strip.every((tab, index) => tab.id === index));
});

void test('Sort keeps a partial Undo on a failed move and stops when the user changes the strip', async (t) => {
  const strip = ['a', 'b', 'c', 'a', 'b', 'c'].map((host, id) =>
    makeTab({
      id,
      url: 'https://' + host + '.test/',
      windowId: 1,
    }),
  );
  let listener: MessageListener | undefined;
  let attempts = 0;
  installChrome(t, {
    storage: { session: { get: async () => ({}) } },
    windows: { get: async (id) => ({ id, type: 'normal' }) },
    runtime: {
      onMessage: {
        addListener(fn) {
          listener = fn;
        },
      },
    },
    tabs: {
      query: async () => strip.map((tab, index) => ({ ...tab, index })),
      move: async (id, { index }) => {
        if (++attempts === 2) throw new Error('Move denied');
        strip.splice(
          index,
          0,
          required(
            strip.splice(
              strip.findIndex((t) => t.id === id),
              1,
            )[0],
          ),
        );
        if (attempts === 4) required(strip[0]).pinned = true;
        return makeTab({ id, index, windowId: 1 });
      },
    },
  });
  registerTabSort();
  const arrange = (undo?: SortUndo | null) => sendSort(required(listener), 1, undo);
  const partial = (await arrange()).result;
  assert.equal(partial.error, 'Move denied');
  assert.ok(partial.undo);
  assert.equal((await arrange(partial.undo)).result.moved, 1);
  assert.ok(strip.every((tab, index) => tab.id === index));
  const interrupted = (await arrange()).result;
  assert.match(required(interrupted.error), /strip changed/);
  assert.equal(interrupted.undo, null);
  assert.equal(attempts, 4);
});

void test('Sort uses recorded opening order after a worker restart and Undo refuses a changed strip', async (t) => {
  const windowId = 6;
  const strip = [
    makeTab({ id: 3, url: 'https://example.com/new', active: true }),
    makeTab({ id: 2, url: 'https://github.com/' }),
    makeTab({ id: 1, url: 'https://example.com/old' }),
    makeTab({ id: 4, url: 'https://example.com/previously-open' }),
  ].map((tab) => ({ ...tab, windowId }));
  const storage: Values = {};
  const created = mockEvent<[{ id: number }]>();
  const replaced = mockEvent<[number, number]>();
  let listener: MessageListener | undefined;
  const order = () => strip.map((tab) => tab.id);
  const arrange = (undo?: SortUndo | null) => sendSort(required(listener), windowId, undo);
  installChrome(t, {
    storage: {
      session: {
        get: async (key) => ({ [key]: structuredClone(storage[key]) }),
        set: async (values) => Object.assign(storage, structuredClone(values)),
      },
    },
    tabs: {
      onCreated: created,
      onRemoved: mockEvent<[number]>(),
      onReplaced: replaced,
      query: async (options) => {
        assert.deepEqual(options, { windowId });
        return strip.map((tab, index) => ({ ...tab, index })).reverse();
      },
      move: async (id, { index }) => {
        const [tab] = strip.splice(
          strip.findIndex((tab) => tab.id === id),
          1,
        );
        strip.splice(index, 0, required(tab));
        return { ...tab, index };
      },
    },
    windows: { get: async (id) => ({ id, type: 'normal' }) },
    runtime: {
      onMessage: {
        addListener(fn) {
          listener = fn;
        },
      },
    },
  });

  registerTabOpeningOrder();
  registerTabSort();
  created.emit(makeTab({ id: 11 }));
  replaced.emit(1, 11);
  created.emit(makeTab({ id: 2 }));
  created.emit(makeTab({ id: 3 }));
  const first = (await arrange()).result;
  assert.deepEqual(order(), [4, 1, 3, 2]);
  assert.equal(required(strip.find((tab) => tab.active)).id, 3);
  assert.ok(first.undo);

  registerTabOpeningOrder();
  registerTabSort();
  assert.equal((await arrange(first.undo)).result.error, undefined);
  assert.deepEqual(order(), [3, 2, 1, 4]);
  const second = (await arrange()).result;
  assert.deepEqual(order(), [4, 1, 3, 2]);
  required(strip[0]).pinned = true;
  assert.match(required((await arrange(second.undo)).result.error), /tab strip changed/i);
  assert.deepEqual(order(), [4, 1, 3, 2]);
});

void test('Sort validates the returned position and retains Undo for a single-tab array', async (t) => {
  const strip = [tab(1, 'a.test'), tab(2, 'b.test'), tab(3, 'a.test')];
  const { api: chrome } = extension(t, strip);
  registerTabSort();
  const sort = (undo?: SortUndo | null) => runCommand('sort-tabs', { windowId: 1, undo: undo ?? undefined });
  chrome.tabs.move = async (id, { index }) => [{ id, windowId: 1, index: index + 1 }];
  const failed = await sort();
  assert.equal(failed.moved, 0);
  assert.match(required(failed.error), /expected position/);
  assert.equal(failed.undo, null);
  chrome.tabs.move = async (id, { index }) => {
    const [moved] = strip.splice(
      strip.findIndex((item) => item.id === id),
      1,
    );
    strip.splice(index, 0, required(moved));
    strip.forEach((item, i) => {
      item.index = i;
    });
    return [moved];
  };
  const sorted = await sort();
  assert.equal(sorted.moved, 1);
  assert.ok(sorted.undo);
  assert.deepEqual(
    strip.map((item) => item.id),
    [1, 3, 2],
  );
  assert.equal((await sort(sorted.undo)).moved, 1);
  assert.deepEqual(
    strip.map((item) => item.id),
    [1, 2, 3],
  );
});
