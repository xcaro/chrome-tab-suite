// Chrome can activate a background window when its side panel closes.
// Wait for the user to return before dismissing the empty panel.
if (!chrome.extension.getViews({ type: 'tab' }).includes(window)) {
  let revision = 0;
  /** @param {number} [focusedId] */
  async function closeIfFocused(focusedId) {
    const check = ++revision;
    if (focusedId === chrome.windows.WINDOW_ID_NONE) return;
    const owner = await chrome.windows.getCurrent();
    if (check === revision && owner.focused && (focusedId === undefined || focusedId === owner.id)) {
      window.close();
    }
  }

  chrome.windows.onFocusChanged.addListener(closeIfFocused);
  closeIfFocused();
}
