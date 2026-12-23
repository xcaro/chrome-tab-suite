import type { Tab } from './types.d.ts';
import { isHttpTab, isManagerTab } from './urls.ts';
import { sameTabContext } from './tab-actions.ts';
import { groupTabsByWindow } from './windows.ts';

export type TreeRow = { tab: Tab; depth: number; contextOnly: boolean; size: number };
type TreeNode = {
  tab: Tab;
  children: TreeNode[];
  included: boolean;
  visited?: boolean;
  parent?: TreeNode | null;
  row?: TreeRow;
  start?: number;
};

// Follow only live opener links. Ancestors outside the filter provide
// context, but never become matches or contribute to the Manager's action set.
// Return preorder rows per window. Each row’s size includes its descendants.
// A context-only parent provides orientation when its children match the filter.
export function buildTabTree(allTabs: readonly Tab[], visibleTabs: readonly Tab[] = allTabs) {
  const matches = new Set(visibleTabs.map((tab) => tab.id));
  const windows = new Map<number, TreeRow[]>();
  for (const [windowId, tabs] of groupTabsByWindow(allTabs.filter(isManagerTab))) {
    if (!tabs.some((tab) => matches.has(tab.id))) continue;
    const nodes = new Map<number, TreeNode>();
    for (const tab of tabs.sort((a, b) => a.index - b.index)) {
      nodes.set(tab.id, { tab, children: [], included: false });
    }

    linkOpeners(nodes);
    for (const start of nodes.values()) {
      if (!matches.has(start.tab.id)) continue;
      for (let node: TreeNode | null | undefined = start; node && !node.included; node = node.parent) {
        node.included = true;
      }
    }

    const roots = [];
    for (const node of nodes.values()) {
      if (!node.included) continue;
      if (node.parent) node.parent.children.push(node);
      else roots.push(node);
    }
    windows.set(windowId, flatten(roots, matches));
  }
  return windows;
}

function linkOpeners(nodes: Map<number, TreeNode>) {
  for (const start of nodes.values()) {
    if (start.visited) continue;
    const path = [];
    let node: TreeNode | null | undefined = start;
    while (node && !node.visited) {
      node.visited = true;
      path.push(node);
      const parent: TreeNode | undefined =
        node.tab.openerTabId === undefined ? undefined : nodes.get(node.tab.openerTabId);
      // Blank and Chrome pages stay separate from web branches and their save/close actions.
      if (parent && isHttpTab(node.tab) && isHttpTab(parent.tab) && sameTabContext(parent.tab, node.tab))
        node.parent = parent;
      node = node.parent;
    }
    // Only a link back into this path is a cycle. Keep each member as a root.
    const cycle = node ? path.indexOf(node) : -1;
    if (cycle >= 0) {
      for (const member of path.slice(cycle)) member.parent = null;
    }
  }
}

// Preorder keeps each branch contiguous without recursion or deeply nested DOM.
function flatten(roots: TreeNode[], matches: Set<number>) {
  const rows: TreeRow[] = [];
  const stack = roots.reverse();
  let node;
  while ((node = stack.pop())) {
    if (node.row && node.start !== undefined) {
      node.row.size = rows.length - node.start;
      continue;
    }
    const { tab } = node;
    const depth = node.parent?.row ? node.parent.row.depth + 1 : 0;
    node.start = rows.length;
    node.row = { tab, depth, contextOnly: !matches.has(tab.id), size: 1 };
    rows.push(node.row);
    stack.push(node);
    for (const child of node.children.reverse()) stack.push(child);
  }
  return rows;
}
