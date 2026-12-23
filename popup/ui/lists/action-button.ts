import type { ActionLabel } from './list-types.d.ts';

export function buildActionButton(action: ActionLabel, onClick: (event: MouseEvent) => void) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = action.className;
  btn.textContent = action.label;
  btn.disabled = Boolean(action.disabled);
  if (action.opensDialog) btn.setAttribute('aria-haspopup', 'dialog');
  if (action.title) {
    btn.title = action.title;
    btn.setAttribute('aria-label', action.title);
  }
  btn.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick(event);
  });
  return btn;
}

export function actionInputs(actions: ActionLabel[]) {
  return actions.flatMap((action) => [
    action.label,
    action.className,
    action.title,
    action.disabled,
    action.opensDialog,
  ]);
}
