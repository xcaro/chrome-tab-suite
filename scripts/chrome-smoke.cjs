// Optional integration check. Only ever launch an isolated Chrome for Testing profile.
const assert = require('node:assert/strict');
const path = require('node:path');
const { existsSync } = require('node:fs');
const { chromium } = require('playwright-core');
const { setTimeout: wait } = require('node:timers/promises');

async function until(check, message) {
  for (let i = 0; i < 100; i++) {
    const result = await check();
    if (result) return result;
    await wait(50);
  }
  throw new Error(message);
}

async function benchmark(driver, root) {
  // Also allow comparisons against earlier checkouts that load source modules.
  const modulePath = [
    'dist/application/bookmark-cache.js', 'application/bookmark-cache.js', 'popup/usecases/bookmark-cache.js',
  ].find(file => existsSync(path.join(root, file)));
  if (!modulePath) throw new Error('No bookmark cache module found for the benchmark');
  const rows = await driver.evaluate(async modulePath => {
    const { createBookmarkCache } = await import(chrome.runtime.getURL(modulePath));
    const pages = Array.from({ length: 1000 }, (_, i) => ({ url: 'https://benchmark.test/' + i }));
    for (let i = 0; i < pages.length; i += 10) {
      await chrome.bookmarks.create({ title: 'Page ' + i, url: pages[i].url });
    }
    const search = chrome.bookmarks.search;
    let active = 0;
    let peak = 0;
    let calls = 0;
    chrome.bookmarks.search = async options => {
      calls++;
      peak = Math.max(peak, ++active);
      try { return await search(options); } finally { active--; }
    };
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
        if (matches.some((match, index) => match !== (index % 10 === 0))) throw Error('Incorrect bookmark hit');
        await Promise.all(tabs.map(cache.has));
        if (calls !== size) throw Error('Unexpected bookmark lookup count ' + calls);
      }
      rows.push({ size, peak, medianMs: timings.sort((a, b) => a - b)[3].toFixed(2) });
    }
    return rows;
  }, modulePath);
  console.table(rows);
}

