// =============================================================
// platform/chrome/bookmarks.js — Chrome bookmarks adapter
// =============================================================

export const BookmarkService = {
  async hasUrl(url) {
    const matches = await chrome.bookmarks.search({ url });
    return matches.some(bookmark => bookmark.url === url);
  },

  createFolder(parentId, title) {
    return chrome.bookmarks.create({ parentId, title });
  },

  createBookmark(parentId, title, url) {
    return chrome.bookmarks.create({ parentId, title, url });
  },
};
