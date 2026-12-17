// Optional integration check. Only ever launch an isolated Chrome for Testing profile.
const assert = require('node:assert/strict');
const path = require('node:path');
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

async function smoke() {
  const root = path.resolve(process.argv[2] || '.');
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
      doc.querySelector('[data-panel=settings]').click();
      const select = doc.getElementById('settingsUiMode');
      select.value = 'popup';
      select.dispatchEvent(new Event('change'));
    });
    await until(() => view(async () => (await chrome.action.getPopup({})).endsWith('/popup/app.html')), 'Popup mode was not applied');
    await view(() => chrome.action.openPopup());
    await until(async () => (await views()).includes('POPUP'), 'Popup did not open');
    await until(() => view(() => chrome.extension.getViews({ type: 'popup' }).some(win =>
      win.document.getElementById('gTabsOpen')?.textContent === '4')), 'Popup stats did not refresh');
    console.log('Popup', await views());
    await view(() => {
      const doc = chrome.extension.getViews({ type: 'popup' })[0].document;
      doc.querySelector('[data-panel=dedup]').click();
      doc.getElementById('btnDedupeClose').click();
    });
    await until(() => first.isClosed(), 'Dedup did not close the older tab');
    assert.ok(!copy.isClosed() && !other.isClosed());
    console.log('Dedup kept the newest copy');
  } finally {
    await context.close();
  }
}

smoke().catch(error => { console.error(error); process.exitCode = 1; });
