export function initPanelNav(onNavigate) {
  const buttons = [...document.querySelectorAll('.tab-nav-btn')];
  const panels = [...document.querySelectorAll('.panel')];

  for (const button of buttons) {
    button.addEventListener('click', () => {
      const panelName = button.dataset.panel;
      for (const entry of buttons) entry.classList.toggle('active', entry === button);
      for (const panel of panels) panel.classList.toggle('active', panel.id === 'panel-' + panelName);
      onNavigate(panelName);
    });
  }
}
