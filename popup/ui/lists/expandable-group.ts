import type { Action, GroupDisplay } from './list-types.d.ts';
import { actionInputs, buildActionButton } from './action-button.ts';
import { memoizeNode, type NodeState } from './keyed-list.ts';
import { buildFavicon } from './tab-row.ts';

type GroupOptions<T> = GroupDisplay & {
  title: string;
  items: T[];
  iconUrl?: string | undefined;
  headerActions?: Action<{ event: MouseEvent; groupEl: HTMLElement }>[];
  renderContent: (
    list: HTMLElement,
    items: T[],
    elements: { groupEl: HTMLElement; countEl: HTMLElement },
  ) => void;
};

type GroupState<T> = {
  options: GroupOptions<T>;
  node: HTMLElement;
  list: HTMLElement;
  header: NodeState;
  count: HTMLElement;
  chevron?: HTMLButtonElement | null;
  rendered: boolean;
  expanded?: boolean;
};

function renderHeader<T>(state: GroupState<T>) {
  const {
    items,
    title,
    iconUrl,
    countLabel = '×' + items.length,
    headerIcon,
    headerActions = [],
    collapsible = true,
    classPrefix = 'tabset',
  } = state.options;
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
              current.headerActions[i]?.onClick?.({ event, groupEl: state.node });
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

function setExpanded<T>(state: GroupState<T>, expanded: boolean) {
  if (expanded && !state.rendered) {
    state.options.renderContent(state.list, state.options.items, {
      groupEl: state.node,
      countEl: state.count,
    });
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

export function buildExpandableGroup<T>(options: GroupOptions<T>, record: NodeState = {}): HTMLElement {
  // Initialize the persistent fields below before any click or lazy render.
  const state = record as GroupState<T>;
  const { collapsible = true, initiallyExpanded = false, classPrefix = 'tabset' } = options;
  // Header actions and lazy contents must see the latest selection even if
  // both the group label and the number of tabs stayed the same.
  state.options = options;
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
  }
  setExpanded(state, expanded);
  return state.node;
}
