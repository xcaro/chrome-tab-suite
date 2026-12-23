// =============================================================
// popup/panels/settings.ts
// =============================================================

import { handleAsync, reportUiError } from '@popup/ui/async';
import { bindViewControls } from '@popup/ui/view-controls';
import type { ManagerView, RecommendationsView } from '@platform/contracts';
import { byId } from '@popup/ui/elements';
import { StorageService } from '@platform';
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

function initRecommendationExclusions(onChange: () => void) {
  const form = byId('recommendationExclusionsForm');
  const input = byId('excludedDomainsInput');
  const tags = byId('excludedDomainTags');
  let receivedChange = false;

  async function update(change: Parameters<typeof StorageService.updateRecommendationExclusions>[0]) {
    try {
      await StorageService.updateRecommendationExclusions(change);
      return true;
    } catch {
      showToast('Could not save excluded domains', 'error');
      return false;
    }
  }

  function render(domains: string[]) {
    tags.replaceChildren(
      ...domains.map((domain) =>
        buildDomainTag(
          domain,
          `Remove ${domain} exclusion`,
          handleAsync(async () => {
            if (await update({ remove: domain })) input.focus();
          }),
        ),
      ),
    );
  }

  function reportError(message: string) {
    input.setCustomValidity(message);
    input.reportValidity();
  }

  form.addEventListener(
    'submit',
    handleAsync(async (event) => {
      event.preventDefault();
      const raw = input.value;
      const add = [];
      for (const token of raw.split(/[,\n]/)) {
        const entry = token.trim();
        if (!entry) continue;
        const rule = parseRecommendationExclusion(entry);
        if (!rule)
          return reportError(`Invalid entry “${entry}”. Use a domain or a path like google.com/search.`);
        add.push(rule.domain + rule.path);
      }
      if (!add.length) return reportError('Enter a domain with an optional path.');
      if ((await update({ add })) && input.value === raw) {
        input.value = '';
        input.focus();
      }
    }),
  );
  input.addEventListener('input', () => input.setCustomValidity(''));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  StorageService.onRecommendationExclusionsChanged((domains) => {
    receivedChange = true;
    render(domains);
    onChange();
  });
  StorageService.getRecommendationExclusions()
    .then((domains) => {
      if (!receivedChange) render(domains);
    })
    .catch(() => showToast('Could not load excluded domains', 'error'));
}

export function init({
  onExclusionsChange,
  onManagerViewChange,
  onRecommendationsViewChange,
}: {
  onExclusionsChange: () => void;
  onManagerViewChange: (view: ManagerView) => void;
  onRecommendationsViewChange: (view: RecommendationsView) => void;
}) {
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  let systemThemeListener: ((event: MediaQueryListEvent) => void) | null = null;
  const loadManagerView = bindViewControls(
    byId('settingsManagerView'),
    byId('managerView'),
    StorageService.setManagerView,
    StorageService.onManagerViewChanged,
    onManagerViewChange,
  );
  const loadRecommendationsView = bindViewControls(
    byId('settingsRecommendationsView'),
    byId('recommendationsView'),
    StorageService.setRecommendationsView,
    StorageService.onRecommendationsViewChanged,
    onRecommendationsViewChange,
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

  function applyTheme(theme: string) {
    const prefersDark = darkQuery.matches;
    const useDark = theme === 'dark' || (theme === 'system' && prefersDark);
    document.body.classList.toggle('light-mode', !useDark);

    if (systemThemeListener) {
      darkQuery.removeEventListener('change', systemThemeListener);
      systemThemeListener = null;
    }
    if (theme === 'system') {
      systemThemeListener = (e) => {
        document.body.classList.toggle('light-mode', !e.matches);
      };
      darkQuery.addEventListener('change', systemThemeListener);
    }
  }

  const uiModeSelect = byId('settingsUiMode');
  if (uiModeSelect) {
    uiModeSelect.addEventListener(
      'change',
      handleAsync(async () => {
        await StorageService.setUiMode(uiModeSelect.value);
        document.body.dataset.uiMode = uiModeSelect.value;
        showToast('Display mode updated — takes effect on next open', 'info');
      }),
    );
  }

  const themeSelect = byId('settingsTheme');
  if (themeSelect) {
    themeSelect.addEventListener(
      'change',
      handleAsync(async () => {
        const theme = themeSelect.value;
        await StorageService.setTheme(theme);
        applyTheme(theme);
      }),
    );
  }

  const autoToggle = byId('settingsAutoDetect');
  const autoStatus = byId('settingsAutoStatus');
  if (autoToggle) {
    autoToggle.addEventListener(
      'change',
      handleAsync(async () => {
        const on = autoToggle.checked;
        await StorageService.setEnabled('autoDetect', on);
        if (autoStatus) setToggleLabel(autoStatus, on);
      }),
    );
  }

  loadSettings().catch(reportUiError);
  loadAutoDetect().catch(reportUiError);
  initRecommendationExclusions(onExclusionsChange);
}
