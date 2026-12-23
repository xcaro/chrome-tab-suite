import type { Commands, Handlers } from '@platform/command-types';
import type { Progress } from '@core/types';
import type { Request } from '@platform/contracts';
import { messaging } from '@platform/driver';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

// A closed popup cannot receive progress. The worker must still finish the operation.
function progressReporter(requestId: string | undefined): Progress {
  let previous: number | undefined;
  return (percent) => {
    if (!requestId || percent === previous) return;
    previous = percent;
    messaging.progress({ type: 'command-progress', requestId, percent }).catch(() => {});
  };
}

export function registerCommands(handlers: Handlers) {
  function dispatch<K extends keyof Commands>(request: Request<K>) {
    const handler = handlers[request.type];
    if (!handler) return;
    return Promise.resolve().then(() => handler(request, progressReporter(request.requestId)));
  }

  return messaging.listen((request, reply) => {
    if (
      !isRecord(request) ||
      typeof request.type !== 'string' ||
      request.type === 'command-progress' ||
      !Object.hasOwn(handlers, request.type)
    )
      return;
    // The driver checks sender identity. Dispatch only registered names and let each handler
    // validate the fields of its own payload.
    const pending = dispatch(request as Request<keyof Commands>);
    if (!pending) return;
    pending.then(
      (result) => reply({ result }),
      (error: unknown) =>
        reply({
          error: isRecord(error) && typeof error.message === 'string' ? error.message : String(error),
        }),
    );
    return true;
  });
}

// Send a typed command and remove its progress listener on either outcome.
export async function runCommand<K extends keyof Commands>(
  type: K,
  payload: Commands[K]['payload'],
  onProgress?: Progress,
): Promise<Commands[K]['result']> {
  const requestId = onProgress && crypto.randomUUID();
  const unsubscribe =
    onProgress &&
    messaging.listen((message, reply) => {
      if (!isRecord(message) || message.type !== 'command-progress' || message.requestId !== requestId)
        return;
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
