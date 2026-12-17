// Reserve the entire move before the first query. Disjoint windows can still run together.
const busyWindows = new Set();

export async function withWindows(ids, run) {
  const held = new Set();
  function claim(id) {
    if (held.has(id)) return;
    if (busyWindows.has(id)) throw new Error('Tabs are already being arranged in this window.');
    held.add(id);
    busyWindows.add(id);
  }
  try {
    for (const id of ids) claim(id);
    return await run(claim);
  } finally {
    for (const id of held) busyWindows.delete(id);
  }
}
