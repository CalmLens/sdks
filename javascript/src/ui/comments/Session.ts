// Keeps an author's session in localStorage, one per project, so readers stay signed in across
// pages. Storage can be missing or refuse access (private windows, blocked project data): the widget
// then keeps the session only for the page's lifetime.

import type { WidgetAuthorSession } from "./Api";

/**
 * A saved session, with the name and picture of the sign-in token it was made from, so the widget
 * can tell when the project's sign-in changed them.
 */
export type SavedAuthorSession = WidgetAuthorSession & {
  token?: { name: string; avatarUrl: string | null; verified?: boolean | string[] };
};

const storageKey = (projectId: string) => `calmlens-comments:${projectId}`;

const storage = (): Storage | undefined => {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
};

/** The project's saved session, unless it has expired. */
export const readAuthorSession = (
  projectId: string,
  now = Date.now(),
): SavedAuthorSession | undefined => {
  try {
    const raw = storage()?.getItem(storageKey(projectId));
    if (!raw) return undefined;
    const session = JSON.parse(raw) as SavedAuthorSession;
    if (
      typeof session?.session !== "string" ||
      typeof session.expiresAt !== "number" ||
      typeof session.author?.authorId !== "string"
    ) {
      return undefined;
    }
    return session.expiresAt > now ? session : undefined;
  } catch {
    return undefined;
  }
};

/** Saves the project's session, or forgets it with `undefined`. */
export const writeAuthorSession = (projectId: string, session: SavedAuthorSession | undefined) => {
  try {
    if (session) storage()?.setItem(storageKey(projectId), JSON.stringify(session));
    else storage()?.removeItem(storageKey(projectId));
  } catch {
    // Storage refused: the session lasts for this page only.
  }
};

const signedOutKey = (projectId: string) => `calmlens-comments:${projectId}:signed-out`;

/**
 * Whether the reader signed out or deleted their account on this project, so the widget doesn't sign
 * them in again from your page's token until they press Sign in.
 */
export const readSignedOut = (projectId: string): boolean => {
  try {
    return Boolean(storage()?.getItem(signedOutKey(projectId)));
  } catch {
    return false;
  }
};

/**
 * The author ID of the reader who signed out or deleted their account on this project, or `null`
 * when signed-out was stored without an author ID (or the reader is not signed out).
 */
export const readSignedOutAuthor = (projectId: string): string | null => {
  try {
    const raw = storage()?.getItem(signedOutKey(projectId));
    return raw && raw !== "1" ? raw : null;
  } catch {
    return null;
  }
};

export const writeSignedOut = (projectId: string, signedOut: boolean | string) => {
  try {
    if (typeof signedOut === "string" && signedOut) {
      storage()?.setItem(signedOutKey(projectId), signedOut);
    } else if (signedOut) {
      storage()?.setItem(signedOutKey(projectId), "1");
    } else {
      storage()?.removeItem(signedOutKey(projectId));
    }
  } catch {
    // Storage refused: it lasts for this page only.
  }
};

/**
 * Listens for cross-tab sign-out / session changes for `projectId` via the `storage` event.
 */
export const subscribeAuthorSession = (
  projectId: string,
  onChange: (session: SavedAuthorSession | undefined) => void,
): (() => void) => {
  if (typeof window === "undefined") return () => {};
  const key = storageKey(projectId);
  const signedOut = signedOutKey(projectId);
  const handler = (event: StorageEvent) => {
    if (event.key !== key && event.key !== signedOut && event.key !== null) return;
    onChange(readAuthorSession(projectId));
  };
  window.addEventListener("storage", handler);
  return () => window.removeEventListener("storage", handler);
};
