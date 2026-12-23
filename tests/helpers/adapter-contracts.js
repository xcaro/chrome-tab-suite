import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { extension, settle, tab } from './extension.js';
import { createFilterState } from '@core/filters';

export function fixture(t, target, ...pages) {
  const fields = target === 'firefox' ? { cookieStoreId: 'firefox-default' } : {};
  const data = pages.map(page => ({ active: false, incognito: false, pinned: false, ...fields, ...page }));
  return extension(t, data, target);
}

// Node isolates each adapter in its own test file, as each browser has its own background.
export function checkAdapter(target) {
  test(target + ' A1 validates tab identity for single and partial moves', async t => {
    const { api, live } = fixture(t, target, tab(7, 'move.test'), tab(8, 'other.test'));
    const { RuntimeService, TabsService } = await import('@platform');
    assert.equal(RuntimeService.browserName.toLowerCase(), target);
    const seven = { ...live.get(7), index: 2 };
    const eight = live.get(8);
    for (const result of [seven, [seven], [], [eight]]) {
      api.tabs.move = async () => result;
      const moved = TabsService.moveOneWithinWindow(7, 2);
      if (result === seven || result[0] === seven) assert.equal((await moved).id, 7);
      else await assert.rejects(moved, /did not move/);
    }
    api.tabs.move = async () => [seven, seven, { ...eight, id: 9 }];
    assert.deepEqual((await TabsService.moveWithinWindow([7, 8], -1)).map(tab => tab.id), [7]);
  });

  test(target + ' background events and changes to Auto Dedup settings', async t => {
    const { api, calls, records, live, removed } = fixture(t, target, tab(1, 'a.test'));
    delete api.tabs.onReplaced;
    await import('@background/index');

    await t.test('A2 updates the snapshot, badge and session order without replacement events', async t => {
      const { createTabSnapshot } = await import('@popup/state/live-tab-refresh');
      const { getTabOpeningOrder } = await import('@platform');
      const snapshot = createTabSnapshot({ debounceMs: 0 });
      t.after(() => snapshot.dispose());
      await snapshot.start();
      const page = { ...live.get(1), id: 2 };
      live.set(2, page);
      api.tabs.onCreated.emit(page);
      assert.deepEqual(await getTabOpeningOrder(), { 2: 1 });
      assert.equal(records.session.tabSortOpenedOrder.last, 1);
      await delay(350);
      assert.equal(snapshot.current.tabs.length, 2);
      assert.equal(calls.badges.at(-1), '1');
      page.url = 'https://other.test/';
      api.tabs.onUpdated.emit(2, { status: 'complete', url: page.url }, page);
      await delay(25);
      assert.equal(snapshot.current.tabs[1].url, page.url);
      live.delete(2);
      api.tabs.onRemoved.emit(2);
      assert.deepEqual(await getTabOpeningOrder(), {});
      await delay(350);
      assert.equal(snapshot.current.tabs.length, 1);
      assert.equal(calls.badges.at(-1), '');
      if (target === 'firefox') {
        assert.equal(api.sidePanel, undefined);
        api.action.onClicked.emit();
        assert.deepEqual(calls.sidePanels, ['toggle']);
      }
    });

    await t.test('A3 only removes a stable duplicate within the same known browsing context', async () => {
      const base = { ...live.get(1), url: 'https://account.test/' };
      live.set(1, { ...base, active: true });
      live.set(2, { ...base, id: 2, index: 1 });
      await api.storage.local.set({ autoDetect: true });
      const first = live.get(1);
      const second = live.get(2);
      const update = () => Promise.all(api.tabs.onUpdated.emit(2, { status: 'complete' }, second));
      second.incognito = true;
      await update();
      second.incognito = false;
      if (target === 'firefox') {
        first.cookieStoreId = 'firefox-container-1';
        for (const store of ['firefox-container-2', undefined, '']) {
          second.cookieStoreId = store;
          await update();
        }
        second.cookieStoreId = first.cookieStoreId;
        second.status = 'loading';
        await update();
        second.status = 'complete';
      }
      assert.deepEqual(removed, []);
      await update();
      assert.deepEqual(removed, [2]);
    });
  });

  test(target + ' A4 never closes after failed bookmarking or navigation', async t => {
    const { api, live, saved, removed } = fixture(t, target, tab(1, 'one.test'), tab(2, 'two.test'));
    const { saveVault } = await import('@application/save-vault');
    const run = () => saveVault({ filterState: createFilterState(['one.test', 'two.test']),
      folderName: 'Test', closeTabs: true });
    const create = api.bookmarks.create;
    api.bookmarks.create = async () => { throw new Error('Folder failed'); };
    assert.equal((await run()).savedCount, 0);
    api.bookmarks.create = async node => {
      if (node.url === live.get(2).url) throw new Error('Write failed');
      if (node.url) live.get(1).url += 'changed';
      return create(node);
    };
    const result = await run();
    assert.equal(saved[0].parentId, target === 'firefox' ? 'toolbar_____' : '1');
    assert.equal(result.savedCount, 1);
    assert.equal(result.saveFailed, 1);
    assert.deepEqual(removed, []);
  });

  test(target + ' A5 snapshots filters and isolates progress from a closed view', async t => {
    const { api, saved } = fixture(t, target, tab(1, 'a.test'), tab(2, 'b.test'));
    const { registerTabActions } = await import('@background/features/tab-actions');
    const { saveVault } = await import('@popup/commands');
    registerTabActions();
    const gate = Promise.withResolvers();
    const create = api.bookmarks.create;
    api.bookmarks.create = async node => {
      if (node.title === 'First') await gate.promise;
      return create(node);
    };
    const filterState = createFilterState(['a.test']);
    const old = [];
    const current = [];
    const save = (folderName, progress) => saveVault({
      folderName, filterState, onProgress: value => progress.push(value),
    });
    const event = api.runtime.onMessage;
    const add = event.addListener;
    let progressListener;
    event.addListener = fn => { progressListener = fn; add(fn); };
    const first = save('First', old);
    filterState.clear();
    filterState.add('b.test');
    await settle();
    event.removeListener(progressListener);
    const second = save('Second', current);
    gate.resolve();
    assert.deepEqual((await Promise.all([first, second])).map(result => result.savedCount), [1, 1]);
    assert.deepEqual(old, []);
    assert.deepEqual(current, [95, 100]);
    assert.deepEqual(saved.filter(node => node.url).map(node => node.url).sort(), ['https://a.test/', 'https://b.test/']);
  });
}
