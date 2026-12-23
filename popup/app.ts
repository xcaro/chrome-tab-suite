import type { ManagerView, RecommendationsView } from '@platform/contracts';
import { coordinateView } from '@platform';
import { createFilterState } from '@core/filters';
import { createTabSnapshot } from './state/live-tab-refresh.ts';
import { initPanelNav } from './ui/nav.ts';
import { renderGlobalStats } from './ui/stats.ts';
import { showToast } from './ui/toast.ts';
import { init as initManager } from './features/manager/panel.ts';
import { init as initVault } from './features/vault/panel.ts';
import { init as initDedup } from './features/dedup/panel.ts';
import { init as initRecommendations } from './features/recommendations/panel.ts';
import { init as initSettings } from './features/settings/panel.ts';

coordinateView();

let activePanel = 'closer';
let managerView: ManagerView = 'list';
let recommendationsView: RecommendationsView = 'priority';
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
const renderers: Partial<Record<string, () => void | Promise<void>>> = {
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

initPanelNav((panelName) => {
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
void snapshot.start();
