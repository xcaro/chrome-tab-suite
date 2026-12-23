import { ViewsService, WindowsService } from '@platform';

// Chrome can activate a background window when its side panel closes.
// Wait for the user to return before dismissing the empty panel.
if (!ViewsService.isTab()) {
  let revision = 0;
  /** @param {number | null} [focusedId] */
  async function closeIfFocused(focusedId) {
    const check = ++revision;
    if (focusedId === null) return;
    const owner = await WindowsService.current();
    if (check === revision && owner.focused && (focusedId === undefined || focusedId === owner.id)) {
      ViewsService.close();
    }
  }

  WindowsService.onFocusChanged(closeIfFocused);
  closeIfFocused();
}
