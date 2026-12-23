import type { Tab, TabTarget, WindowInfo } from '@core/types';
import type { Commands, Reply } from '@platform/command-types';

export type Unsubscribe = () => void;
export type UiMode = 'sidepanel' | 'popup';
export type ManagerView = 'list' | 'tree';
export type RecommendationsView = 'priority' | 'domain';
export type Preferences = {
  autoDetect: boolean;
  keepNewest: boolean;
  enabledFeatures: { badge?: boolean; dedup?: boolean };
};

// A creation event can precede the assignment of a live ID or a committed URL.
export type TabEvent = Pick<Tab, 'url' | 'incognito' | 'cookieStoreId'> & { id?: number | undefined };
export type TabChanges = {
  [
    K in 'url' | 'pendingUrl' | 'title' | 'favIconUrl' | 'pinned' | 'openerTabId' | 'groupId' | 'splitViewId'
  ]?: Tab[K] | undefined;
} & { status?: string | undefined };

export interface TabListeners {
  created?(tab: TabEvent): void | Promise<void>;
  removed?(id: number): void;
  replaced?(addedId: number, removedId: number): void;
  updated?(id: number, changes: TabChanges, tab: TabEvent): void | Promise<void>;
  moved?(): void;
  attached?(): void;
  detached?(): void;
  activated?(): void;
}

export interface TabMoves {
  moveOneWithinWindow(id: number, index: number): Promise<Tab>;
  moveWithinWindow(ids: number[], index: number): Promise<Tab[]>;
  appendToWindow(tabId: number, windowId: number): Promise<Tab>;
}

export interface Tabs extends TabMoves {
  all(): Promise<Tab[]>;
  inWindow(windowId: number): Promise<Tab[]>;
  get(id: number): Promise<Tab>;
  focus(tab: TabTarget | number): Promise<void>;
  pin(id: number): Promise<void>;
  close(ids: number | number[]): Promise<void>;
  watch(listeners: TabListeners): Unsubscribe;
}

export interface Windows {
  all(): Promise<WindowInfo[]>;
  get(id: number): Promise<WindowInfo>;
  current(): Promise<WindowInfo & { focused: boolean }>;
  createWithTab(tab: TabTarget): Promise<number>;
  onChanged(listener: () => void): Unsubscribe;
  onFocusChanged(listener: (id: number | null) => void | Promise<void>): Unsubscribe;
}

export interface BookmarkWriter {
  createVaultFolder(title: string): Promise<{ id: string }>;
  createFolder(parentId: string, title: string): Promise<{ id: string }>;
  createBookmark(parentId: string, title: string, url: string): Promise<{ id: string }>;
}

export interface Bookmarks extends BookmarkWriter {
  hasUrl(url: string): Promise<boolean>;
  onUrlsChanged(listener: (url?: string) => void): Unsubscribe;
}

type StorageChanges = Record<string, { newValue?: unknown }>;
interface PreferenceArea {
  get<T extends object>(defaults: T): Promise<T>;
  set(values: Record<string, unknown>): Promise<void>;
  onChanged(listener: (changes: StorageChanges) => void): Unsubscribe;
}

export interface Storage {
  local: PreferenceArea;
  sync: PreferenceArea;
  session: {
    get(key: string): Promise<Record<string, unknown>>;
    set(values: Record<string, unknown>): Promise<void>;
  };
  onChanged(listener: (changes: StorageChanges, area: string) => void | Promise<void>): Unsubscribe;
}

export interface Runtime {
  readonly browserName: string;
  onInstalled(listener: (reason: string) => void | Promise<void>): Unsubscribe;
  onStartup(listener: () => void | Promise<void>): Unsubscribe;
}

export type Request<K extends keyof Commands> = Commands[K]['payload'] & {
  type: K;
  requestId?: string | undefined;
};
type ProgressMessage = { type: 'command-progress'; requestId: string; percent: number };
type Respond = (response: Reply<keyof Commands> | null) => void;

export interface Messaging {
  send<K extends keyof Commands>(request: Request<K>): Promise<Reply<K>>;
  progress(message: ProgressMessage): Promise<void>;
  // Only messages from this extension. Return true to reply asynchronously.
  listen(listener: (message: unknown, reply: Respond) => true | void): Unsubscribe;
}

export interface Action {
  onClicked?(): Unsubscribe;
  setMode(mode: UiMode): Promise<void>;
  setBadge(text: string, color?: string): Promise<void>;
}

export interface Views {
  isTab(): boolean;
  close(): void;
}
