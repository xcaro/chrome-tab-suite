import type { Views } from '@platform/contracts';

export const ViewsService: Views = {
  isTab: () => chrome.extension.getViews({ type: 'tab' }).includes(window),
  close: () => window.close(),
};
