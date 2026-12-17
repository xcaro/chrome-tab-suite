// A closed popup cannot receive progress. The worker must still finish the operation.
function progressReporter(requestId) {
  let previous;
  return percent => {
    if (!requestId || percent === previous) return;
    previous = percent;
    chrome.runtime.sendMessage({ type: 'command-progress', requestId, percent }).catch(() => {});
  };
}

// Chrome 114 requires a synchronous listener returning true for deferred replies.
export function registerCommands(handlers) {
  chrome.runtime.onMessage.addListener((request, sender, reply) => {
    if (sender.id !== chrome.runtime.id || !Object.hasOwn(handlers, request?.type)) return;
    Promise.resolve().then(() => handlers[request.type](request, progressReporter(request.requestId))).then(
      result => reply({ result }),
      error => reply({ error: error.message }),
    );
    return true;
  });
}

export async function runCommand(type, payload, onProgress) {
  const requestId = onProgress && crypto.randomUUID();
  function receive(message, sender, reply) {
    if (sender.id !== chrome.runtime.id || message?.type !== 'command-progress' ||
        message.requestId !== requestId) return;
    onProgress(message.percent);
    reply(null);
  }
  if (onProgress) chrome.runtime.onMessage.addListener(receive);
  try {
    const response = await chrome.runtime.sendMessage({ ...payload, type, requestId });
    if (response.error) throw new Error(response.error);
    return response.result;
  } finally {
    if (onProgress) chrome.runtime.onMessage.removeListener(receive);
  }
}
