import type { Bookmarks, Storage } from '@platform/contracts';
import { listen } from './events.ts';

function area(key: 'local' | 'sync'): Storage['local'] {
  return {
    get: async <T extends object>(defaults: T) => (await browser.storage[key].get({ ...defaults })) as T,
    set: (values) => browser.storage[key].set(values),
    onChanged: (listener) => listen(browser.storage[key].onChanged, listener),
  };
}

export const storage: Storage = {
  local: /* @__PURE__ */ area('local'),
  sync: /* @__PURE__ */ area('sync'),
  session: {
    get: (key) => browser.storage.session.get(key),
    set: (values) => browser.storage.session.set(values),
  },
  onChanged: (listener) => listen<typeof listener>(browser.storage.onChanged, listener),
};

export const BookmarkService: Bookmarks = {
  async hasUrl(url) {
    return (await browser.bookmarks.search({ url })).some((node) => node.url === url);
  },
  createVaultFolder: (title) => browser.bookmarks.create({ parentId: 'toolbar_____', title }),
  createFolder: (parentId, title) => browser.bookmarks.create({ parentId, title }),
  createBookmark: (parentId, title, url) => browser.bookmarks.create({ parentId, title, url }),
  onUrlsChanged(listener) {
    const { onCreated, onChanged, onRemoved } = browser.bookmarks;
    const off = [
      listen(onCreated, (_id, node) => {
        if (node.url) listener(node.url);
      }),
      listen(onChanged, (_id, changes) => {
        if ('url' in changes) listener();
      }),
      listen(onRemoved, (_id, info) => listener(info.node?.url)),
    ];
    return () => off.forEach((remove) => remove());
  },
};
