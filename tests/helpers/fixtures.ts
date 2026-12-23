import assert from 'node:assert/strict';
import type { Tab } from '@core/types';

export type TestTab = Tab & { status?: string; discarded?: boolean };
export function makeTab(fields: Partial<TestTab> & { id: number; url: string }): TestTab & { url: string };
export function makeTab(fields: Partial<TestTab> & { id: number }): TestTab;
export function makeTab(fields: Partial<TestTab> & { id: number }): TestTab {
  return {
    index: fields.id - 1,
    windowId: 1,
    incognito: false,
    active: false,
    pinned: false,
    groupId: -1,
    ...fields,
  };
}

// Deliberately malformed native data for tests of runtime validation.
export function invalidTab(fields: Record<string, unknown>): TestTab {
  const tab = makeTab({ id: 1 });
  return Object.assign(tab, fields);
}

export function required<T>(value: T | null | undefined): T {
  assert.ok(value !== undefined && value !== null, 'Missing expected test value');
  return value;
}

// Both node:test and the standalone benchmark restore globals at the end of a run.
export type CleanupScope = { after(restore: () => void): void };

export function installGlobal<T>(
  t: CleanupScope,
  key: 'chrome' | 'browser' | 'document' | 'window' | 'Option',
  value: T,
): T {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else Reflect.deleteProperty(globalThis, key);
  });
  return value;
}

export function mockEvent<Args extends unknown[] = unknown[]>() {
  type Listener = (...args: Args) => unknown;
  const listeners = new Set<Listener>();
  const emit = (...args: Args) => [...listeners].map((fn) => fn(...args));
  return {
    listeners,
    emit,
    addListener(fn: Listener) {
      listeners.add(fn);
    },
    removeListener(fn: Listener) {
      listeners.delete(fn);
    },
    dispatch: (...args: Args) => Promise.all(emit(...args)),
  };
}

export type Values = Record<string, unknown>;
export type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>;
export type MessageListener = (
  message: unknown,
  sender: { id?: string },
  reply: (response: unknown) => void,
) => true | void;
export type Bookmark = { title: string; parentId: string; url?: string };
export type MoveOptions = { index: number; windowId?: number };
export type WindowOptions = { tabId: number; focused: boolean; incognito: boolean };
type ListenerPort<F> = { addListener(fn: F): void; removeListener?(fn: F): void };
type PreferenceArea = {
  get?(defaults: Values): Promise<unknown>;
  set?(values: Values): Promise<unknown>;
  onChanged?: ListenerPort<(changes: Changes) => unknown>;
};

// Individual driver tests provide only the parts of the native API that they exercise.
type ChromeMock<Ids extends number | number[] = number> = {
  tabs?: {
    query?(options: { windowId?: number }): Promise<unknown>;
    move?(id: Ids, options: MoveOptions): Promise<unknown>;
    remove?(ids: number[]): Promise<unknown>;
    update?(id: number, changes: Partial<Tab>): Promise<unknown>;
    get?(id: number): Promise<unknown>;
    onCreated?: ListenerPort<(tab: Partial<TestTab>) => unknown>;
    onUpdated?: ListenerPort<(id: number, changes: Partial<TestTab>, tab: TestTab) => unknown>;
    onRemoved?: ListenerPort<(id: number) => unknown>;
    onReplaced?: ListenerPort<(added: number, removed: number) => unknown>;
  };
  windows?: {
    WINDOW_ID_NONE?: number;
    get?(id: number): Promise<unknown>;
    getAll?(): Promise<unknown>;
    getCurrent?(): Promise<unknown>;
    create?(options: WindowOptions): Promise<unknown>;
    update?(id: number, change: { focused: boolean }): Promise<unknown>;
    onFocusChanged?: ListenerPort<(id: number) => unknown>;
  };
  storage?: {
    local?: PreferenceArea;
    sync?: PreferenceArea;
    session?: { get(key: string): Promise<unknown>; set?(values: Values): Promise<unknown> };
    onChanged?: ListenerPort<(changes: Changes, area: string) => unknown>;
  };
  bookmarks?: {
    create?: ((node: Bookmark) => Promise<unknown>) | undefined;
    search?(query: { url: string }): Promise<unknown>;
  };
  runtime?: {
    id?: string;
    onMessage?: ListenerPort<MessageListener>;
    sendMessage?(message: { requestId?: string }): Promise<unknown>;
    onStartup?: ListenerPort<() => unknown>;
  };
  action?: { setPopup(options: { popup: string }): Promise<unknown> };
  sidePanel?: { setPanelBehavior(options: { openPanelOnActionClick: boolean }): Promise<unknown> };
  extension?: { getViews(options: { type: string }): unknown[] };
};

export function installChrome<Ids extends number | number[] = number>(t: CleanupScope, api: ChromeMock<Ids>) {
  return installGlobal(t, 'chrome', api);
}
