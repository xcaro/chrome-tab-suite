// Chrome 114 requires a synchronous listener returning true for deferred replies.
export function registerCommands(handlers) {
  chrome.runtime.onMessage.addListener((request, sender, reply) => {
    if (sender.id !== chrome.runtime.id || !Object.hasOwn(handlers, request?.type)) return;
    Promise.resolve().then(() => handlers[request.type](request)).then(
      result => reply({ result }),
      error => reply({ error: error.message }),
    );
    return true;
  });
}

export async function runCommand(type, payload) {
  const response = await chrome.runtime.sendMessage({ ...payload, type });
  if (response.error) throw new Error(response.error);
  return response.result;
}
