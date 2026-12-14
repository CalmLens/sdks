/**
 * The headers a token request to your own server sends: JSON, plus the page's CSRF token when the
 * endpoint is on the page's own origin and the page declares one in
 * `<meta name="csrf-token" content="…">`, as Rails and Laravel do. Both frameworks read it from the
 * `X-CSRF-Token` header, so `tokenUrl` works with their CSRF protection on. The token is never sent
 * to another origin.
 */
export const tokenRequestHeaders = (tokenUrl: string): Record<string, string> => {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (typeof document === "undefined" || typeof location === "undefined") return headers;
  let sameOrigin = false;
  if (location.origin === "null") {
    const baseHref = document.querySelector<HTMLBaseElement>("base[href]")?.getAttribute("href");
    if (!baseHref) {
      sameOrigin =
        tokenUrl.trim() === tokenUrl && !/^([a-z][a-z\d+.-]*:|\/\/|\/\\|\\\\)/i.test(tokenUrl);
    }
  } else {
    try {
      const base = document.baseURI || location.href;
      sameOrigin = new URL(tokenUrl, base).origin === location.origin;
    } catch {
      return headers;
    }
  }
  const csrf = document
    .querySelector<HTMLMetaElement>('meta[name="csrf-token"]')
    ?.getAttribute("content");
  if (sameOrigin && csrf) headers["x-csrf-token"] = csrf;
  return headers;
};
