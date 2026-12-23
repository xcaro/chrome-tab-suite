import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium, type Page } from 'playwright-core';
import type { PopupElements } from '@popup/ui/element-types';
import type { MoveResult } from '@core/types';

// Optional integration check. Only ever launch an isolated Chrome for Testing profile.

declare global {
  interface Window {
    ui: {
      popup(): Document;
      byId<K extends keyof PopupElements>(id: K, doc?: Document): PopupElements[K];
      panel(name: string, doc?: Document): void;
    };
  }
  var heldCalls: Array<() => void> | undefined;
}

type CacheModule = {
  createBookmarkCache(): { has(tab: { url: string }): Promise<boolean> };
};

async function until(check: () => boolean | Promise<boolean>, message: string) {
  for (let i = 0; i < 100; i++) {
    const result = await check();
    if (result) return result;
    await wait(50);
  }
  throw new Error(message);
}

async function benchmark(driver: Page, root: string) {
  // Also allow comparisons against earlier checkouts that load source modules.
  const modulePath = [
    'dist/application/bookmark-cache.js',
    'application/bookmark-cache.js',
    'popup/usecases/bookmark-cache.js',
  ].find((file) => existsSync(path.join(root, file)));
  if (!modulePath) throw new Error('No bookmark cache module found for the benchmark');
  const rows = await driver.evaluate(async (modulePath) => {
    const cacheModule: unknown = await import(chrome.runtime.getURL(modulePath));
    if (
      !cacheModule ||
      typeof cacheModule !== 'object' ||
      !('createBookmarkCache' in cacheModule) ||
      typeof cacheModule.createBookmarkCache !== 'function'
    )
      throw Error('Missing bookmark cache export');
    const { createBookmarkCache } = cacheModule as CacheModule;
    const pages = Array.from({ length: 1000 }, (_, i) => ({ url: 'https://benchmark.test/' + i }));
    for (let i = 0; i < pages.length; i += 10) {
      const page = pages[i];
      if (!page) throw Error('Missing benchmark page');
      await chrome.bookmarks.create({ title: 'Page ' + i, url: page.url });
    }
    const search = chrome.bookmarks.search;
    let active = 0;
    let peak = 0;
    let calls = 0;
    const measuredSearch = async (options: Parameters<typeof search>[0]) => {
      calls++;
      peak = Math.max(peak, ++active);
      try {
        return await search(options);
      } finally {
        active--;
      }
    };
    Object.assign(chrome.bookmarks, { search: measuredSearch });
    const rows = [];
    for (const size of [100, 500, 1000]) {
      const tabs = pages.slice(0, size);
      const timings = [];
      peak = 0;
      for (let i = 0; i < 8; i++) {
        const cache = createBookmarkCache();
        calls = 0;
        const start = performance.now();
        const matches = await Promise.all(tabs.map(cache.has));
        if (i) timings.push(performance.now() - start);
        if (matches.some((match, index) => match !== (index % 10 === 0)))
          throw Error('Incorrect bookmark hit');
        await Promise.all(tabs.map(cache.has));
        if (calls !== size) throw Error('Unexpected bookmark lookup count ' + calls);
      }
      const median = timings.sort((a, b) => a - b)[3];
      if (median === undefined || peak !== 64) throw Error('Unexpected bookmark benchmark result');
      rows.push({ size, peak, extraWarmCalls: calls - size, medianMs: median.toFixed(2) });
    }
    return rows;
  }, modulePath);
  console.table(rows);
}

