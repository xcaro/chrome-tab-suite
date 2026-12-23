import type {
  Action,
  Bookmarks,
  Messaging,
  Runtime,
  Storage,
  Tabs,
  Views,
  Windows,
} from '@platform/contracts';

// Each target supplies the implementation of these named exports at build time.

export declare const ActionService: Action;
export declare const BookmarkService: Bookmarks;
export declare const RuntimeService: Runtime;
export declare const TabsService: Tabs;
export declare const ViewsService: Views;
export declare const WindowsService: Windows;
export declare const messaging: Messaging;
export declare const storage: Storage;
