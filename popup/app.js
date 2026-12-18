/** @import { ManagerView, RecommendationsView } from '../platform/chrome/storage.js' */

import { createFilterState } from '../core/filters.js';
import { createTabSnapshot } from './state/live-tab-refresh.js';
import { initPanelNav } from './ui/nav.js';
import { renderGlobalStats } from './ui/stats.js';
import { showToast } from './ui/toast.js';
import { init as initManager } from './panels/manager.js';
import { init as initVault } from './panels/vault.js';
import { init as initDedup } from './panels/dedup.js';
import { init as initRecommendations } from './panels/recommendations.js';
import { init as initSettings } from './panels/settings.js';

if (!chrome.extension.getViews({ type: 'tab' }).includes(window)) {
  navigator.locks.request('tab-suite-open-view', { steal: true }, () => new Promise(() => {}))
    .catch(error => {
      if (error.name === 'AbortError') location.replace('inactive.html');
      else console.warn('Could not coordinate open Tab Suite views', error);
    });
}

let activePanel = 'closer';
/** @type {ManagerView} */
let managerView = 'list';
/** @type {RecommendationsView} */
let recommendationsView = 'priority';
const snapshot = createTabSnapshot({
  onChange(current) {
    renderGlobalStats(current);
    renderActivePanel();
  },
  onBookmarksChanged() {
    if (activePanel === 'closer' || activePanel === 'recommendations') renderActivePanel();
  },
  onError() {
    showToast('Could not refresh tabs', 'error');
  },
});

const managerFilter = createFilterState();
/** @type {Partial<Record<string, () => void | Promise<void>>>} */
const renderers = {
  closer: initManager(managerFilter, snapshot, () => managerView),
  vault: initVault(snapshot),
  dedup: initDedup(snapshot),
  recommendations: initRecommendations(managerFilter, snapshot, () => recommendationsView),
};

function renderActivePanel() {
  if (!snapshot.current) return;
  const render = renderers[activePanel];
  if (render) Promise.resolve(render()).catch(() => showToast('Could not show tabs', 'error'));
}

initPanelNav(panelName => {
  activePanel = panelName;
  renderActivePanel();
});
initSettings({
  onExclusionsChange() {
    if (activePanel === 'recommendations') renderActivePanel();
  },
  onManagerViewChange(view) {
    if (managerView === view) return;
    managerView = view;
    if (activePanel === 'closer') renderActivePanel();
  },
  onRecommendationsViewChange(view) {
    if (recommendationsView === view) return;
    recommendationsView = view;
    if (activePanel === 'recommendations') renderActivePanel();
  },
});
snapshot.start();
