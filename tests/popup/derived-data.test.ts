import assert from 'node:assert/strict';
import test from 'node:test';
import { filterDuplicateGroups, getDuplicateGroups } from '@core/duplicates';
import { createFilterState } from '@core/filters';
import { init as initDedup } from '@popup/features/dedup/panel';
import { init as initManager } from '@popup/features/manager/panel';
import { createTabSnapshot } from '@popup/state/live-tab-refresh';
import { renderGlobalStats } from '@popup/ui/stats';
import { mockDocument } from '../helpers/dom.ts';
import { installChrome, makeTab, required, type TestTab } from '../helpers/fixtures.ts';
import { snapshotOf } from '../helpers/snapshot.ts';

void test('only published reads group duplicates, once for Stats and every Dedup render', async (t) => {
  const get = mockDocument(t);
  installChrome(t, { storage: { local: { get: async (defaults) => defaults } } });
  const url = 'https://example.test/';
  // Duplicate grouping checks loading for every tab. Rendering keys only read the first copy.
  let checks = 0;
  const copy = {
    ...makeTab({ id: 2, url }),
    get loading() {
      checks++;
      return false;
    },
  };
  const tabs = [makeTab({ id: 1, url }), copy];
  const discarded = Promise.withResolvers<TestTab[]>();
  let reads = 0;
  const snapshot = createTabSnapshot({
    readTabs: async () => (++reads === 1 ? discarded.promise : tabs),
    readWindows: async () => [],
    onChange: renderGlobalStats,
  });
  t.after(() => snapshot.dispose());
  const render = initDedup(snapshot);
  const pending = snapshot.refresh();
  void snapshot.refresh();
  discarded.resolve(tabs);
  await pending;
  assert.equal(checks, 1);
  assert.equal(get('gDupCount').textContent, '1');
  const groups = required(snapshot.current).duplicateGroups;
  render();
  get('dedupDomainInput').value = 'elsewhere.test';
  get('dedupAddDomainBtn').click();
  render();
  assert.equal(get('dupList').querySelector('.dedup-group'), null);
  assert.equal(get('gDupCount').textContent, '1');
  assert.equal(required(snapshot.current).duplicateGroups, groups);
  assert.equal(checks, 1);
  copy.url = 'https://other.test/';
  await snapshot.refresh();
  assert.equal(checks, 2);
  assert.equal(get('gDupCount').textContent, '0');
  assert.notEqual(required(snapshot.current).duplicateGroups, groups);
});

void test('Dedup compiles the current tokens once per filtered pass regardless of group count', () => {
  const groups = getDuplicateGroups(
    Array.from({ length: 200 }, (_, id) => makeTab({ id, url: 'https://site.test/' + Math.floor(id / 2) })),
  );
  assert.equal(groups.length, 100);
  let passes = 0;
  const tokens = ['site.test'];
  const iterator = tokens[Symbol.iterator].bind(tokens);
  tokens[Symbol.iterator] = () => {
    passes++;
    return iterator();
  };
  assert.deepEqual(filterDuplicateGroups(groups, tokens), groups);
  assert.equal(passes, 1);
  tokens.push('/23');
  assert.deepEqual(filterDuplicateGroups(groups, tokens), [groups[23]]);
  assert.equal(passes, 2);
  assert.equal(filterDuplicateGroups(groups, []), groups);
});

void test('Sort and Merge share a single pass over the available windows per Manager update', (t) => {
  const get = mockDocument(t);
  installChrome(t, {});
  let reads = 0;
  const windows = [1, 2].map((id) => ({
    id,
    incognito: false,
    get type() {
      reads++;
      return 'normal';
    },
  }));
  const tabs = windows.map(({ id }) => makeTab({ id, windowId: id, url: 'chrome://newtab/' }));
  const snapshot = snapshotOf(tabs, windows);
  const render = initManager(createFilterState(), snapshot);
  render();
  assert.equal(reads, 2);
  assert.equal(get('openMerge').hidden, false);
  assert.equal(get('sortTabs').hidden, false);
  snapshot.current.windows.pop();
  render();
  assert.equal(reads, 3);
  assert.equal(get('openMerge').hidden, true);
  assert.equal(get('sortTabs').hidden, false);
});
