import type { Tab, WindowNames } from '@core/types';
import type { NodeState } from './keyed-list.ts';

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

export type GroupDisplay = {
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
};
