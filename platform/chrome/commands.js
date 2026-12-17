/** @import { Commands, Handlers, Reply } from './command-types.js' */
/** @import { Progress } from '../../core/types.js' */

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
    chrome.runtime.sendMessage({ type: 'command-progress', requestId, percent }).catch(() => {});
  };
}

// Chrome 114 requires a synchronous listener returning true for deferred replies.
/** @param {Handlers} handlers */
export function registerCommands(handlers) {
  chrome.runtime.onMessage.addListener((request, sender, reply) => {
    if (sender.id !== chrome.runtime.id || !Object.hasOwn(handlers, request?.type)) return;
    const handler = handlers[/** @type {keyof Commands} */ (request.type)];
    if (!handler) return;
    /** @returns {Promise<Commands[keyof Commands]['result']>} */
    const run = () => handler(request, progressReporter(request.requestId));
    Promise.resolve().then(run).then(
      result => reply({ result }),
      error => reply({ error: error.message }),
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
  /**
   * @param {{ type?: string, requestId?: string, percent?: number }} message
   * @param {chrome.runtime.MessageSender} sender
   * @param {(value: null) => void} reply
   */
  function receive(message, sender, reply) {
    if (sender.id !== chrome.runtime.id || message?.type !== 'command-progress' ||
        message.requestId !== requestId) return;
    if (typeof message.percent === 'number') onProgress?.(message.percent);
    reply(null);
  }
  if (onProgress) chrome.runtime.onMessage.addListener(receive);
  try {
    /** @type {Reply<K>} */
    const response = await chrome.runtime.sendMessage({ ...payload, type, requestId });
    if ('error' in response) throw new Error(response.error);
    return response.result;
  } finally {
    if (onProgress) chrome.runtime.onMessage.removeListener(receive);
  }
}
