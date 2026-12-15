// The human check: a Cloudflare Turnstile challenge for the email sign-in (`discussion-sign-in`) or, when
// the site checks visitors, before posting (`discussion-post`). It runs in a CalmLens CDN page
// (`<cdnBaseUrl>/embed/human-check`) shown in an iframe, so CalmLens's own Turnstile key works on any
// site. The page sends each token to this page's origin by `postMessage`; the widget accepts only
// messages from the CDN's origin and its own frame. The frame takes no space unless Cloudflare
// needs the reader to interact (`interactive`). Where the CDN has no site key (local development),
// the page answers `not-required` and `token()` gives an empty token, which the widget doesn't send.

import type { HumanCheckAction, HumanCheckAppearance } from "../../contract/HumanCheck";
import { isSafeHttpUrl } from "../SafeUrl";

/** The CDN's base URL when the widget isn't given one. */
export const DEFAULT_COMMENTS_CDN_BASE_URL = "https://cdn.calmlens.com/v1";

/**
 * How long `token()` waits for the frame's page to say it has loaded. A page that never does was
 * blocked, by a Content Security Policy or an extension, and waiting longer won't help.
 */
const READY_TIMEOUT_MS = 10_000;
/** How long `token()` waits for the check before giving up, while it needs nobody's click. */
const TOKEN_TIMEOUT_MS = 15_000;
/** How long it waits once the check asks the visitor to interact, who may take their time. */
const INTERACTIVE_TIMEOUT_MS = 5 * 60_000;

type HumanCheckMessage =
  | { calmlensHumanCheck: 1; type: "token"; token: string }
  | {
      calmlensHumanCheck: 1;
      type: "ready" | "interactive" | "not-required" | "expired" | "error" | "timeout";
    };

const isHumanCheckMessage = (data: unknown): data is HumanCheckMessage =>
  typeof data === "object" &&
  data !== null &&
  (data as { calmlensHumanCheck?: unknown }).calmlensHumanCheck === 1 &&
  (((data as { type?: unknown }).type === "token" &&
    typeof (data as { token?: unknown }).token === "string") ||
    ["ready", "interactive", "not-required", "expired", "error", "timeout"].includes(
      (data as { type?: unknown }).type as string,
    ));

export class HumanCheckError extends Error {
  readonly code = "turnstile/failed";
}

/**
 * Starts the human check in `frame`, which the caller places in the page; `token()` waits for its
 * answer and rejects with a `HumanCheckError` when the check fails or doesn't answer in time. Moving
 * the frame reloads it, which starts the check again.
 */
export const renderHumanCheck = (options: {
  cdnBaseUrl?: string;
  theme: "light" | "dark";
  title: string;
  /** The Turnstile action the token is for; the CDN page's default is the email sign-in's. */
  action?: HumanCheckAction;
  /** `always` shows the check even when Cloudflare needs no click. */
  appearance?: HumanCheckAppearance;
  /** Called when the reader needs to see the check: Cloudflare wants a click, or it always shows. */
  onInteractive?: () => void;
}) => {
  const base = (options.cdnBaseUrl ?? DEFAULT_COMMENTS_CDN_BASE_URL).replace(/\/+$/, "");
  const url = new URL(
    `${base}/embed/human-check`,
    typeof location !== "undefined" ? location.href : undefined,
  );
  if (!isSafeHttpUrl(url.href)) {
    throw new HumanCheckError("The human check CDN URL must use http or https");
  }
  url.searchParams.set("origin", location.origin);
  url.searchParams.set("theme", options.theme);
  if (options.action) url.searchParams.set("action", options.action);
  if (options.appearance) url.searchParams.set("appearance", options.appearance);
  const cdnOrigin = url.origin;
  const frame = document.createElement("iframe");
  frame.setAttribute("data-cl-part", "comments-human-check");
  frame.src = url.href;
  frame.title = options.title;
  // The same scheme as the page inside, so the frame stays transparent.
  frame.style.colorScheme = options.theme;
  const showFrame = () => {
    frame.dataset.clInteractive = "";
    options.onInteractive?.();
  };
  if (options.appearance === "always") showFrame();

  let current: string | undefined;
  let notRequired = false;
  let failed = false;
  let interactive = false;
  let ready = false;
  type Waiter = {
    resolve: (token: string) => void;
    reject: (error: Error) => void;
    /** (Re)starts the waiter's deadline. */
    wait: (ms: number) => void;
  };
  const waiting = new Set<Waiter>();
  const settle = (result: { token: string } | { error: Error }) => {
    for (const waiter of waiting)
      "token" in result ? waiter.resolve(result.token) : waiter.reject(result.error);
    waiting.clear();
  };
  const onMessage = (event: MessageEvent) => {
    if (event.origin !== cdnOrigin || !frame.contentWindow || event.source !== frame.contentWindow)
      return;
    if (!isHumanCheckMessage(event.data)) return;
    if (event.data.type === "ready") {
      ready = true;
      if (!interactive) for (const waiter of waiting) waiter.wait(TOKEN_TIMEOUT_MS);
    } else if (event.data.type === "token") {
      current = event.data.token;
      failed = false;
      settle({ token: current });
    } else if (event.data.type === "not-required") {
      notRequired = true;
      settle({ token: "" });
    } else if (event.data.type === "interactive") {
      // The visitor has a challenge to answer now: give them time rather than fail mid-click.
      interactive = true;
      for (const waiter of waiting) waiter.wait(INTERACTIVE_TIMEOUT_MS);
      showFrame();
    } else if (event.data.type === "expired") {
      current = undefined;
    } else if (event.data.type === "timeout") {
      failed = true;
      settle({ error: new HumanCheckError("The human check timed out") });
    } else {
      failed = true;
      settle({ error: new HumanCheckError("The human check failed") });
    }
  };
  addEventListener("message", onMessage);

  return {
    frame,
    token: (): Promise<string> => {
      if (current) return Promise.resolve(current);
      if (notRequired) return Promise.resolve("");
      if (failed) return Promise.reject(new HumanCheckError("The human check failed"));
      return new Promise((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const waiter: Waiter = {
          resolve: (token) => {
            clearTimeout(timer);
            resolve(token);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
          wait: (ms) => {
            clearTimeout(timer);
            timer = setTimeout(() => {
              waiting.delete(waiter);
              if (!ready) {
                // Nobody else can see why: say so where the site's developer looks.
                console.warn(
                  `CalmLens: the human check frame from ${cdnOrigin} didn't load. If your page sets a Content Security Policy, allow frame-src ${cdnOrigin}.`,
                );
                reject(new HumanCheckError("The human check frame didn't load"));
              } else reject(new HumanCheckError("The human check didn't answer"));
            }, ms);
          },
        };
        waiter.wait(
          interactive ? INTERACTIVE_TIMEOUT_MS : ready ? TOKEN_TIMEOUT_MS : READY_TIMEOUT_MS,
        );
        waiting.add(waiter);
      });
    },
    /** Asks for a new answer: each token is good for one request. */
    reset: () => {
      current = undefined;
      failed = false;
      if (ready)
        frame.contentWindow?.postMessage({ calmlensHumanCheck: 1, type: "reset" }, cdnOrigin);
    },
    remove: () => {
      removeEventListener("message", onMessage);
      settle({ error: new HumanCheckError("The human check was closed") });
      frame.remove();
    },
  };
};

export type HumanCheck = ReturnType<typeof renderHumanCheck>;
