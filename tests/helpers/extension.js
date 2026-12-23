import { mockDocument } from './dom.js';

export const settle = () => new Promise(resolve => setImmediate(resolve));
export const tab = (id, host, extra) => ({
  id, index: id - 1, windowId: 1, active: false, title: host, url: 'https://' + host + '/', ...extra,
});

function event() {
  const listeners = new Set();
  return {
    addListener(fn) { listeners.add(fn); },
    removeListener(fn) { listeners.delete(fn); },
    emit(...args) { return [...listeners].map(fn => fn(...args)); },
  };
}

export function extension(t, tabs, target = 'chrome') {
  const get = mockDocument(t);
  const timer = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (...args) => timer(...args).unref());
  const panels = ['closer', 'dedup', 'vault', 'recommendations', 'settings'];
  const nav = panels.map(name => {
    const button = get('nav-' + name);
    button.dataset.panel = name;
    return button;
  });
  const sections = panels.map(name => {
    const section = get('panel-' + name);
    section.id = 'panel-' + name;
    return section;
  });
  globalThis.document = Object.assign(new EventTarget(), document, {
    body: get('body'),
    querySelectorAll: selector => selector === '.panel' ? sections : nav,
  });
  globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => new EventTarget() });
  globalThis.Option = function (label, value) {
    return Object.assign(document.createElement('option'), { textContent: label, value });
  };
  get('settingsManagerView').options = [new Option('List', 'list'), new Option('Tree', 'tree')];
  get('settingsRecommendationsView').options = [new Option('Priority', 'priority'), new Option('Domain', 'domain')];
  get('progressFill').closest = () => null;
  const records = { local: {}, sync: {}, session: {} };
  const storage = { onChanged: event() };
  for (const [area, data] of Object.entries(records)) {
    storage[area] = {
      onChanged: event(),
      get: async keys => structuredClone(typeof keys === 'string'
        ? { [keys]: data[keys] }
        : Object.fromEntries(Object.entries(keys).map(([key, fallback]) => [key, data[key] ?? fallback]))),
      async set(values) {
        Object.assign(data, structuredClone(values));
        const changes = Object.fromEntries(Object.entries(values).map(([key, newValue]) => [key, { newValue }]));
        storage[area].onChanged.emit(changes);
        storage.onChanged.emit(changes, area);
      },
    };
  }
  const runtime = {
    id: 'test-extension',
    onMessage: event(), onInstalled: event(), onStartup: event(),
    sendMessage(message) {
      // Chrome runtime messaging serializes JSON and needs an explicit async response.
      const copy = target === 'firefox' ? structuredClone : value => JSON.parse(JSON.stringify(value));
      return new Promise((resolve, reject) => {
        const results = runtime.onMessage.emit(copy(message), { id: runtime.id }, value => resolve(copy(value)));
        if (!results.includes(true)) reject(new Error('No response to ' + message.type));
      });
    },
  };
  const removed = [];
  const saved = [];
  const live = new Map(tabs.map(item => [item.id, item]));
  const calls = { badges: [], popups: [], sidePanels: [] };
  const api = {
    runtime, storage,
    extension: { getViews: () => [window] },
    action: {
      setBadgeText: async ({ text }) => calls.badges.push(text),
      setBadgeBackgroundColor: async () => {},
      setPopup: async ({ popup }) => calls.popups.push(popup),
    },
    sidePanel: { setPanelBehavior: async opts => calls.sidePanels.push(opts.openPanelOnActionClick) },
    tabs: {
      onCreated: event(), onRemoved: event(), onReplaced: event(), onMoved: event(), onUpdated: event(),
      onAttached: event(), onDetached: event(), onActivated: event(),
      query: async ({ windowId }) => structuredClone([...live.values()].filter(item =>
        windowId === undefined || windowId === item.windowId)),
      get: async id => structuredClone(live.get(id)),
      remove: async ids => {
        removed.push(...ids);
        ids.forEach(id => live.delete(id));
      },
    },
    bookmarks: {
      onCreated: event(), onChanged: event(), onRemoved: event(),
      search: async ({ url }) => saved.filter(node => node.url === url),
      create: async node => ({ ...node, id: String(saved.push(node) + 1) }),
    },
    windows: {
      onCreated: event(), onRemoved: event(), onFocusChanged: event(),
      get: async id => ({ id, type: 'normal' }),
      getCurrent: async () => ({ id: 1, type: 'normal' }),
      getAll: async () => [...new Set([...live.values()].map(item => item.windowId))]
        .map(id => ({ id, type: 'normal' })),
    },
  };
  const key = target === 'firefox' ? 'browser' : 'chrome';
  if (target === 'firefox') {
    delete api.sidePanel;
    delete api.tabs.onReplaced;
    api.action.onClicked = event();
    api.sidebarAction = { toggle: async () => calls.sidePanels.push('toggle') };
  }
  globalThis[key] = api;
  t.after(() => { delete globalThis[key]; delete globalThis.window; delete globalThis.Option; });

  function filter(panel, value) {
    const input = get(panel + 'DomainInput');
    input.focus = () => {};
    input.value = value;
    get(panel + 'AddDomainBtn').click();
  }
  return { api, get, filter, records, live, removed, saved, calls };
}
