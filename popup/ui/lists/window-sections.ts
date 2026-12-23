import type { Tab } from '@core/types';
import type { TabGroup, WindowAction } from './list-types.d.ts';
import { actionInputs, buildActionButton } from './action-button.ts';
import { groupTabsByWindow, windowHueForId } from '@core/windows';
import { memoizeNode, renderKeyedList, type NodeState } from './keyed-list.ts';

type WindowSection = { id: number; hue: number; label: string; members?: Tab[] };
type SectionState = NodeState & { actions?: WindowAction[] };

export function renderSections(
  list: HTMLElement,
  { tabs, windowNames, windowActions }: TabGroup,
  renderRow: (tab: Tab, state: NodeState) => HTMLElement,
) {
  if (!windowNames) {
    renderKeyedList(list, tabs, (tab) => tab.id, renderRow);
    return;
  }

  const sections: WindowSection[] = [];
  for (const [id, members] of groupTabsByWindow(tabs)) {
    const hue = windowHueForId(windowNames, id);
    const label = windowNames.get(id) ?? 'W?';
    sections.push({ id, hue, label }, { id, hue, label, members });
  }
  renderKeyedList(
    list,
    sections,
    (item) => (item.members ? item.id : 'divider-' + item.id),
    ({ id, hue, label, members }, state: SectionState) => {
      if (members) {
        const block = state.node ?? document.createElement('div');
        block.className = 'window-block';
        block.style.setProperty('--w-hue', String(hue));
        renderKeyedList(block, members, (tab) => tab.id, renderRow);
        return block;
      }
      state.actions = windowActions?.(id, label) ?? [];
      return memoizeNode(state, [label, hue, ...actionInputs(state.actions)], () => {
        const divider = document.createElement('div');
        divider.className = 'window-divider';
        divider.textContent = label;
        divider.style.setProperty('--w-hue', String(hue));
        state.actions?.forEach((action, i) => {
          divider.appendChild(buildActionButton(action, (event) => state.actions?.[i]?.onClick?.({ event })));
        });
        return divider;
      });
    },
  );
}
