import type { Action, Messaging, Runtime, Views } from '@platform/contracts';
import { listen } from './events.ts';

export const RuntimeService: Runtime = {
  browserName: 'Firefox',
  onInstalled: (listener) => listen(browser.runtime.onInstalled, ({ reason }) => listener(reason)),
  onStartup: (listener) => listen(browser.runtime.onStartup, listener),
};

export const messaging: Messaging = {
  send: (request) => browser.runtime.sendMessage(request),
  progress: (message) => browser.runtime.sendMessage(message),
  listen(listener) {
    return listen(browser.runtime.onMessage, (message, sender, reply) => {
      if (sender.id !== browser.runtime.id) return;
      return listener(message, reply);
    });
  },
};

export const ActionService: Action = {
  // Firefox only dispatches this event when the action has no popup.
  onClicked: () =>
    listen(browser.action.onClicked, () => {
      browser.sidebarAction
        .toggle()
        .catch((error: unknown) => console.warn('Could not toggle sidebar', error));
    }),
  setMode: (mode) => browser.action.setPopup({ popup: mode === 'popup' ? 'popup/app.html' : '' }),
  async setBadge(text, color) {
    if (color) await browser.action.setBadgeBackgroundColor({ color });
    await browser.action.setBadgeText({ text });
  },
};

export const ViewsService: Views = {
  isTab: () => browser.extension.getViews({ type: 'tab' }).includes(window),
  // sidebarAction.close targets the top window and requires user input.
  // Close only this displaced sidebar or popup, never the newly focused one.
  close: () => window.close(),
};
