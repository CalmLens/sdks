// The pages the visual tests draw widgets in. Playwright loads this, so it imports nothing of the
// SDK, whose source Playwright's own loader can't read in every Node version.
export const NOW = Date.UTC(2026, 11, 3, 15, 30);

/** Paths a browser is given nothing for, so what loads later stays loading. */
export const HANGS =
  /\/(?:hls|index\.m3u8)$|document_\w+\/rendered|sound_waiting\/(?:rendered|info)$/;

/** Each state is drawn in all of these. */
export const ENVIRONMENTS = {
  wide: { width: 800 },
  phone: { width: 320 },
  dark: { width: 800, dark: true },
  rtl: { width: 800, dir: "rtl" },
} as const satisfies Record<string, { width: number; dark?: boolean; dir?: string }>;

export type Environment = keyof typeof ENVIRONMENTS;

/** A page may be darker or longer than the browser says, so each has its own size and language. */
export const pageHtml = (environment: Environment, body: string, script = "") => {
  const { width, dir = "ltr" } = { dir: undefined, ...ENVIRONMENTS[environment] };
  return `<!doctype html><html lang="en" dir="${dir ?? "ltr"}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/styles.css"><style>
:root { color-scheme: light dark; }
body { margin: 0; font: 16px/1.5 Arial, sans-serif; }
#stage { width: ${width - 32}px; padding: 16px; }
*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }
</style>${script}</head><body><div id="stage">${body}</div></body></html>`;
};
