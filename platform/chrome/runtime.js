/** @import { Messaging, Runtime } from '@platform/contracts' */

import { listen } from './events.js';

/** @type {Runtime} */
export const RuntimeService = {
  browserName: 'Chrome',
  onInstalled: listener => listen(chrome.runtime.onInstalled, ({ reason }) => listener(reason)),
  onStartup: listener => listen(chrome.runtime.onStartup, listener),
};

/** @type {Messaging} */
export const messaging = {
  send: request => chrome.runtime.sendMessage(request),
  progress: message => chrome.runtime.sendMessage(message),
  listen(listener) {
    // Chrome 114 needs a synchronous true to keep the reply channel open.
    return listen(chrome.runtime.onMessage, (message, sender, reply) => {
      if (sender.id !== chrome.runtime.id) return;
      return listener(message, reply);
    });
  },
};
