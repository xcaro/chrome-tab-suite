// Only the fields Tab Suite uses. A live tab has an ID even when its URL
// has not committed yet. Chrome versions before 121 omit lastAccessed.
export interface TabTarget {
  id: number;
  windowId: number;
  url?: string;
  incognito: boolean;
  // Omitted on platforms without Containers. Null means the store could not be identified.
  cookieStoreId?: string | null;
}

export interface ReviewedTab extends TabTarget {
  active: boolean;
  pinned: boolean;
  openerTabId?: number;
}

export interface Tab extends ReviewedTab {
  index: number;
  groupId: number;
  splitViewId?: number;
  canMoveIndividually?: boolean;
  title?: string;
  pendingUrl?: string;
  loading?: boolean;
  favIconUrl?: string;
  lastAccessed?: number;
}

export type WebTab = Tab & { url: string };
export type WindowInfo = { id: number; incognito: boolean; type?: string };
export type WindowNames = Map<number, string>;
export type WindowChoice = {
  id: number;
  label: string;
  hue: number;
  title: string;
  incognito: boolean;
  tabIds: number[];
  hasGroups: boolean;
};
// Tabs that predate tracking may have no recorded rank.
export type OpeningOrder = Partial<Record<number, number>>;
export type Edge = 'left' | 'right';
export type CloseResult = { closed: number; skipped: number; failed: number; unknownOrder?: number };
export type MoveResult = { moved: number; skipped: number; failed: number };
export type BookmarkOutcome = 'saved' | 'private' | 'duplicate' | 'failed';
export type Progress = (percent: number) => void;
export type ConfirmedPage = {
  id: number; url: string; reasonCode: string;
  cookieStoreId?: string | null;
  incognito?: boolean;
};
export type SearchChild = {
  id: number;
  title: string;
  host: string;
  lastAccessed: number | null;
  active: boolean;
};
export type FilterState = ReturnType<typeof import('./filters.js').createFilterState>;
