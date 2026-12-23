import { ActionService, RuntimeService, StorageService } from '@platform';

export function registerActionMode({
  onError = (error) => console.warn('Could not apply display mode', error),
}: { onError?: (error: unknown) => void } = {}) {
  let pending = Promise.resolve();

  function apply() {
    pending = pending
      .then(async () => {
        await ActionService.setMode(await StorageService.getUiMode());
      })
      .catch(onError);
    return pending;
  }

  ActionService.onClicked?.();
  RuntimeService.onStartup(apply);
  StorageService.onChanged((changes, area) => {
    if (area === 'sync' && 'uiMode' in changes) return apply();
  });
  return apply();
}
