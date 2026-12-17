import { StorageService } from '../platform/chrome/storage.js';

/** @param {{ onError?: (error: unknown) => void }} [options] */
export function registerActionMode({ onError = error => console.warn('Could not apply display mode', error) } = {}) {
  let pending = Promise.resolve();

  function apply() {
    pending = pending.then(async () => {
      const mode = await StorageService.getUiMode();
      const isSidePanel = mode === 'sidepanel';
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: isSidePanel });
      await chrome.action.setPopup({ popup: isSidePanel ? '' : 'popup/app.html' });
    }).catch(onError);
    return pending;
  }

  chrome.runtime.onStartup.addListener(apply);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && 'uiMode' in changes) return apply();
  });
  return apply();
}
