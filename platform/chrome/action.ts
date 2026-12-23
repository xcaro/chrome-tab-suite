import type { Action } from '@platform/contracts';

export const ActionService: Action = {
  async setMode(mode) {
    const isSidePanel = mode === 'sidepanel';
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: isSidePanel });
    await chrome.action.setPopup({ popup: isSidePanel ? '' : 'popup/app.html' });
  },

  async setBadge(text, color) {
    if (color) await chrome.action.setBadgeBackgroundColor({ color });
    await chrome.action.setBadgeText({ text });
  },
};
