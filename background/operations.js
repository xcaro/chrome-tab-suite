// Reserve the entire move before the first query. Disjoint windows can still run together.
/** @type {Set<number>} */
const busyWindows = new Set();

/**
 * @template T
 * @param {number[]} ids
 * @param {(claim: (id: number) => void) => Promise<T>} run
 * @returns {Promise<T>}
 */
export async function withWindows(ids, run) {
  /** @type {Set<number>} */
  const held = new Set();
  /** @param {number} id */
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

// Auto and manual passes must query again after the previous pass has removed its tabs.
/** @type {Promise<unknown>} */
let dedup = Promise.resolve();
/**
 * @template T
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
export function queueDedup(run) {
  const next = dedup.then(run);
  dedup = next.catch(() => {});
  return next;
}
