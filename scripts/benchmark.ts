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
