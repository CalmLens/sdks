// How the native chat, report dialog, photo editor and review queue run the app's callbacks.

/** A view's call to one of the app's callbacks: which one, and what it's given. */
export interface CallbackRequest {
  requestId: string;
  name: string;
  payload: Record<string, unknown>;
}

export type AppCallbacks = Record<string, ((payload: never) => unknown) | undefined>;

/** Hands a callback's answer to the view that's waiting: its value as JSON, or that it failed. */
export type ResolveCall = (
  requestId: string,
  value: string | null,
  failed: boolean,
  message: string | null,
) => Promise<void>;

/**
 * Runs the callback a view asked for, and hands back what it resolves to, or the message of the
 * error it threw for the view to show.
 */
export const runCallback = async (
  { requestId, name, payload }: CallbackRequest,
  callbacks: AppCallbacks,
  resolve: ResolveCall,
): Promise<void> => {
  let value: string;
  try {
    value = JSON.stringify((await callbacks[name]?.(payload as never)) ?? null);
  } catch (error) {
    return resolve(requestId, null, true, (error instanceof Error && error.message) || null);
  }
  return resolve(requestId, value, false, null);
};

/** The names of the callbacks the app gave, for a view to offer only what it can do. */
export const given = (callbacks: Record<string, unknown>): string[] =>
  Object.keys(callbacks).filter((name) => callbacks[name] !== undefined);

/** A date as the native views read it. */
export const milliseconds = (date: Date | string | number | undefined): number | undefined =>
  date === undefined ? undefined : new Date(date).getTime();
