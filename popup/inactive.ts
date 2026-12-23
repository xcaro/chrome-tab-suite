import { ViewsService, WindowsService } from '@platform';

// Chrome can activate a background window when its side panel closes.
// Wait for the user to return before dismissing the empty panel.
if (!ViewsService.isTab()) {
  let revision = 0;
  async function closeIfFocused(focusedId?: number | null) {
    const check = ++revision;
    if (focusedId === null) return;
    const owner = await WindowsService.current().catch(() => undefined);
    if (!owner) return;
    if (check === revision && owner.focused && (focusedId === undefined || focusedId === owner.id)) {
      ViewsService.close();
    }
  }

  WindowsService.onFocusChanged(closeIfFocused);
  void closeIfFocused();
}
