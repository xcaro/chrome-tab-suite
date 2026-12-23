/** @import { Views } from '@platform/contracts' */

/** @type {Views} */
export const ViewsService = {
  isTab: () => chrome.extension.getViews({ type: 'tab' }).includes(window),
  close: () => window.close(),
};
