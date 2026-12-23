export {
  ActionService, BookmarkService, RuntimeService, TabsService, ViewsService, WindowsService,
} from '@platform/driver';
export { registerCommands, runCommand } from './shared/commands.js';
export { StorageService } from './shared/storage.js';
export { getTabOpeningOrder, registerTabOpeningOrder } from './shared/tab-opening-order.js';
export { coordinateView } from './shared/views.js';
