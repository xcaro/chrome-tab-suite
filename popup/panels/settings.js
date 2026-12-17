/** @import { ManagerView } from '../../platform/chrome/storage.js' */

// =============================================================
// popup/panels/settings.js
// =============================================================

import { byId } from '../ui/elements.js';
import { StorageService } from '../../platform/chrome/storage.js';
import { parseRecommendationExclusion } from '../../core/recommendations.js';
import { buildDomainTag } from '../ui/domain-filter.js';
import { showToast } from '../ui/toast.js';
import { setToggleLabel } from '../ui/toggles.js';

async function loadAutoDetect() {
  const on = await StorageService.isEnabled('autoDetect', false);
  const toggle = byId('settingsAutoDetect');
  const status = byId('settingsAutoStatus');
  if (toggle) toggle.checked = on;
  if (status) setToggleLabel(status, on);
}

/** @param {() => void} onChange */
function initRecommendationExclusions(onChange) {
  const form = byId('recommendationExclusionsForm');
  const input = byId('excludedDomainsInput');
  const tags = byId('excludedDomainTags');
  let receivedChange = false;

  /** @param {Parameters<typeof StorageService.updateRecommendationExclusions>[0]} change */
  async function update(change) {
    try {
      await StorageService.updateRecommendationExclusions(change);
      return true;
    } catch {
      showToast('Could not save excluded domains', 'error');
      return false;
    }
  }

  /** @param {string[]} domains */
  function render(domains) {
    tags.replaceChildren(...domains.map(domain => buildDomainTag(domain, `Remove ${domain} exclusion`, async () => {
      if (await update({ remove: domain })) input.focus();
    })));
  }

  /** @param {string} message */
  function reportError(message) {
    input.setCustomValidity(message);
    input.reportValidity();
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const raw = input.value;
    const add = [];
    for (const token of raw.split(/[,\n]/)) {
      const entry = token.trim();
      if (!entry) continue;
      const rule = parseRecommendationExclusion(entry);
      if (!rule) return reportError(`Invalid entry “${entry}”. Use a domain or a path like google.com/search.`);
      add.push(rule.domain + rule.path);
    }
    if (!add.length) return reportError('Enter a domain with an optional path.');
    if (await update({ add }) && input.value === raw) {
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

/**
 * @param {() => void} onExclusionsChange
 * @param {(view: ManagerView) => void} onManagerViewChange
 */
export function init(onExclusionsChange, onManagerViewChange) {
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  /** @type {((event: MediaQueryListEvent) => void) | null} */
  let systemThemeListener = null;
  const viewSelect = byId('settingsManagerView');
  /** @type {ManagerView | undefined} */
  let currentView;

  /** @param {ManagerView} view */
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
    const uiModeSelect = byId('settingsUiMode');
    if (uiModeSelect) uiModeSelect.value = uiMode;
    document.body.dataset.uiMode = uiMode;

    const themeSelect = byId('settingsTheme');
    if (themeSelect) themeSelect.value = theme;
    applyTheme(theme);
  }

  /** @param {string} theme */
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

  const uiModeSelect = byId('settingsUiMode');
  if (uiModeSelect) {
    uiModeSelect.addEventListener('change', async () => {
      await StorageService.setUiMode(uiModeSelect.value);
      document.body.dataset.uiMode = uiModeSelect.value;
      showToast('Display mode updated — takes effect on next open', 'info');
    });
  }

  const themeSelect = byId('settingsTheme');
  if (themeSelect) {
    themeSelect.addEventListener('change', async () => {
      const theme = themeSelect.value;
      await StorageService.setTheme(theme);
      applyTheme(theme);
    });
  }

  const autoToggle = byId('settingsAutoDetect');
  const autoStatus = byId('settingsAutoStatus');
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
