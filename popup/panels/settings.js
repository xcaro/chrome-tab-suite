/** @import { ManagerView, RecommendationsView } from '@platform/chrome/storage' */

// =============================================================
// popup/panels/settings.js
// =============================================================

import { byId } from '@popup/ui/elements';
import { StorageService } from '@platform/chrome/storage';
import { parseRecommendationExclusion } from '@core/recommendations';
import { buildDomainTag } from '@popup/ui/domain-filter';
import { showToast } from '@popup/ui/toast';
import { setToggleLabel } from '@popup/ui/toggles';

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
 * @template {string} View
 * @param {HTMLSelectElement} select
 * @param {HTMLElement} panelSwitch
 * @param {(value: string) => Promise<void>} save
 * @param {(listener: (view: View) => void) => void} subscribe
 * @param {(view: View) => void} onChange
 */
function bindViewControls(select, panelSwitch, save, subscribe, onChange) {
  const initialValue = select.value;
  /** @type {View | undefined} */
  let currentView;

  const buttons = Array.from(select.options, option => {
    const button = document.createElement('button');
    button.type = 'button';
    button.value = option.value;
    button.textContent = option.textContent;
    button.addEventListener('click', () => saveView(button.value));
    return button;
  });
  panelSwitch.replaceChildren(...buttons);

  /** @param {View} view */
  function apply(view) {
    currentView = select.value = view;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.value === view));
    onChange(view);
  }

  /** @param {string} value */
  async function saveView(value) {
    if (select.disabled || value === currentView) return;
    select.disabled = true;
    try {
      await save(value);
    } catch {
      select.value = currentView ?? initialValue;
      showToast('Could not save ' + (select.ariaLabel || 'view preference'), 'error');
    } finally {
      select.disabled = false;
    }
  }

  subscribe(apply);
  select.addEventListener('change', () => saveView(select.value));

  // A sync change may arrive before the initial preferences read finishes.
  /** @param {View} view */
  return function load(view) {
    if (currentView === undefined) apply(view);
  };
}

/**
 * @param {object} handlers
 * @param {() => void} handlers.onExclusionsChange
 * @param {(view: ManagerView) => void} handlers.onManagerViewChange
 * @param {(view: RecommendationsView) => void} handlers.onRecommendationsViewChange
 */
export function init({ onExclusionsChange, onManagerViewChange, onRecommendationsViewChange }) {
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  /** @type {((event: MediaQueryListEvent) => void) | null} */
  let systemThemeListener = null;
  const loadManagerView = bindViewControls(
    byId('settingsManagerView'), byId('managerView'),
    StorageService.setManagerView, StorageService.onManagerViewChanged, onManagerViewChange,
  );
  const loadRecommendationsView = bindViewControls(
    byId('settingsRecommendationsView'), byId('recommendationsView'),
    StorageService.setRecommendationsView, StorageService.onRecommendationsViewChanged, onRecommendationsViewChange,
  );

  async function loadSettings() {
    const { uiMode, theme, managerView, recommendationsView } = await StorageService.getUiPreferences();
    loadManagerView(managerView);
    loadRecommendationsView(recommendationsView);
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