async function smoke() {
  const root = path.resolve(process.argv.slice(2).find((arg) => !arg.startsWith('--')) || '.');
  const headed = process.argv.includes('--headed');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: !headed,
    args: ['--disable-extensions-except=' + root, '--load-extension=' + root],
  });
  try {
    const worker =
      context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 10000 }));
    const origin = new URL(worker.url()).host;
    console.log(context.browser()?.version(), await worker.evaluate(() => navigator.userAgent));
    await context.route('https://*.test/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<title>Smoke test</title>',
      }),
    );
    const driver = context.pages()[0] ?? (await context.newPage());
    await driver.goto('chrome-extension://' + origin + '/popup/inactive.html');
    if (process.argv.includes('--benchmark')) {
      await benchmark(driver, root);
      return;
    }
    // Install helpers in the isolated driver page. Playwright callbacks run outside Node's scope.
    await driver.evaluate(() => {
      window.ui = {
        popup() {
          const popup = chrome.extension.getViews({ type: 'popup' })[0];
          if (!popup) throw Error('Missing popup');
          return popup.document;
        },
        byId<K extends keyof PopupElements>(id: K, doc = window.ui.popup()) {
          const control = doc.getElementById(id);
          if (!control) throw Error('Missing control ' + id);
          return control as PopupElements[K];
        },
        panel(name, doc = window.ui.popup()) {
          const button = doc.querySelector<HTMLButtonElement>('[data-panel="' + name + '"]');
          if (!button) throw Error('Missing panel ' + name);
          button.click();
        },
      };
    });
    async function makeTab(url: string) {
      const page = await context.newPage();
      await page.goto(url);
      return page;
    }
    const first = await makeTab('https://one.test/');
    const other = await makeTab('https://two.test/');
    const copy = await makeTab('https://one.test/');
    await driver.bringToFront();
    const views = () =>
      driver.evaluate(() =>
        chrome.runtime.getContexts({}).then((items) => items.map((item) => item.contextType)),
      );
    async function view<T>(fn: () => T | Promise<T>): Promise<T> {
      return driver.evaluate(fn);
    }
    await view(async () => {
      const windowId = (await chrome.windows.getCurrent()).id;
      if (windowId === undefined) throw Error('No current window');
      await chrome.sidePanel.open({ windowId });
    });
    await until(async () => (await views()).includes('SIDE_PANEL'), 'Side panel did not open');
    await until(
      () =>
        view(() =>
          chrome.extension
            .getViews()
            .some((win) => win.document.getElementById('gDupCount')?.textContent === '1'),
        ),
      'Side panel did not load duplicates',
    );
    console.log('Side panel', await views());
    await view(() => {
      const doc = chrome.extension
        .getViews()
        .find((win) => win.document.getElementById('gDupCount'))?.document;
      if (!doc) throw Error('Missing side panel');
      window.ui.byId('closerDomainInput', doc).value = 'one.test';
      window.ui.byId('closerAddDomainBtn', doc).click();
      const closeAll = window.ui.byId('btnCloserCloseAll', doc);
      closeAll.focus();
      if (doc.activeElement !== closeAll) throw Error('Cannot focus Close all');
      closeAll.click();
      const dialog = window.ui.byId('closeTabsConfirm', doc);
      const cancel = dialog.querySelector<HTMLButtonElement>('[value=cancel]');
      if (!cancel || !dialog.open || doc.activeElement !== cancel)
        throw Error('Close all should focus Cancel');
      cancel.click();
    });
    await until(
      () =>
        view(() =>
          chrome.extension
            .getViews()
            .some(
              (win) =>
                win.document.querySelector<HTMLButtonElement>('#btnCloserCloseAll')?.disabled === false,
            ),
        ),
      'Cancel did not unlock Close all',
    );
    assert.ok(
      await view(() =>
        chrome.extension.getViews().some((win) => win.document.activeElement?.id === 'btnCloserCloseAll'),
      ),
      'Cancel did not restore focus to Close all',
    );
    assert.ok(!first.isClosed() && !copy.isClosed());

    // Displacing A must leave it inactive until focus returns, without closing B.
    const windowA = await view(async () => (await chrome.windows.getCurrent()).id);
    const windowB = await view(async () => (await chrome.windows.create({ url: 'about:blank' }))?.id);
    assert.ok(windowA !== undefined && windowB !== undefined);
    // getContexts() can return windowId -1 for a panel. Ask each view for its owner.
    const panels = () =>
      view(() =>
        Promise.all(
          chrome.extension
            .getViews()
            .filter((win) => win !== window)
            .map(
              async (win) =>
                [
                  (await (win as Window & { chrome: typeof chrome }).chrome.windows.getCurrent()).id,
                  win.location.pathname,
                ] as const,
            ),
        ),
      );
    await driver.evaluate((id) => chrome.sidePanel.open({ windowId: id }), windowB);
    await until(async () => {
      const active = new Map(await panels());
      // Headless Chrome can report both windows focused, immediately closing A.
      return (
        active.get(windowB) === '/popup/app.html' &&
        (active.get(windowA) === '/popup/inactive.html' || (!headed && !active.has(windowA)))
      );
    }, 'Opening B did not displace panel A');
    await driver.evaluate((id) => chrome.windows.update(id, { focused: true }), windowA);
    await until(async () => !new Map(await panels()).has(windowA), 'Inactive panel A did not close on focus');
    assert.deepEqual(await panels(), [[windowB, '/popup/app.html']]);
    await driver.evaluate((id) => chrome.windows.remove(id), windowB);
    await driver.evaluate((id) => chrome.sidePanel.open({ windowId: id }), windowA);
    await until(
      () =>
        view(() =>
          chrome.extension
            .getViews()
            .some((win) => win.document.getElementById('gDupCount')?.textContent === '1'),
        ),
      'Panel A did not reopen',
    );
    console.log('Switching windows dismissed the displaced panel and preserved the new panel');

    await view(() => {
      const doc = chrome.extension
        .getViews()
        .find((win) => win.document.getElementById('gDupCount'))?.document;
      if (!doc) throw Error('Missing side panel');
      window.ui.panel('settings', doc);
      const select = window.ui.byId('settingsUiMode', doc);
      select.value = 'popup';
      select.dispatchEvent(new Event('change'));
    });
    await until(
      () => view(async () => (await chrome.action.getPopup({})).endsWith('/popup/app.html')),
      'Popup mode was not applied',
    );
    assert.equal(
      await view(async () => (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick),
      false,
    );
    async function openPopup() {
      if (!(await views()).includes('POPUP')) await view(() => chrome.action.openPopup());
      await until(async () => (await views()).includes('POPUP'), 'Popup did not open');
      await until(
        () =>
          view(async () => {
            const count = (await chrome.tabs.query({})).length;
            return chrome.extension
              .getViews({ type: 'popup' })
              .some((win) => Number(win.document.getElementById('gTabsOpen')?.textContent) === count);
          }),
        'Popup stats did not refresh',
      );
    }
    await openPopup();
    console.log('Popup', await views());
    const order = () => view(async () => (await chrome.tabs.query({})).map((tab) => tab.id));
    const before = await order();
    async function sort() {
      await view(() => window.ui.byId('sortTabs').click());
      await until(
        () =>
          view(() => {
            const undo = window.ui.byId('undoTabSort');
            return !undo.hidden && !undo.disabled;
          }),
        'Sort did not offer Undo',
      );
    }
    await sort();
    assert.deepEqual(await order(), [before[0], before[1], before[3], before[2]]);
    await view(() => window.ui.byId('undoTabSort').click());
    await until(async () => (await order()).join() === before.join(), 'Undo did not restore tab order');
    await until(() => view(() => !window.ui.byId('sortTabs').disabled), 'Sort remained disabled after Undo');
    await sort();
    const extra = await view(
      async () => (await chrome.tabs.create({ url: 'about:blank', active: false })).id,
    );
    const changed = await order();
    await view(() => window.ui.byId('undoTabSort').click());
    await until(
      () => view(() => window.ui.byId('tabSortStatus').textContent.includes('Undo is unavailable')),
      'Undo accepted a changed strip',
    );
    assert.deepEqual(await order(), changed);
    assert.ok(extra !== undefined);
    await driver.evaluate((id) => chrome.tabs.remove(id), extra);
    console.log('Sort and Undo restored the reviewed order and refused a changed strip');

    const edge = await view(async () => {
      const tabs = (await chrome.tabs.query({}))
        .filter((tab) => tab.url === 'https://one.test/')
        .map(({ id, windowId, url, incognito }) => ({ id, windowId, url, incognito }));
      const [first] = tabs;
      if (!first) throw Error('Missing edge tabs');
      const response: { result: MoveResult } = await chrome.runtime.sendMessage({
        type: 'move-to-edge',
        tabs,
        windowId: first.windowId,
        edge: 'right',
      });
      return response;
    });
    assert.deepEqual(edge.result, { moved: 2, skipped: 0, failed: 0 });
    assert.deepEqual(await order(), [before[0], before[2], before[1], before[3]]);
    await view(() => {
      const doc = window.ui.popup();
      window.ui.panel('dedup', doc);
      window.ui.byId('btnDedupeClose', doc).click();
      if (!window.ui.byId('closeTabsConfirm', doc).open) throw Error('Dedup did not ask for confirmation');
      window.ui.byId('closeTabsAction', doc).click();
    });
    await until(() => first.isClosed(), 'Dedup did not close the older tab');
    assert.ok(!copy.isClosed() && !other.isClosed());
    console.log('Dedup kept the newest copy');

    // Pause one API call in the test worker until the originating popup is gone.
    const checkClose = process.argv.includes('--check-close');
    async function pauseNextCall(api: 'bookmarks' | 'tabs') {
      await worker.evaluate((api) => {
        const owner = api === 'bookmarks' ? chrome.bookmarks : chrome.tabs;
        const method = api === 'bookmarks' ? 'create' : 'move';
        const original = api === 'bookmarks' ? chrome.bookmarks.create : chrome.tabs.move;
        const paused = async (...args: unknown[]): Promise<unknown> => {
          Reflect.set(owner, method, original);
          await new Promise<void>((resolve) => {
            (globalThis.heldCalls ??= []).push(resolve);
          });
          return Reflect.apply(original, owner, args);
        };
        Reflect.set(owner, method, paused);
      }, api);
    }
    const waitForCalls = (count: number) =>
      until(
        () => worker.evaluate((n) => globalThis.heldCalls?.length === n, count),
        'Worker never reached the held call',
      );
    const resume = () =>
      worker.evaluate(() => {
        const next = globalThis.heldCalls?.shift();
        if (!next) throw Error('No held worker call');
        next();
      });
    async function closeDuringAction() {
      await waitForCalls(1);
      await view(() => chrome.extension.getViews({ type: 'popup' })[0]?.close());
      await until(async () => !(await views()).includes('POPUP'), 'Popup did not close');
    }
    async function startSave(domain: string, closeTabs: boolean) {
      if (checkClose) await pauseNextCall('bookmarks');
      await driver.evaluate(
        ({ domain, closeTabs }) => {
          const doc = window.ui.popup();
          window.ui.panel('vault', doc);
          window.ui.byId('vaultDomainInput', doc).value = domain;
          window.ui.byId('vaultAddDomainBtn', doc).click();
          window.ui.byId('closeTabs', doc).checked = closeTabs;
          window.ui.byId('saveBtn', doc).click();
        },
        { domain, closeTabs },
      );
    }
    await startSave('one.test', true);
    if (checkClose) {
      await closeDuringAction();
      // A new popup must not consume progress from the request that outlived the old one.
      await openPopup();
      await startSave('two.test', false);
      await waitForCalls(2);
      await resume();
    }
    await until(() => copy.isClosed(), 'Vault did not close the saved copy');
    assert.ok(!other.isClosed());
    assert.equal(
      await view(async () => (await chrome.bookmarks.search({ url: 'https://one.test/' })).length),
      1,
    );
    if (checkClose) {
      await openPopup(); // Wait for the new popup's tab count to reflect the first closure.
      assert.equal(await view(() => window.ui.byId('progressFill').style.width), '10%');
      await resume();
      await until(() => view(() => !window.ui.byId('saveBtn').disabled), 'Second save did not finish');
      assert.equal(
        await view(async () => (await chrome.bookmarks.search({ url: 'https://two.test/' })).length),
        1,
      );
      assert.ok(!other.isClosed());
    }
    console.log(
      checkClose
        ? 'Vault finished after popup closed without changing the next save’s progress'
        : 'Vault saved and closed one matching tab',
    );

    await makeTab('https://two.test/more');
    await driver.bringToFront();
    await openPopup();
    if (checkClose) await pauseNextCall('tabs');
    await view(() => {
      const doc = window.ui.popup();
      window.ui.panel('closer', doc);
      window.ui.byId('closerDomainInput', doc).value = 'two.test';
      window.ui.byId('closerAddDomainBtn', doc).click();
      window.ui.byId('btnNewWindow', doc).click();
      window.ui.byId('moveWindowConfirm', doc).close('move');
    });
    if (checkClose) {
      await closeDuringAction();
      await resume();
    }
    await until(
      () =>
        view(async () => {
          const tabs = await chrome.tabs.query({});
          const moved = tabs.filter((tab) => tab.url?.startsWith('https://two.test/'));
          const driverTab = await chrome.tabs.getCurrent();
          const [first, second] = moved;
          return (
            !!driverTab &&
            !!first &&
            !!second &&
            moved.length === 2 &&
            first.windowId === second.windowId &&
            first.windowId !== driverTab.windowId
          );
        }),
      'Move did not create a window containing the two matching tabs',
    );
    await driver.bringToFront();
    await openPopup();
    await view(() => {
      const doc = window.ui.popup();
      window.ui.panel('closer', doc);
      window.ui.byId('closerDomainTags', doc).querySelector<HTMLButtonElement>('.tag-remove')?.click();
      window.ui.byId('openMerge', doc).click();
    });
    await until(() => view(() => window.ui.byId('mergeDialog').open), 'Merge preview did not open');
    await view(() => window.ui.byId('mergeSubmit').click());
    await until(() => view(async () => (await chrome.windows.getAll()).length === 1), 'Merge did not finish');
    assert.equal((await order()).length, 3);
    console.log(
      checkClose
        ? 'Move finished after popup closed, then Merge succeeded'
        : 'Manager moved and merged both selected tabs',
    );

    // Move a reviewed tab away while the Merge confirmation is still open.
    const { pinned, leaving } = await view(async () => {
      const source = await chrome.windows.create({ url: 'about:blank', focused: false });
      if (!source) throw Error('Missing new window');
      const pinned = source.tabs?.[0]?.id;
      if (pinned === undefined || source.id === undefined) throw Error('Missing merge source');
      await chrome.tabs.update(pinned, { pinned: true });
      const leaving = await chrome.tabs.create({ windowId: source.id, url: 'about:blank' });
      if (leaving.id === undefined) throw Error('Missing tab ID');
      return { pinned, leaving: leaving.id };
    });
    await driver.bringToFront();
    await openPopup();
    await until(() => view(() => !window.ui.byId('openMerge').hidden), 'Second merge unavailable');
    await view(() => window.ui.byId('openMerge').click());
    await until(() => view(() => window.ui.byId('mergeDialog').open), 'Second preview did not open');
    const outside = await driver.evaluate(async (id) => {
      const doc = window.ui.popup();
      const submit = window.ui.byId('mergeSubmit', doc);
      if (submit.textContent !== 'Move 2 tabs') throw Error('Unexpected preview: ' + submit.textContent);
      const win = await chrome.windows.create({ tabId: id, focused: false });
      if (win?.id === undefined) throw Error('Missing outside window');
      submit.click();
      return win.id;
    }, leaving);
    await until(
      () =>
        driver.evaluate(
          async ({ id, target }) => {
            const tab = await chrome.tabs.get(id);
            return tab.windowId === target && tab.pinned;
          },
          { id: pinned, target: windowA },
        ),
      'Merge lost the pinned tab',
    );
    assert.equal(await driver.evaluate(async (id) => (await chrome.tabs.get(id)).windowId, leaving), outside);
    console.log('Merge skipped a departed tab and preserved the pin of the remaining tab');
  } finally {
    await context.close();
  }
}

await smoke();
