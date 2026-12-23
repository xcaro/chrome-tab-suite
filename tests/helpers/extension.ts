import type { TestContext } from 'node:test';
import type { OpeningOrder, Tab, WindowInfo } from '@core/types';
import type { TabChanges } from '@platform/contracts';
import { mockDocument } from './dom.ts';
import {
  installGlobal,
  makeTab,
  mockEvent,
  type Bookmark,
  type Changes,
  type MoveOptions,
  type TestTab,
  type Values,
  type WindowOptions,
} from './fixtures.ts';

export const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
export const tab = (id: number, host: string, extra: Partial<TestTab> = {}) =>
  makeTab({
    id,
    title: host,
    url: 'https://' + host + '/',
    ...extra,
  });

type Target = 'chrome' | 'firefox';

function mockStorage() {
  const local: Values = {};
  const sync: Values = {};
  const session: Values & { tabSortOpenedOrder?: { last: number; tabs: OpeningOrder } } = {};
  const records = { local, sync, session };
  const onChanged = mockEvent<[Changes, string]>();
  function area(name: keyof typeof records) {
    const data = records[name];
    const changes = mockEvent<[Changes]>();
    return {
      onChanged: changes,
      get: async (keys: string | Values) =>
        structuredClone(
          typeof keys === 'string'
            ? { [keys]: data[keys] }
            : Object.fromEntries(Object.entries(keys).map(([key, fallback]) => [key, data[key] ?? fallback])),
        ),
      async set(values: Values) {
        Object.assign(data, structuredClone(values));
        const updates = Object.fromEntries(
          Object.entries(values).map(([key, newValue]) => [key, { newValue }]),
        );
        changes.emit(updates);
        onChanged.emit(updates, name);
      },
    };
  }
  return {
    records,
    storage: { local: area('local'), sync: area('sync'), session: area('session'), onChanged },
  };
}

function mockRuntime(target: Target) {
  const id = 'test-extension';
  const onMessage = mockEvent<[unknown, { id: string }, (reply: unknown) => void]>();
  return {
    id,
    onMessage,
    onInstalled: mockEvent<[{ reason: string }]>(),
    onStartup: mockEvent<[]>(),
    sendMessage(message: { type: string } & Values) {
      // Chrome serializes JSON and needs an explicit async response.
      const copy = (value: unknown): unknown =>
        target === 'firefox' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
      return new Promise<unknown>((resolve, reject) => {
        const results = onMessage.emit(copy(message), { id }, (value) => resolve(copy(value)));
        if (!results.includes(true)) reject(new Error('No response to ' + message.type));
      });
    },
  };
}

export function extension(t: TestContext, tabs: TestTab[], target: Target = 'chrome') {
  const get = mockDocument(t);
  const timer = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn: () => void, ms: number) => timer(fn, ms).unref());
  const panels = ['closer', 'dedup', 'vault', 'recommendations', 'settings'];
  const nav = panels.map((name) => {
    const button = get('nav-' + name);
    button.dataset.panel = name;
    return button;
  });
  const sections = panels.map((name) => {
    const section = get('panel-' + name);
    section.id = 'panel-' + name;
    return section;
  });
  Object.assign(get.doc, {
    querySelectorAll: (selector: string) => (selector === '.panel' ? sections : nav),
  });
  installGlobal(t, 'window', Object.assign(new EventTarget(), { matchMedia: () => new EventTarget() }));
  get('settingsManagerView').options = [new Option('List', 'list'), new Option('Tree', 'tree')];
  get('settingsRecommendationsView').options = [
    new Option('Priority', 'priority'),
    new Option('Domain', 'domain'),
  ];

  const { records, storage } = mockStorage();
  const removed: number[] = [];
  const saved: Bookmark[] = [];
  const live = new Map(tabs.map((item) => [item.id, item]));
  const calls: { badges: string[]; popups: string[]; sidePanels: (boolean | 'toggle')[] } = {
    badges: [],
    popups: [],
    sidePanels: [],
  };
  const replacements: { onReplaced?: ReturnType<typeof mockEvent<[number, number]>> } =
    target === 'chrome' ? { onReplaced: mockEvent() } : {};
  const api = {
    runtime: mockRuntime(target),
    storage,
    extension: { getViews: () => [window] },
    action: {
      setBadgeText: async ({ text }: { text: string }) => calls.badges.push(text),
      setBadgeBackgroundColor: async () => {},
      setPopup: async ({ popup }: { popup: string }) => calls.popups.push(popup),
      ...(target === 'firefox' && { onClicked: mockEvent<[]>() }),
    },
    ...(target === 'chrome'
      ? {
          sidePanel: {
            setPanelBehavior: async (opts: { openPanelOnActionClick: boolean }) =>
              calls.sidePanels.push(opts.openPanelOnActionClick),
          },
        }
      : { sidebarAction: { toggle: async () => calls.sidePanels.push('toggle') } }),
    tabs: {
      ...replacements,
      onCreated: mockEvent<[TestTab]>(),
      onRemoved: mockEvent<[number]>(),
      onMoved: mockEvent<[]>(),
      onUpdated: mockEvent<[number, TabChanges, TestTab]>(),
      onAttached: mockEvent<[]>(),
      onDetached: mockEvent<[]>(),
      onActivated: mockEvent<[]>(),
      query: async ({ windowId }: { windowId?: number; pinned?: boolean }): Promise<Partial<TestTab>[]> =>
        structuredClone(
          [...live.values()].filter((item) => windowId === undefined || windowId === item.windowId),
        ),
      get: async (id: number) => structuredClone(live.get(id)),
      remove: async (ids: number[]) => {
        removed.push(...ids);
        ids.forEach((id) => live.delete(id));
      },
      async move(_ids: number | number[], _options: MoveOptions): Promise<unknown> {
        throw Error('Unexpected tab move');
      },
      async update(_id: number, _change: Partial<Tab>): Promise<unknown> {
        throw Error('Unexpected tab update');
      },
    },
    bookmarks: {
      onCreated: mockEvent<[string, Partial<Bookmark>]>(),
      onChanged: mockEvent<[string, Partial<Bookmark>]>(),
      onRemoved: mockEvent<[string, { node: Partial<Bookmark> }]>(),
      search: async ({ url }: { url: string }): Promise<Partial<Bookmark>[]> =>
        saved.filter((node) => node.url === url),
      create: async (node: Bookmark) => ({ ...node, id: String(saved.push(node) + 1) }),
    },
    windows: {
      onCreated: mockEvent<[]>(),
      onRemoved: mockEvent<[]>(),
      onFocusChanged: mockEvent<[number]>(),
      get: async (id: number): Promise<Partial<WindowInfo>> => ({ id, type: 'normal' }),
      getCurrent: async () => ({ id: 1, type: 'normal' }),
      getAll: async () =>
        [...new Set([...live.values()].map((item) => item.windowId))].map((id) => ({ id, type: 'normal' })),
      async create(_options: WindowOptions): Promise<Partial<WindowInfo>> {
        throw Error('Unexpected window creation');
      },
      async update(_id: number, _options: { focused: boolean }): Promise<unknown> {
        throw Error('Unexpected window update');
      },
    },
  };
  installGlobal(t, target === 'firefox' ? 'browser' : 'chrome', api);
  function filter(panel: string, value: string) {
    get(panel + 'DomainInput').value = value;
    get(panel + 'AddDomainBtn').click();
  }
  return { api, get, filter, records, live, removed, saved, calls };
}
