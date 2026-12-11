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

const signedOutKey = (siteId: string) => `calmlens-comments:${siteId}:signed-out`;

/**
 * Whether the reader signed out or deleted their account on this site, so the widget doesn't sign
 * them in again from your page's token until they press Sign in.
 */
export const readSignedOut = (siteId: string): boolean => {
  try {
    return storage()?.getItem(signedOutKey(siteId)) === "1";
  } catch {
    return false;
  }
};

export const writeSignedOut = (siteId: string, signedOut: boolean) => {
  try {
    if (signedOut) storage()?.setItem(signedOutKey(siteId), "1");
    else storage()?.removeItem(signedOutKey(siteId));
  } catch {
    // Storage refused: it lasts for this page only.
  }
};
