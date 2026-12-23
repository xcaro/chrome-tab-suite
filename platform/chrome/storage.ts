import type { Storage } from '@platform/contracts';
import { listen } from './events.ts';

function preferences(area: 'local' | 'sync'): Storage['local'] {
  return {
    get: (defaults) => chrome.storage[area].get(defaults),
    set: (values) => chrome.storage[area].set(values),
    onChanged: (listener) => listen(chrome.storage[area].onChanged, listener),
  };
}

export const storage: Storage = {
  local: /* @__PURE__ */ preferences('local'),
  sync: /* @__PURE__ */ preferences('sync'),
  session: {
    get: (key) => chrome.storage.session.get(key),
    set: (values) => chrome.storage.session.set(values),
  },
  onChanged: (listener) => listen<typeof listener>(chrome.storage.onChanged, listener),
};
