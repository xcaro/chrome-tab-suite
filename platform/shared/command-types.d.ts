import type {
  BookmarkOutcome,
  CloseResult,
  ConfirmedPage,
  Edge,
  MoveResult,
  Progress,
  ReviewedTab,
  TabTarget,
} from '@core/types';

export type SortUndo = { current: string; order: number[] };
export type SortResult = { moved?: number; error?: string | undefined; undo?: SortUndo | null };
export type MergeRequest = { sources: { id: number; tabIds: number[] }[]; targetWindowId: number };
export type VaultRequest = {
  filters: string[];
  folderName: string;
  skipDupes: boolean;
  skipPinned: boolean;
  closeTabs: boolean;
};
export type VaultResult = {
  savedCount: number;
  saveFailed: number;
  closure?: CloseResult | undefined;
  filterNote: string;
};
export type ReviewRequest = { confirmed: ConfirmedPage[]; saveFirst: boolean };
export type ReviewResult = CloseResult & {
  saved?: number;
  saveSkipped?: number;
  saveFailed?: number;
  revalidationFailed?: boolean;
};

type Command<Payload, Result> = { payload: Payload; result: Result };

// Both senders and handlers use this table. Only JSON values cross the worker boundary.
export interface Commands {
  'sort-tabs': Command<{ windowId: number; undo?: SortUndo | undefined }, SortResult>;
  'merge-windows': Command<MergeRequest, MoveResult>;
  'move-to-window': Command<{ tabs: TabTarget[] }, MoveResult>;
  'move-to-edge': Command<{ tabs: TabTarget[]; windowId: number; edge: Edge }, MoveResult>;
  'save-vault': Command<VaultRequest, VaultResult>;
  'close-manager-tabs': Command<{ tabs: TabTarget[]; windows: number[] }, CloseResult>;
  'close-duplicates': Command<{ groups: ReviewedTab[][]; keepNewest: boolean }, CloseResult>;
  'close-duplicate-group': Command<{ tabs: TabTarget[] }, CloseResult>;
  'close-branch': Command<{ tabs: ReviewedTab[] }, CloseResult>;
  'save-branch': Command<{ tabs: ReviewedTab[] }, BookmarkOutcome[]>;
  'review-tabs': Command<ReviewRequest, ReviewResult>;
}

export type Handlers = {
  [K in keyof Commands]?: (
    payload: Commands[K]['payload'],
    progress: Progress,
  ) => Promise<Commands[K]['result']>;
};
export type Reply<K extends keyof Commands> = { result: Commands[K]['result'] } | { error: string };