async function smoke() {
  const root = path.resolve(process.argv.slice(2).find(arg => !arg.startsWith('--')) || '.');
  const headed = process.argv.includes('--headed');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: !headed,
    args: ['--disable-extensions-except=' + root, '--load-extension=' + root],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 10000 });
    const origin = new URL(worker.url()).host;
    console.log(context.browser().version(), await worker.evaluate(() => navigator.userAgent));
    await context.route('https://*.test/**', route => route.fulfill({
      contentType: 'text/html', body: '<title>Smoke test</title>',
    }));
    const driver = context.pages()[0];
    await driver.goto('chrome-extension://' + origin + '/popup/inactive.html');
    if (process.argv.includes('--benchmark')) {
      await benchmark(driver, root);
      return;
    }
    async function makeTab(url) {
      const page = await context.newPage();
      await page.goto(url);
      return page;
    }
    const first = await makeTab('https://one.test/');
    const other = await makeTab('https://two.test/');
    const copy = await makeTab('https://one.test/');
    await driver.bringToFront();
    const views = () => driver.evaluate(() => chrome.runtime.getContexts({}).then(items =>
      items.map(item => item.contextType)));
    async function view(fn) {
      return driver.evaluate(fn);
    }
    await view(async () => chrome.sidePanel.open({ windowId: (await chrome.windows.getCurrent()).id }));
    await until(async () => (await views()).includes('SIDE_PANEL'), 'Side panel did not open');
    await until(() => view(() => chrome.extension.getViews().some(win =>
      win.document.getElementById('gDupCount')?.textContent === '1')), 'Side panel did not load duplicates');
    console.log('Side panel', await views());
    await view(() => {
      const doc = chrome.extension.getViews().find(win => win.document.getElementById('gDupCount')).document;
      doc.getElementById('closerDomainInput').value = 'one.test';
      doc.getElementById('closerAddDomainBtn').click();
      const closeAll = doc.getElementById('btnCloserCloseAll');
      closeAll.focus();
      if (doc.activeElement !== closeAll) throw Error('Cannot focus Close all');
      closeAll.click();
      const dialog = doc.getElementById('closeTabsConfirm');
      const cancel = dialog.querySelector('[value=cancel]');
      if (!dialog.open || doc.activeElement !== cancel) throw Error('Close all should focus Cancel');
      cancel.click();
    });
    await until(() => view(() => chrome.extension.getViews().some(win =>
      win.document.getElementById('btnCloserCloseAll')?.disabled === false)), 'Cancel did not unlock Close all');
    assert.ok(await view(() => chrome.extension.getViews().some(win =>
      win.document.activeElement?.id === 'btnCloserCloseAll')), 'Cancel did not restore focus to Close all');
    assert.ok(!first.isClosed() && !copy.isClosed());

    // Displacing A must leave it inactive until focus returns, without closing B.
    const windowA = await view(async () => (await chrome.windows.getCurrent()).id);
    const windowB = await view(async () => (await chrome.windows.create({ url: 'about:blank' })).id);
    // getContexts() can return windowId -1 for a panel. Ask each view for its owner.
    const panels = () => view(() => Promise.all(chrome.extension.getViews().filter(win => win !== window)
      .map(async win => [(await win.chrome.windows.getCurrent()).id, win.location.pathname])));
    await driver.evaluate(id => chrome.sidePanel.open({ windowId: id }), windowB);
    await until(async () => {
      const active = new Map(await panels());
      // Headless Chrome can report both windows focused, immediately closing A.
      return active.get(windowB) === '/popup/app.html' &&
        (active.get(windowA) === '/popup/inactive.html' || (!headed && !active.has(windowA)));
    }, 'Opening B did not displace panel A');
    await driver.evaluate(id => chrome.windows.update(id, { focused: true }), windowA);
    await until(async () => !(new Map(await panels())).has(windowA), 'Inactive panel A did not close on focus');
    assert.deepEqual(await panels(), [[windowB, '/popup/app.html']]);
    await driver.evaluate(id => chrome.windows.remove(id), windowB);
    await driver.evaluate(id => chrome.sidePanel.open({ windowId: id }), windowA);
    await until(() => view(() => chrome.extension.getViews().some(win =>
      win.document.getElementById('gDupCount')?.textContent === '1')), 'Panel A did not reopen');
    console.log('Switching windows dismissed the displaced panel and preserved the new panel');

    await view(() => {
      const doc = chrome.extension.getViews().find(win => win.document.getElementById('gDupCount')).document;
      doc.querySelector('[data-panel=settings]').click();
      const select = doc.getElementById('settingsUiMode');
      select.value = 'popup';
      select.dispatchEvent(new Event('change'));
    });
    await until(() => view(async () => (await chrome.action.getPopup({})).endsWith('/popup/app.html')), 'Popup mode was not applied');
    assert.equal(await view(async () => (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick), false);
    async function openPopup() {
      if (!(await views()).includes('POPUP')) await view(() => chrome.action.openPopup());
      await until(async () => (await views()).includes('POPUP'), 'Popup did not open');
      await until(() => view(async () => {
        const count = (await chrome.tabs.query({})).length;
        return chrome.extension.getViews({ type: 'popup' }).some(win =>
          Number(win.document.getElementById('gTabsOpen')?.textContent) === count);
      }), 'Popup stats did not refresh');
    }
    await openPopup();
    console.log('Popup', await views());
    const order = () => view(async () => (await chrome.tabs.query({})).map(tab => tab.id));
    const before = await order();
    async function sort() {
      await view(() => chrome.extension.getViews({ type: 'popup' })[0].document.getElementById('sortTabs').click());
      await until(() => view(() => {
        const undo = chrome.extension.getViews({ type: 'popup' })[0].document.getElementById('undoTabSort');
        return !undo.hidden && !undo.disabled;
      }), 'Sort did not offer Undo');
    }
    await sort();
    assert.deepEqual(await order(), [before[0], before[1], before[3], before[2]]);
    await view(() => chrome.extension.getViews({ type: 'popup' })[0].document.getElementById('undoTabSort').click());
    await until(async () => (await order()).join() === before.join(), 'Undo did not restore tab order');
    await until(() => view(() => !chrome.extension.getViews({ type: 'popup' })[0].document
      .getElementById('sortTabs').disabled), 'Sort remained disabled after Undo');
    await sort();
    const extra = await view(async () => (await chrome.tabs.create({ url: 'about:blank', active: false })).id);
    const changed = await order();
    await view(() => chrome.extension.getViews({ type: 'popup' })[0].document.getElementById('undoTabSort').click());
    await until(() => view(() => chrome.extension.getViews({ type: 'popup' })[0].document
      .getElementById('tabSortStatus').textContent.includes('Undo is unavailable')), 'Undo accepted a changed strip');
    assert.deepEqual(await order(), changed);
    await driver.evaluate(id => chrome.tabs.remove(id), extra);
    console.log('Sort and Undo restored the reviewed order and refused a changed strip');

    const edge = await view(async () => {
      const tabs = (await chrome.tabs.query({})).filter(tab => tab.url === 'https://one.test/')
        .map(({ id, windowId, url, incognito }) => ({ id, windowId, url, incognito }));
      return chrome.runtime.sendMessage({ type: 'move-to-edge', tabs, windowId: tabs[0].windowId, edge: 'right' });
    });
    assert.deepEqual(edge.result, { moved: 2, skipped: 0, failed: 0 });
    assert.deepEqual(await order(), [before[0], before[2], before[1], before[3]]);
    await view(() => {
      const doc = chrome.extension.getViews({ type: 'popup' })[0].document;
      doc.querySelector('[data-panel=dedup]').click();
      doc.getElementById('btnDedupeClose').click();
      if (!doc.getElementById('closeTabsConfirm').open) throw Error('Dedup did not ask for confirmation');
      doc.getElementById('closeTabsAction').click();
    });
    await until(() => first.isClosed(), 'Dedup did not close the older tab');
    assert.ok(!copy.isClosed() && !other.isClosed());
    console.log('Dedup kept the newest copy');

    // Pause one API call in the test worker until the originating popup is gone.
    const checkClose = process.argv.includes('--check-close');
    async function pauseNextCall(api, method) {
      await worker.evaluate(([api, method]) => {
        const original = chrome[api][method];
        chrome[api][method] = async (...args) => {
          chrome[api][method] = original;
          await new Promise(resolve => { (globalThis.heldCalls ??= []).push(resolve); });
          return original(...args);
        };
      }, [api, method]);
    }
    const waitForCalls = count => until(() => worker.evaluate(n => globalThis.heldCalls?.length === n, count),
      'Worker never reached the held call');
    const resume = () => worker.evaluate(() => { globalThis.heldCalls.shift()(); });
    async function closeDuringAction() {
      await waitForCalls(1);
      await view(() => chrome.extension.getViews({ type: 'popup' })[0]?.close());
      await until(async () => !(await views()).includes('POPUP'), 'Popup did not close');
    }
    async function startSave(domain, closeTabs) {
      if (checkClose) await pauseNextCall('bookmarks', 'create');
      await driver.evaluate(([domain, closeTabs]) => {
        const doc = chrome.extension.getViews({ type: 'popup' })[0].document;
        doc.querySelector('[data-panel=vault]').click();
        doc.getElementById('vaultDomainInput').value = domain;
        doc.getElementById('vaultAddDomainBtn').click();
        doc.getElementById('closeTabs').checked = closeTabs;
        doc.getElementById('saveBtn').click();
      }, [domain, closeTabs]);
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
    assert.equal(await view(async () => (await chrome.bookmarks.search({ url: 'https://one.test/' })).length), 1);
    if (checkClose) {
      await openPopup(); // Wait for the new popup's tab count to reflect the first closure.
      assert.equal(await view(() => chrome.extension.getViews({ type: 'popup' })[0].document
        .getElementById('progressFill').style.width), '10%');
      await resume();
      await until(() => view(() => !chrome.extension.getViews({ type: 'popup' })[0].document
        .getElementById('saveBtn').disabled), 'Second save did not finish');
      assert.equal(await view(async () => (await chrome.bookmarks.search({ url: 'https://two.test/' })).length), 1);
      assert.ok(!other.isClosed());
    }
    console.log(checkClose ? 'Vault finished after popup closed without changing the next save’s progress' : 'Vault saved and closed one matching tab');

    await makeTab('https://two.test/more');
    await driver.bringToFront();
    await openPopup();
    if (checkClose) await pauseNextCall('tabs', 'move');
    await view(() => {
      const doc = chrome.extension.getViews({ type: 'popup' })[0].document;
      doc.querySelector('[data-panel=closer]').click();
      doc.getElementById('closerDomainInput').value = 'two.test';
      doc.getElementById('closerAddDomainBtn').click();
      doc.getElementById('btnNewWindow').click();
      doc.getElementById('moveWindowConfirm').close('move');
    });
    if (checkClose) {
      await closeDuringAction();
      await resume();
    }
    await until(() => view(async () => {
      const tabs = await chrome.tabs.query({});
      const moved = tabs.filter(tab => tab.url?.startsWith('https://two.test/'));
      const driverTab = await chrome.tabs.getCurrent();
      return moved.length === 2 && moved[0].windowId === moved[1].windowId &&
        moved[0].windowId !== driverTab.windowId;
    }), 'Move did not create a window containing the two matching tabs');
    await driver.bringToFront();
    await openPopup();
    await view(() => {
      const doc = chrome.extension.getViews({ type: 'popup' })[0].document;
      doc.querySelector('[data-panel=closer]').click();
      doc.getElementById('closerDomainTags').querySelector('.tag-remove')?.click();
      doc.getElementById('openMerge').click();
    });
    await until(() => view(() => chrome.extension.getViews({ type: 'popup' })[0].document
      .getElementById('mergeDialog').open), 'Merge preview did not open');
    await view(() => chrome.extension.getViews({ type: 'popup' })[0].document.getElementById('mergeSubmit').click());
    await until(() => view(async () => (await chrome.windows.getAll()).length === 1), 'Merge did not finish');
    assert.equal((await order()).length, 3);
    console.log(checkClose ? 'Move finished after popup closed, then Merge succeeded' : 'Manager moved and merged both selected tabs');

    // Move a reviewed tab away while the Merge confirmation is still open.
    const { pinned, leaving } = await view(async () => {
      const source = await chrome.windows.create({ url: 'about:blank', focused: false });
      const pinned = source.tabs[0].id;
      await chrome.tabs.update(pinned, { pinned: true });
      const leaving = await chrome.tabs.create({ windowId: source.id, url: 'about:blank' });
      return { pinned, leaving: leaving.id };
    });
    await driver.bringToFront();
    await openPopup();
    await until(() => view(() => !chrome.extension.getViews({ type: 'popup' })[0].document
      .getElementById('openMerge').hidden), 'Second merge unavailable');
    await view(() => chrome.extension.getViews({ type: 'popup' })[0].document.getElementById('openMerge').click());
    await until(() => view(() => chrome.extension.getViews({ type: 'popup' })[0].document
      .getElementById('mergeDialog').open), 'Second preview did not open');
    const outside = await driver.evaluate(async id => {
      const doc = chrome.extension.getViews({ type: 'popup' })[0].document;
      const submit = doc.getElementById('mergeSubmit');
      if (submit.textContent !== 'Move 2 tabs') throw Error('Unexpected preview: ' + submit.textContent);
      const win = await chrome.windows.create({ tabId: id, focused: false });
      submit.click();
      return win.id;
    }, leaving);
    await until(() => driver.evaluate(async ([id, target]) => {
      const tab = await chrome.tabs.get(id);
      return tab.windowId === target && tab.pinned;
    }, [pinned, windowA]), 'Merge lost the pinned tab');
    assert.equal(await driver.evaluate(async id => (await chrome.tabs.get(id)).windowId, leaving), outside);
    console.log('Merge skipped a departed tab and preserved the pin of the remaining tab');
  } finally {
    await context.close();
  }
}

smoke().catch(error => { console.error(error); process.exitCode = 1; });
