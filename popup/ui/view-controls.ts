import { showToast } from './toast.ts';

export function bindViewControls<View extends string>(
  select: HTMLSelectElement,
  panelSwitch: HTMLElement,
  save: (value: string) => Promise<void>,
  subscribe: (listener: (view: View) => void) => void,
  onChange: (view: View) => void,
) {
  const initialValue = select.value;
  let currentView: View | undefined;

  const buttons = Array.from(select.options, (option) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.value = option.value;
    button.textContent = option.textContent;
    button.addEventListener('click', () => void saveView(button.value));
    return button;
  });
  panelSwitch.replaceChildren(...buttons);

  function apply(view: View) {
    currentView = select.value = view;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.value === view));
    onChange(view);
  }

  async function saveView(value: string) {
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
  select.addEventListener('change', () => void saveView(select.value));

  // A sync change may arrive before the initial preferences read finishes.
  return function load(view: View) {
    if (currentView === undefined) apply(view);
  };
}
