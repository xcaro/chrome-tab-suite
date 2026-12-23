import type { Tab, WindowNames } from '@core/types';
import type { Recommendation } from '@application/recommend-tabs';
import type { NodeState } from './keyed-list.ts';
import type { TreeView } from './tab-tree.ts';

export type ActionLabel = {
  label: string;
  className: string;
  title?: string;
  disabled?: boolean;
  opensDialog?: boolean;
};
export type Action<Context> = ActionLabel & { onClick?: (context: Context) => void };
export type RowClick = { tab: Tab; rowEl: HTMLElement; event: MouseEvent };
export type GroupRowClick = RowClick & {
  groupEl: HTMLElement;
  countEl: HTMLElement;
  removeTabRow: () => void;
};
export type WindowAction = Action<{ event: MouseEvent }>;
export type RowOptions = {
  actions?: Action<RowClick>[];
  onFocus?: (tab: Tab) => void;
  classPrefix?: string;
};

type GroupDisplay = {
  title?: string;
  countLabel?: string;
  headerIcon?: HTMLElement;
  collapsible?: boolean;
  initiallyExpanded?: boolean;
  classPrefix?: string;
  onExpandedChange?: (expanded: boolean) => void;
};

export type TabGroup = GroupDisplay & {
  tabs: Tab[];
  windowNames?: WindowNames;
  windowActions?: (id: number, label: string) => WindowAction[];
  headerActions?: Action<{ event: MouseEvent; tabs: Tab[]; groupEl: HTMLElement }>[];
  rowActions?: (tab: Tab) => Action<GroupRowClick>[];
  onFocus?: (tab: Tab) => void;
  removeGroupWhenSingle?: boolean;
  renderTabRow?: (tab: Tab, props: RowOptions, state: NodeState) => HTMLElement;
  renderContent?: (view: TreeView) => HTMLElement;
  renderItem?: never;
};

type RecommendationGroup = GroupDisplay & {
  tabs: Recommendation[];
  headerIcon: HTMLElement;
  renderItem: (item: Recommendation, state: NodeState & { checkbox?: HTMLInputElement }) => HTMLElement;
  headerActions?: never;
  removeGroupWhenSingle?: never;
};

export type GroupOptions = TabGroup | RecommendationGroup;

// Each group is initialized once, then its callbacks read the latest options.
export type GroupState = {
  options: GroupOptions;
  node: HTMLElement;
  list: HTMLElement;
  header: NodeState;
  count: HTMLElement;
  chevron?: HTMLButtonElement | null;
  content?: TreeView;
  tabCount: number;
  rendered: boolean;
  expanded?: boolean;
};
