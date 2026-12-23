/** @import { Commands, Handlers } from '@platform/command-types' */
/** @import { Progress } from '@core/types' */
/** @import { Request } from '@platform/contracts' */

import { messaging } from '@platform/driver';

// A closed popup cannot receive progress. The worker must still finish the operation.
/**
 * @param {string | undefined} requestId
 * @returns {Progress}
 */
function progressReporter(requestId) {
  /** @type {number | undefined} */
  let previous;
  return percent => {
    if (!requestId || percent === previous) return;
    previous = percent;
    messaging.progress({ type: 'command-progress', requestId, percent }).catch(() => {});
  };
}

/** @param {Handlers} handlers */
export function registerCommands(handlers) {
  /**
   * @template {keyof Commands} K
   * @param {Request<K>} request
   */
  function dispatch(request) {
    const handler = handlers[request.type];
    if (!handler) return;
    return Promise.resolve().then(() => handler(request, progressReporter(request.requestId)));
  }

  return messaging.listen((request, reply) => {
    if (typeof request?.type !== 'string' || request.type === 'command-progress' ||
        !Object.hasOwn(handlers, request.type)) return;
    const pending = dispatch(request);
    if (!pending) return;
    pending.then(
      result => reply({ result }),
      error => reply({ error: error?.message ?? String(error) }),
    );
    return true;
  });
}

/**
 * Send a typed command and remove its progress listener on either outcome.
 * @template {keyof Commands} K
 * @param {K} type
 * @param {Commands[K]['payload']} payload
 * @param {Progress} [onProgress]
 * @returns {Promise<Commands[K]['result']>}
 */
export async function runCommand(type, payload, onProgress) {
  const requestId = onProgress && crypto.randomUUID();
  const unsubscribe = onProgress && messaging.listen((message, reply) => {
    if (message?.type !== 'command-progress' || message.requestId !== requestId) return;
    if (typeof message.percent === 'number') onProgress(message.percent);
    reply(null);
  });
  try {
    const response = await messaging.send({ ...payload, type, requestId });
    if ('error' in response) throw new Error(response.error);
    return response.result;
  } finally {
    unsubscribe?.();
  }
}
