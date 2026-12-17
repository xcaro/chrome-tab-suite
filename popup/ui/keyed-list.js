// Attach state to live nodes so switching views or showing an empty state
// also releases the old items, including their handlers and tab data.
const records = new WeakMap();

export function renderKeyedList(parent, items, keyOf, render) {
  const previous = new Map();
  for (const node of parent.children) {
    const record = records.get(node);
    if (record) previous.set(record.key, record);
  }

  const nodes = items.map(item => {
    const key = keyOf(item);
    const record = previous.get(key) ?? { key };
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
  const keep = new Set(nodes);
  for (const node of [...parent.children]) {
    if (!keep.has(node)) node.remove();
  }
  nodes.forEach((node, index) => {
    const current = parent.children[index];
    if (current !== node) parent.insertBefore(node, current ?? null);
  });
}

export function memoizeNode(state, inputs, create) {
  if (state.inputs?.length === inputs.length && inputs.every((value, i) => value === state.inputs[i])) {
    return state.node;
  }
  const node = create();
  state.inputs = inputs;
  state.node = node;
  return node;
}
