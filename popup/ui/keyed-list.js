/** @typedef {{ node?: HTMLElement, inputs?: unknown[] }} NodeState */
/** @typedef {NodeState & { key: unknown }} KeyedState */

// Attach state to live nodes so switching views or showing an empty state
// also releases the old items, including their handlers and tab data.
/** @type {WeakMap<Element, KeyedState>} */
const records = new WeakMap();

/**
 * Reuse each child’s state while its key remains in the same list.
 * @template T, K
 * @param {HTMLElement} parent
 * @param {T[]} items
 * @param {(item: T) => K} keyOf
 * @param {(item: T, state: NodeState & { key: K }) => HTMLElement} render
 */
export function renderKeyedList(parent, items, keyOf, render) {
  /** @type {Map<unknown, KeyedState>} */
  const previous = new Map();
  for (const node of parent.children) {
    const record = records.get(node);
    if (record) previous.set(record.key, record);
  }

  const nodes = items.map(item => {
    const key = keyOf(item);
    const record = /** @type {NodeState & { key: K }} */ (previous.get(key) ?? { key });
    const node = render(item, record);
    records.set(node, record);
    record.node = node;
    return node;
  });

  if (!previous.size) {
    parent.replaceChildren(...nodes);
    return;
  }
  if (parent.children.length === nodes.length && nodes.every((node, i) => node === parent.children[i])) return;

  // Remove obsolete nodes first. A deletion should not move every following
  // sibling and blur its focused button.
  /** @type {Set<Element>} */
  const keep = new Set(nodes);
  for (const node of [...parent.children]) {
    if (!keep.has(node)) node.remove();
  }
  nodes.forEach((node, index) => {
    const current = parent.children[index];
    if (current !== node) parent.insertBefore(node, current ?? null);
  });
}

/**
 * Reuse the existing element when every input retains its value or object identity.
 * @param {NodeState} state
 * @param {unknown[]} inputs
 * @param {() => HTMLElement} create
 */
export function memoizeNode(state, inputs, create) {
  const previous = state.inputs;
  if (state.node && previous?.length === inputs.length && inputs.every((value, i) => value === previous[i])) {
    return state.node;
  }
  const node = create();
  state.inputs = inputs;
  state.node = node;
  return node;
}
