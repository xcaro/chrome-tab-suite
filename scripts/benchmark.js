// Repeatable Manager workload. Measure outstanding API calls separately from JS time.
import assert from 'node:assert/strict';
import { createFilterState } from '../core/filters.js';
import { init } from '../popup/panels/manager.js';
import { createBookmarkCache } from '../popup/usecases/bookmark-cache.js';
import { mockDocument } from '../tests/helpers/dom.js';

async function measure(size) {
  const get = mockDocument({ after() {} });
  const tabs = Array.from({ length: size }, (_, id) => ({
    id, index: id, windowId: 1, url: 'https://site.test/' + id,
  }));
  let total = 0;
  let active = 0;
  let peak = 0;
  globalThis.chrome = { bookmarks: { async search() {
    total++;
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    return [];
  } } };
  const bookmarks = createBookmarkCache();
  const render = init(createFilterState(), { current: { tabs, windows: [] }, bookmarks });
  const start = performance.now();
  render();
  const cold = performance.now() - start;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(total, size);
  assert.equal(active, 0);
  assert.equal(get('closerList').querySelectorAll('.manager-header').length, 1);
  const before = document.created;
  const warmStart = performance.now();
  render();
  const warm = performance.now() - warmStart;
  assert.equal(document.created, before);
  assert.equal(total, size);
  return { cold, warm, peak, warmCalls: total - size };
}

for (const size of [100, 500, 1000]) {
  await measure(size);
  const runs = [];
  for (let i = 0; i < 11; i++) runs.push(await measure(size));
  const median = key => runs.map(run => run[key]).sort((a, b) => a - b)[5].toFixed(2);
  console.log(size, 'tabs | median JS render (ms)', median('cold'), 'cold,', median('warm'), 'warm',
    '| peak bookmark calls', runs[0].peak, '| extra warm calls', runs[0].warmCalls);
}
