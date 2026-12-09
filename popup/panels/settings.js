// =============================================================
// popup/panels/settings.js
// =============================================================

import { StorageService } from '../../platform/chrome/storage.js';
import { showToast } from '../ui/toast.js';
import { setToggleLabel } from '../ui/toggles.js';

async function loadAutoDetect() {
  const on = await StorageService.isEnabled('autoDetect', false);
  const toggle = document.getElementById('settingsAutoDetect');
  const status = document.getElementById('settingsAutoStatus');
  if (toggle) toggle.checked = on;
  if (status) setToggleLabel(status, on);
}

export function init() {
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  let systemThemeListener = null;

  async function loadSettings() {
    const { uiMode, theme } = await StorageService.getUiPreferences();
    const uiModeSelect = document.getElementById('settingsUiMode');
    if (uiModeSelect) uiModeSelect.value = uiMode;
    document.body.dataset.uiMode = uiMode;

    const themeSelect = document.getElementById('settingsTheme');
    if (themeSelect) themeSelect.value = theme;
    applyTheme(theme);
  }

  function applyTheme(theme) {
    const prefersDark = darkQuery.matches;
    const useDark = theme === 'dark' || (theme === 'system' && prefersDark);
    document.body.classList.toggle('light-mode', !useDark);

    if (systemThemeListener) {
      darkQuery.removeEventListener('change', systemThemeListener);
      systemThemeListener = null;
    }
    if (theme === 'system') {
      systemThemeListener = e => {
        document.body.classList.toggle('light-mode', !e.matches);
      };
      darkQuery.addEventListener('change', systemThemeListener);
    }
  }

  const uiModeSelect = document.getElementById('settingsUiMode');
  if (uiModeSelect) {
    uiModeSelect.addEventListener('change', async () => {
      await StorageService.setUiMode(uiModeSelect.value);
      document.body.dataset.uiMode = uiModeSelect.value;
      showToast('Display mode updated — takes effect on next open', 'info');
    });
  }

  const themeSelect = document.getElementById('settingsTheme');
  if (themeSelect) {
    themeSelect.addEventListener('change', async () => {
      const theme = themeSelect.value;
      await StorageService.setTheme(theme);
      applyTheme(theme);
    });
  }

  const autoToggle = document.getElementById('settingsAutoDetect');
  const autoStatus = document.getElementById('settingsAutoStatus');
  if (autoToggle) {
    autoToggle.addEventListener('change', async () => {
      const on = autoToggle.checked;
      await StorageService.setEnabled('autoDetect', on);
      if (autoStatus) setToggleLabel(autoStatus, on);
    });
  }

  loadSettings();
  loadAutoDetect();
}
