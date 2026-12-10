// Cloudflare Turnstile for the email sign-in: the script loads only when a reader starts signing
// in by email, and only when the widget has a Turnstile site key.

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      callback: (token: string) => void;
      "error-callback"?: () => void;
      "expired-callback"?: () => void;
    },
  ): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let loading: Promise<TurnstileApi> | undefined;

/** Loads Turnstile's script once per page. */
export const loadTurnstile = (): Promise<TurnstileApi> => {
  const existing = (globalThis as { turnstile?: TurnstileApi }).turnstile;
  if (existing) return Promise.resolve(existing);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.addEventListener("load", () => {
      const api = (globalThis as { turnstile?: TurnstileApi }).turnstile;
      if (api) resolve(api);
      else reject(new Error("Turnstile didn't load"));
    });
    script.addEventListener("error", () => {
      loading = undefined;
      reject(new Error("Turnstile didn't load"));
    });
    document.head.append(script);
  });
  return loading;
};

/** A Turnstile challenge rendered into `container`; `token()` waits for its answer. */
export const renderTurnstile = async (container: HTMLElement, siteKey: string) => {
  const api = await loadTurnstile();
  let current: string | undefined;
  let waiting: ((token: string) => void) | undefined;
  const id = api.render(container, {
    sitekey: siteKey,
    action: "comment-sign-in",
    callback: (token) => {
      current = token;
      waiting?.(token);
      waiting = undefined;
    },
    "expired-callback": () => {
      current = undefined;
    },
  });
  return {
    token: (): Promise<string> =>
      current ? Promise.resolve(current) : new Promise((resolve) => (waiting = resolve)),
    /** Asks for a new answer: each token is good for one request. */
    reset: () => {
      current = undefined;
      api.reset(id);
    },
    remove: () => api.remove(id),
  };
};
