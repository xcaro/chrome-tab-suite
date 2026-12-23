import { initRecommendationExclusions } from './exclusions.ts';
import { initTheme } from './theme.ts';
import { handleAsync, reportUiError } from '@popup/ui/async';
import { bindViewControls } from '@popup/ui/view-controls';
import type { ManagerView, RecommendationsView } from '@platform/contracts';
import { byId } from '@popup/ui/elements';
import { StorageService } from '@platform';
import { showToast } from '@popup/ui/toast';
import { setToggleLabel } from '@popup/ui/toggles';

async function loadAutoDetect() {
  const on = await StorageService.isEnabled('autoDetect', false);
  const toggle = byId('settingsAutoDetect');
  const status = byId('settingsAutoStatus');
  if (toggle) toggle.checked = on;
  if (status) setToggleLabel(status, on);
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
  const loadTheme = initTheme();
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

    loadTheme(theme);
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
