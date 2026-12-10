// Keeps a commenter's session in localStorage, one per site, so readers stay signed in across
// pages. Storage can be missing or refuse access (private windows, blocked site data): the widget
// then keeps the session only for the page's lifetime.

import type { CommenterSession } from "./Api";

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
): CommenterSession | undefined => {
  try {
    const raw = storage()?.getItem(storageKey(siteId));
    if (!raw) return undefined;
    const session = JSON.parse(raw) as CommenterSession;
    if (typeof session?.session !== "string" || typeof session.expiresAt !== "number") {
      return undefined;
    }
    return session.expiresAt > now ? session : undefined;
  } catch {
    return undefined;
  }
};

/** Saves the site's session, or forgets it with `undefined`. */
export const writeCommenterSession = (siteId: string, session: CommenterSession | undefined) => {
  try {
    if (session) storage()?.setItem(storageKey(siteId), JSON.stringify(session));
    else storage()?.removeItem(storageKey(siteId));
  } catch {
    // Storage refused: the session lasts for this page only.
  }
};
