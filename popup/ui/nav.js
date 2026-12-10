export function initPanelNav(onNavigate) {
  const buttons = [...document.querySelectorAll('button[data-panel]')];
  const panels = [...document.querySelectorAll('.panel')];

  for (const button of buttons) {
    button.addEventListener('click', () => {
      const panelName = button.dataset.panel;
      for (const entry of buttons) {
        const active = entry === button;
        entry.classList.toggle('active', active);
        entry.setAttribute('aria-current', String(active));
      }
      for (const panel of panels) panel.classList.toggle('active', panel.id === 'panel-' + panelName);
      onNavigate(panelName);
    });
  }
}
