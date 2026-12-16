// =============================================================
// popup/panels/settings.js
// =============================================================

import { StorageService } from '../../platform/chrome/storage.js';
import { isDomainToken } from '../../core/urls.js';
import { buildDomainTag } from '../ui/domain-filter.js';
import { showToast } from '../ui/toast.js';
import { setToggleLabel } from '../ui/toggles.js';

async function loadAutoDetect() {
  const on = await StorageService.isEnabled('autoDetect', false);
  const toggle = document.getElementById('settingsAutoDetect');
  const status = document.getElementById('settingsAutoStatus');
  if (toggle) toggle.checked = on;
  if (status) setToggleLabel(status, on);
}

function initRecommendationExclusions(onChange) {
  const form = document.getElementById('recommendationExclusionsForm');
  const input = document.getElementById('excludedDomainsInput');
  const tags = document.getElementById('excludedDomainTags');
  let receivedChange = false;

  async function update(change) {
    try {
      await StorageService.updateRecommendationExclusions(change);
      return true;
    } catch {
      showToast('Could not save excluded domains', 'error');
      return false;
    }
  }

  function render(domains) {
    tags.replaceChildren(...domains.map(domain => buildDomainTag(domain, `Remove ${domain} exclusion`, async () => {
      if (await update({ remove: domain })) input.focus();
    })));
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const raw = input.value;
    const domains = raw.toLowerCase().split(/[,\n]/).map(token => token.trim().replace(/\.$/, '')).filter(Boolean);
    const invalid = domains.find(domain => !isDomainToken(domain) || domain.length > 253
      || domain.split('.').some(label => label.length > 63));
    if (invalid || !domains.length) {
      input.setCustomValidity(invalid ? `Enter a domain name without a path: ${invalid}` : 'Enter a domain name.');
      input.reportValidity();
      return;
    }
    if (await update({ add: domains }) && input.value === raw) {
      input.value = '';
      input.focus();
    }
  });
  input.addEventListener('input', () => input.setCustomValidity(''));
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  StorageService.onRecommendationExclusionsChanged(domains => {
    receivedChange = true;
    render(domains);
    onChange();
  });
  StorageService.getRecommendationExclusions().then(domains => {
    if (!receivedChange) render(domains);
  }).catch(() => showToast('Could not load excluded domains', 'error'));
}

export function init(onExclusionsChange, onManagerViewChange) {
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  let systemThemeListener = null;
  const viewSelect = document.getElementById('settingsManagerView');
  let currentView;

  function applyManagerView(view) {
    currentView = viewSelect.value = view;
    onManagerViewChange(view);
  }

  StorageService.onManagerViewChanged(applyManagerView);
  viewSelect.addEventListener('change', async () => {
    viewSelect.disabled = true;
    try {
      await StorageService.setManagerView(viewSelect.value);
    } catch {
      viewSelect.value = currentView ?? 'list';
      showToast('Could not save Manager view', 'error');
    } finally {
      viewSelect.disabled = false;
    }
  });

  async function loadSettings() {
    const { uiMode, theme, managerView } = await StorageService.getUiPreferences();
    if (!currentView) applyManagerView(managerView);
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
  initRecommendationExclusions(onExclusionsChange);
}
