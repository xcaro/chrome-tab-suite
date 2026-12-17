import { isHttpTab, isManagerTab } from './urls.js';
import { groupTabsByWindow } from './windows.js';

// Follow only Chrome's live opener links. Ancestors outside the filter provide
// context, but never become matches or contribute to the Manager's action set.
export function buildTabTree(allTabs, visibleTabs = allTabs) {
  const matches = new Set(visibleTabs.map(tab => tab.id));
  const windows = new Map();
  for (const [windowId, tabs] of groupTabsByWindow(allTabs.filter(isManagerTab))) {
    if (!tabs.some(tab => matches.has(tab.id))) continue;
    const nodes = new Map();
    for (const tab of tabs.sort((a, b) => a.index - b.index)) {
      nodes.set(tab.id, { tab, children: [], included: false });
    }

    linkOpeners(nodes);
    for (const start of nodes.values()) {
      if (!matches.has(start.tab.id)) continue;
      for (let node = start; node && !node.included; node = node.parent) {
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

function linkOpeners(nodes) {
  for (const start of nodes.values()) {
    if (start.visited) continue;
    const path = [];
    let node = start;
    while (node && !node.visited) {
      node.visited = true;
      path.push(node);
      const parent = nodes.get(node.tab.openerTabId);
      // Blank and Chrome pages stay separate from web branches and their save/close actions.
      if (parent && isHttpTab(node.tab) && isHttpTab(parent.tab)
          && Boolean(parent.tab.incognito) === Boolean(node.tab.incognito)) node.parent = parent;
      node = node.parent;
    }
    // Only a link back into this path is a cycle. Keep each member as a root.
    const cycle = path.indexOf(node);
    if (cycle >= 0) {
      for (let i = cycle; i < path.length; i++) path[i].parent = null;
    }
  }
}

// Preorder keeps each branch contiguous without recursion or deeply nested DOM.
function flatten(roots, matches) {
  const rows = [];
  const stack = roots.reverse();
  while (stack.length) {
    const node = stack.pop();
    if (node.row) {
      node.row.size = rows.length - node.start;
      continue;
    }
    const { tab } = node;
    const depth = node.parent ? node.parent.row.depth + 1 : 0;
    node.start = rows.length;
    node.row = { tab, depth, contextOnly: !matches.has(tab.id), size: 1 };
    rows.push(node.row);
    stack.push(node);
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
  return rows;
}
