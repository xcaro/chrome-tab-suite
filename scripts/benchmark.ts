import { countDuplicateGroups, getDuplicateGroups, filterDuplicateGroups } from '@core/duplicates';
import { buildManagerModel } from '@core/manager-model';
import { buildWindowChoices, mergeWindowChoices } from '@core/windows';
import assert from 'node:assert/strict';
import { createFilterState } from '@core/filters';
import { init } from '@popup/features/manager/panel';
import { snapshotOf } from '../tests/helpers/snapshot.ts';
import { installChrome, makeTab, required } from '../tests/helpers/fixtures.ts';
import { mockDocument } from '../tests/helpers/dom.ts';

// Repeatable Manager workload. Measure outstanding API calls separately from JS time.

async function measure(size: number) {
  using cleanup = new DisposableStack();
  const scope = { after: (restore: () => void) => cleanup.defer(restore) };
  const get = mockDocument(scope);
  const tabs = Array.from({ length: size }, (_, id) =>
    makeTab({
      id,
      index: id,
      windowId: 1,
      url: 'https://site.test/' + id,
    }),
  );
  let total = 0;
  let active = 0;
  let peak = 0;
  installChrome(scope, {
    bookmarks: {
      async search() {
        total++;
        peak = Math.max(peak, ++active);
        await Promise.resolve();
        active--;
        return [];
      },
    },
  });
  const render = init(createFilterState(), snapshotOf(tabs));
  const start = performance.now();
  render();
  const cold = performance.now() - start;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(total, size);
  assert.equal(active, 0);
  assert.equal(peak, Math.min(size, 64));
  assert.equal(get('closerList').querySelectorAll('.manager-header').length, 1);
  const before = get.doc.created;
  const warmStart = performance.now();
  render();
  const warm = performance.now() - warmStart;
  assert.equal(get.doc.created, before);
  assert.equal(total, size);
  return { cold, warm, peak, warmCalls: total - size };
}

for (const size of [100, 500, 1000]) {
  await measure(size);
  const runs: Awaited<ReturnType<typeof measure>>[] = [];
  for (let i = 0; i < 11; i++) runs.push(await measure(size));
  const median = (key: 'cold' | 'warm') =>
    required(runs.map((run) => run[key]).sort((a, b) => a - b)[5]).toFixed(2);
  const sample = required(runs[0]);
  console.log(
    size,
    'tabs | median JS render (ms)',
    median('cold'),
    'cold,',
    median('warm'),
    'warm',
    '| peak bookmark calls',
    sample.peak,
    '| extra warm calls',
    sample.warmCalls,
  );
}

// Reproduce the previous call pattern with the same pure operations and inputs.
// Compare full results before timing, then alternate order to reduce JIT and GC bias.
function compare<T>(name: string, size: number, before: () => T, after: () => T) {
  assert.deepEqual(after(), before(), name + ' output changed');
  const samples = [[], []] as [number[], number[]];
  for (let i = 0; i < 18; i++) {
    for (const index of (i % 2 ? [0, 1] : [1, 0]) as (0 | 1)[]) {
      const run = index === 0 ? before : after;
      const start = performance.now();
      run();
      const elapsed = performance.now() - start;
      if (i >= 3) samples[index].push(elapsed);
    }
  }
  const [previous, current] = samples.map((values) => required(values.sort((a, b) => a - b)[7]).toFixed(3));
  console.log(name, size, 'tabs | identical output | median ms before', previous, 'after', current);
}

for (const size of [100, 1000, 5000]) {
  const windows = Array.from({ length: 10 }, (_, id) => ({ id, incognito: id >= 8, type: 'normal' }));
  const tabs = Array.from({ length: size }, (_, id) => {
    const page = Math.floor(id / 2);
    const windowId = page % windows.length;
    return makeTab({
      id,
      index: Math.floor(id / windows.length),
      windowId,
      incognito: windowId >= 8,
      active: id === windowId * 2,
      pinned: id % 41 === 0,
      lastAccessed: 100000 - id,
      url: 'https://site' + (page % 25) + '.test/page/' + page,
    });
  });
  const filter = createFilterState(['site1.test', 'site2.test', 'site3.test', 'page']);
  compare(
    'Dedup',
    size,
    () => {
      const count = countDuplicateGroups(tabs);
      const groups = getDuplicateGroups(tabs).filter(([first]) => filter.shouldProcess(first.url));
      return { count, groups };
    },
    () => {
      const all = getDuplicateGroups(tabs);
      return { count: all.length, groups: filterDuplicateGroups(all, filter.filters) };
    },
  );
  compare(
    'Manager',
    size,
    () => {
      const model = buildManagerModel(tabs);
      const { windowNames } = model.windowContext;
      const merge = mergeWindowChoices(buildWindowChoices(tabs, windows, windowNames));
      model.windowChoices = buildWindowChoices(tabs, windows, windowNames);
      return { model, merge };
    },
    () => {
      const model = buildManagerModel(tabs, { windows });
      return { model, merge: mergeWindowChoices(model.windowChoices) };
    },
  );
}
