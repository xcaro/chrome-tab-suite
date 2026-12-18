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
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true,
    args: ['--disable-extensions-except=' + root, '--load-extension=' + root],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 10000 });
    const origin = new URL(worker.url()).host;
    console.log(await worker.evaluate(() => navigator.userAgent));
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
    await view(() => {
      const doc = chrome.extension.getViews().find(win => win.document.getElementById('gDupCount')).document;
      doc.querySelector('[data-panel=settings]').click();
      const select = doc.getElementById('settingsUiMode');
      select.value = 'popup';
      select.dispatchEvent(new Event('change'));
    });
    await until(() => view(async () => (await chrome.action.getPopup({})).endsWith('/popup/app.html')), 'Popup mode was not applied');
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
    await view(() => chrome.extension.getViews({ type: 'popup' })[0].document.getElementById('sortTabs').click());
    await until(() => view(() => {
      const undo = chrome.extension.getViews({ type: 'popup' })[0].document.getElementById('undoTabSort');
      return !undo.hidden && !undo.disabled;
    }), 'Sort did not offer Undo');
    assert.deepEqual(await order(), [before[0], before[1], before[3], before[2]]);
    await view(() => chrome.extension.getViews({ type: 'popup' })[0].document.getElementById('undoTabSort').click());
    await until(async () => (await order()).join() === before.join(), 'Undo did not restore tab order');
    console.log('Sort and Undo restored the reviewed order');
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
          await new Promise(resolve => { globalThis.resumeCall = resolve; });
          return original(...args);
        };
      }, [api, method]);
    }
    async function closeDuringAction() {
      await until(() => worker.evaluate(() => Boolean(globalThis.resumeCall)), 'Worker never reached the held call');
      await view(() => chrome.extension.getViews({ type: 'popup' })[0]?.close());
      await until(async () => !(await views()).includes('POPUP'), 'Popup did not close');
      await worker.evaluate(() => {
        globalThis.resumeCall();
        delete globalThis.resumeCall;
      });
    }
    if (checkClose) await pauseNextCall('bookmarks', 'create');
    await view(() => {
      const doc = chrome.extension.getViews({ type: 'popup' })[0].document;
      doc.querySelector('[data-panel=vault]').click();
      doc.getElementById('vaultDomainInput').value = 'one.test';
      doc.getElementById('vaultAddDomainBtn').click();
      doc.getElementById('closeTabs').checked = true;
      doc.getElementById('saveBtn').click();
    });
    if (checkClose) await closeDuringAction();
    await until(() => copy.isClosed(), 'Vault did not close the saved copy');
    assert.ok(!other.isClosed());
    assert.equal(await view(async () => (await chrome.bookmarks.search({ url: 'https://one.test/' })).length), 1);
    console.log(checkClose ? 'Vault finished after popup closed' : 'Vault saved and closed one matching tab');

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
    if (checkClose) await closeDuringAction();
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
  } finally {
    await context.close();
  }
}

smoke().catch(error => { console.error(error); process.exitCode = 1; });
