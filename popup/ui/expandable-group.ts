import type { Tab } from '@core/types';
import type {
  ActionLabel,
  GroupOptions,
  GroupState,
  RowOptions,
  TabGroup,
  WindowAction,
} from './list-types.d.ts';
import { groupTabsByWindow, windowHueForId } from '@core/windows';
import { memoizeNode, renderKeyedList, type NodeState } from './keyed-list.ts';
import { buildFavicon, buildTabRow, reuseTabRow } from './tab-row.ts';

type WindowSection = { id: number; hue: number; label: string; members?: Tab[] };
type SectionState = NodeState & { actions?: WindowAction[] };

function buildActionButton(action: ActionLabel, onClick: (event: MouseEvent) => void) {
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

function actionInputs(actions: ActionLabel[]) {
  return actions.flatMap((action) => [
    action.label,
    action.className,
    action.title,
    action.disabled,
    action.opensDialog,
  ]);
}

function renderSections(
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

function renderHeader(state: GroupState) {
  const {
    tabs,
    title = tabs[0]?.title ?? '',
    countLabel = '×' + tabs.length,
    headerIcon,
    headerActions = [],
    collapsible = true,
    classPrefix = 'tabset',
  } = state.options;
  const iconUrl =
    !state.options.renderItem && !headerIcon
      ? state.options.tabs.find((t) => !t.incognito && t.favIconUrl)?.favIconUrl
      : undefined;
  return memoizeNode(
    (state.header ??= {}),
    [title, headerIcon ?? iconUrl, countLabel, collapsible, ...actionInputs(headerActions)],
    () => {
      const el = document.createElement('div');
      el.className = classPrefix + '-header';
      const titleEl = document.createElement('div');
      titleEl.className = classPrefix + '-title';
      titleEl.title = titleEl.textContent = title;
      const count = document.createElement('div');
      count.className = classPrefix + '-count';
      count.textContent = countLabel;
      state.count = count;
      el.append(headerIcon ?? buildFavicon(iconUrl, { classPrefix }), titleEl, count);
      headerActions.forEach((action, i) => {
        el.appendChild(
          buildActionButton(action, (event) => {
            const current = state.options;
            if (current.headerActions) {
              current.headerActions[i]?.onClick?.({ event, tabs: current.tabs, groupEl: state.node });
            }
          }),
        );
      });
      if (collapsible) {
        const chevron = document.createElement('button');
        chevron.type = 'button';
        chevron.className = classPrefix + '-chevron group-toggle';
        chevron.setAttribute('aria-label', 'Toggle ' + title);
        el.appendChild(chevron);
        el.addEventListener('click', () => {
          setExpanded(state, !state.expanded);
          state.options.onExpandedChange?.(Boolean(state.expanded));
        });
        state.chevron = chevron;
      } else state.chevron = null;
      return el;
    },
  );
}

function removeTabRow(state: GroupState, row: HTMLElement) {
  if (!state.node.contains(row)) return;
  state.tabCount--;
  if (!state.tabCount || (state.options.removeGroupWhenSingle && state.tabCount === 1)) state.node.remove();
  else {
    row.remove();
    state.count.textContent = state.tabCount > 1 ? String(state.tabCount) : '';
  }
}

function renderRows(state: GroupState) {
  const { list, options } = state;
  if (options.renderItem) {
    renderKeyedList(list, options.tabs, (item) => item.id, options.renderItem);
    return;
  }
  if (options.renderContent) {
    const content = options.renderContent((state.content ??= {}));
    if (content !== list.firstElementChild) list.replaceChildren(content);
    return;
  }

  renderSections(list, options, (tab, rowState) => {
    const actions: RowOptions['actions'] = (options.rowActions?.(tab) ?? []).map((action) => ({
      ...action,
      onClick: (ctx) =>
        action.onClick?.({
          ...ctx,
          groupEl: state.node,
          countEl: state.count,
          removeTabRow: () => removeTabRow(state, ctx.rowEl),
        }),
    }));
    const props: RowOptions = { actions };
    if (options.onFocus) props.onFocus = options.onFocus;
    if (options.classPrefix !== undefined) props.classPrefix = options.classPrefix;
    if (options.renderTabRow) return options.renderTabRow(tab, props, rowState);
    return reuseTabRow(rowState, tab, () => buildTabRow(tab, props));
  });
}

function setExpanded(state: GroupState, expanded: boolean) {
  if (expanded && !state.rendered) {
    renderRows(state);
    state.rendered = true;
  }
  if (state.expanded === expanded) return;
  state.expanded = expanded;
  state.list.classList.toggle('open', expanded);
  state.header.node?.classList.toggle('expanded', expanded);
  if (state.chevron) {
    state.chevron.textContent = expanded ? '▾' : '▸';
    state.chevron.setAttribute('aria-expanded', String(expanded));
  }
}

export function buildExpandableGroup(options: GroupOptions, record: NodeState = {}): HTMLElement {
  // Initialize the persistent fields below before any click or lazy render.
  const state = record as GroupState;
  const { tabs, collapsible = true, initiallyExpanded = false, classPrefix = 'tabset' } = options;
  // Header actions and lazy contents must see the latest selection even if
  // both the group label and the number of tabs stayed the same.
  state.options = options;
  state.tabCount = tabs.length;
  state.rendered = false;
  const header = renderHeader(state);
  if (!state.node) {
    state.node = document.createElement('div');
    state.node.className = classPrefix + '-group';
    state.list = document.createElement('div');
    state.list.className = classPrefix + '-tab-list';
    state.node.append(header, state.list);
  } else if (state.node.firstElementChild !== header) {
    state.node.firstElementChild?.replaceWith(header);
    delete state.expanded;
  }
  const expanded = !collapsible || initiallyExpanded;
  if (!expanded && state.list.firstElementChild) {
    // A collapsed group can discard stale rows without rendering replacements.
    state.list.replaceChildren();
    delete state.content;
  }
  setExpanded(state, expanded);
  return state.node;
}
