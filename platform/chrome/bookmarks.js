// =============================================================
// platform/chrome/bookmarks.js — Chrome bookmarks adapter
// =============================================================

export const BookmarkService = {
  /** @param {string} url */
  async hasUrl(url) {
    const matches = await chrome.bookmarks.search({ url });
    return matches.some(bookmark => bookmark.url === url);
  },

  /**
   * @param {string} parentId
   * @param {string} title
   */
  createFolder(parentId, title) {
    return chrome.bookmarks.create({ parentId, title });
  },

  /**
   * @param {string} parentId
   * @param {string} title
   * @param {string} url
   */
  createBookmark(parentId, title, url) {
    return chrome.bookmarks.create({ parentId, title, url });
  },
};
