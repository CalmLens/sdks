// Keeps a commenter's session in localStorage, one per site, so readers stay signed in across
// pages. Storage can be missing or refuse access (private windows, blocked site data): the widget
// then keeps the session only for the page's lifetime.

import type { CommenterSession } from "./Api";

/**
 * A saved session, with the name and picture of the sign-in token it was made from, so the widget
 * can tell when the site's sign-in changed them.
 */
export type SavedCommenterSession = CommenterSession & {
  token?: { name: string; avatarUrl: string | null };
};

const storageKey = (siteId: string) => `calmlens-comments:${siteId}`;

const storage = (): Storage | undefined => {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
};

/** The site's saved session, unless it has expired. */
export const readCommenterSession = (
  siteId: string,
  now = Date.now(),
): SavedCommenterSession | undefined => {
  try {
    const raw = storage()?.getItem(storageKey(siteId));
    if (!raw) return undefined;
    const session = JSON.parse(raw) as SavedCommenterSession;
    if (typeof session?.session !== "string" || typeof session.expiresAt !== "number") {
      return undefined;
    }
    return session.expiresAt > now ? session : undefined;
  } catch {
    return undefined;
  }
};

/** Saves the site's session, or forgets it with `undefined`. */
export const writeCommenterSession = (
  siteId: string,
  session: SavedCommenterSession | undefined,
) => {
  try {
    if (session) storage()?.setItem(storageKey(siteId), JSON.stringify(session));
    else storage()?.removeItem(storageKey(siteId));
  } catch {
    // Storage refused: the session lasts for this page only.
  }
};
