/** @import { Storage } from '@platform/contracts' */

import { listen } from './events.js';

/**
 * @param {'local' | 'sync'} area
 * @returns {Storage['local']}
 */
function preferences(area) {
  return {
    get: defaults => chrome.storage[area].get(defaults),
    set: values => chrome.storage[area].set(values),
    onChanged: listener => listen(chrome.storage[area].onChanged, listener),
  };
}

/** @type {Storage} */
export const storage = {
  local: /* @__PURE__ */ preferences('local'),
  sync: /* @__PURE__ */ preferences('sync'),
  session: {
    get: key => chrome.storage.session.get(key),
    set: values => chrome.storage.session.set(values),
  },
  onChanged: listener => listen(chrome.storage.onChanged, listener),
};
