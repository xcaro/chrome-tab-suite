import type { Bookmarks } from '@platform/contracts';
import { listen } from './events.ts';

export const BookmarkService: Bookmarks = {
  async hasUrl(url) {
    const matches = await chrome.bookmarks.search({ url });
    return matches.some((bookmark) => bookmark.url === url);
  },

  createVaultFolder(title) {
    return chrome.bookmarks.create({ parentId: '1', title });
  },

  createFolder(parentId, title) {
    return chrome.bookmarks.create({ parentId, title });
  },

  createBookmark(parentId, title, url) {
    return chrome.bookmarks.create({ parentId, title, url });
  },

  onUrlsChanged(listener) {
    const { onCreated, onChanged, onRemoved } = chrome.bookmarks;
    const off = [
      listen(onCreated, (_id, node) => {
        if (node.url) listener(node.url);
      }),
      // A URL edit or folder removal can affect URLs absent from the event.
      listen(onChanged, (_id, changes) => {
        if ('url' in changes) listener();
      }),
      listen(onRemoved, (_id, info) => listener(info.node?.url)),
    ];
    return () => off.forEach((remove) => remove());
  },
};
