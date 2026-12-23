export type NodeState = { node?: HTMLElement; inputs?: readonly unknown[] };
type KeyedState<K = unknown> = NodeState & { key: K };

// Attach state to live nodes so switching views or showing an empty state
// also releases the old items, including their handlers and tab data.
const records = new WeakMap<Element, KeyedState>();

/** Reuse each child’s state while its key remains in the same list. */
export function renderKeyedList<T, K>(
  parent: HTMLElement,
  items: readonly T[],
  keyOf: (item: T) => K,
  render: (item: T, state: KeyedState<K>) => HTMLElement,
): void {
  const previous = new Map<unknown, KeyedState>();
  for (const node of parent.children) {
    const record = records.get(node);
    if (record) previous.set(record.key, record);
  }

  const nodes = items.map((item) => {
    const key = keyOf(item);
    // A reused record was indexed by this exact key.
    const record = (previous.get(key) ?? { key }) as KeyedState<K>;
    const node = render(item, record);
    records.set(node, record);
    record.node = node;
    return node;
  });

  if (!previous.size) {
    parent.replaceChildren(...nodes);
    return;
  }
  if (parent.children.length === nodes.length && nodes.every((node, i) => node === parent.children[i]))
    return;

  // Remove obsolete nodes first. A deletion should not move every following
  // sibling and blur its focused button.
  const keep = new Set<Element>(nodes);
  for (const node of [...parent.children]) {
    if (!keep.has(node)) node.remove();
  }
  nodes.forEach((node, index) => {
    const current = parent.children[index];
    if (current !== node) parent.insertBefore(node, current ?? null);
  });
}

/** Reuse the existing element when every input retains its value or object identity. */
export function memoizeNode(
  state: NodeState,
  inputs: readonly unknown[],
  create: () => HTMLElement,
): HTMLElement {
  const previous = state.inputs;
  if (state.node && previous?.length === inputs.length && inputs.every((value, i) => value === previous[i])) {
    return state.node;
  }
  const node = create();
  state.inputs = inputs;
  state.node = node;
  return node;
}
