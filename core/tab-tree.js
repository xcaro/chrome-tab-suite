/** @import { Tab } from './types.js' */
/** @typedef {{ tab: Tab, depth: number, contextOnly: boolean, size: number }} TreeRow */
/**
 * @typedef {object} TreeNode
 * @property {Tab} tab
 * @property {TreeNode[]} children
 * @property {boolean} included
 * @property {boolean} [visited]
 * @property {TreeNode | null} [parent]
 * @property {TreeRow} [row]
 * @property {number} [start]
 */

import { isHttpTab, isManagerTab } from './urls.js';
import { sameTabContext } from './tab-actions.js';
import { groupTabsByWindow } from './windows.js';

// Follow only live opener links. Ancestors outside the filter provide
// context, but never become matches or contribute to the Manager's action set.
/**
 * Return preorder rows per window. Each row’s size includes its descendants.
 * A context-only parent provides orientation when its children match the filter.
 * @param {Tab[]} allTabs
 * @param {Tab[]} [visibleTabs]
 */
export function buildTabTree(allTabs, visibleTabs = allTabs) {
  const matches = new Set(visibleTabs.map(tab => tab.id));
  /** @type {Map<number, TreeRow[]>} */
  const windows = new Map();
  for (const [windowId, tabs] of groupTabsByWindow(allTabs.filter(isManagerTab))) {
    if (!tabs.some(tab => matches.has(tab.id))) continue;
    /** @type {Map<number, TreeNode>} */
    const nodes = new Map();
    for (const tab of tabs.sort((a, b) => a.index - b.index)) {
      nodes.set(tab.id, { tab, children: [], included: false });
    }

    linkOpeners(nodes);
    for (const start of nodes.values()) {
      if (!matches.has(start.tab.id)) continue;
      for (let node = /** @type {TreeNode | null | undefined} */ (start); node && !node.included; node = node.parent) {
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

/** @param {Map<number, TreeNode>} nodes */
function linkOpeners(nodes) {
  for (const start of nodes.values()) {
    if (start.visited) continue;
    const path = [];
    /** @type {TreeNode | null | undefined} */
    let node = start;
    while (node && !node.visited) {
      node.visited = true;
      path.push(node);
      /** @type {TreeNode | undefined} */
      const parent = node.tab.openerTabId === undefined ? undefined : nodes.get(node.tab.openerTabId);
      // Blank and Chrome pages stay separate from web branches and their save/close actions.
      if (parent && isHttpTab(node.tab) && isHttpTab(parent.tab)
          && sameTabContext(parent.tab, node.tab)) node.parent = parent;
      node = node.parent;
    }
    // Only a link back into this path is a cycle. Keep each member as a root.
    const cycle = node ? path.indexOf(node) : -1;
    if (cycle >= 0) {
      for (let i = cycle; i < path.length; i++) path[i].parent = null;
    }
  }
}

// Preorder keeps each branch contiguous without recursion or deeply nested DOM.
/**
 * @param {TreeNode[]} roots
 * @param {Set<number>} matches
 */
function flatten(roots, matches) {
  /** @type {TreeRow[]} */
  const rows = [];
  const stack = roots.reverse();
  while (stack.length) {
    const node = /** @type {TreeNode} */ (stack.pop());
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
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
  return rows;
}
