// The optional libraries the media components play streams and show PDF pages with. The SDK never
// imports them itself, so apps that don't use them bundle without them installed: an app that
// does registers each one with an `import()` of its own, which its bundler resolves.

/** Loads hls.js, as `() => import("hls.js/light")` (or `"hls.js"`) does. */
export type HlsLoader = () => Promise<{ default: unknown }>;

/** Loads pdf.js and, optionally, its worker module. */
export interface PdfLoaders {
  /** Loads pdf.js, as `() => import("pdfjs-dist")` does. */
  pdfjs: () => Promise<unknown>;
  /**
   * Loads pdf.js's worker module, as `() => import("pdfjs-dist/build/pdf.worker.min.mjs")` does,
   * for reading documents on the main thread when a viewer's `pdf.workerSrc` isn't set. Leave it
   * out when every document viewer sets `workerSrc`.
   */
  worker?: () => Promise<unknown>;
  /** Default worker script URL registered alongside `pdfjs` (overridden by `pdf.workerSrc`). */
  workerSrc?: string;
}

let hls: HlsLoader | undefined;
let pdf: PdfLoaders | undefined;
const warned = new Set<string>();

/** Warns the developer once per library that a component needed it before it was registered. */
export const warnMissingLibrary = (name: "hls" | "pdf") => {
  if (warned.has(name)) return;
  warned.add(name);
  console.warn(
    name === "hls"
      ? "CalmLens: this video has an adaptive stream, but hls.js isn't registered, so it plays the rendered file. Register hls.js with enableHls to stream it."
      : "CalmLens: pdf.js isn't registered, so the document viewer links to the file. Register pdf.js with enablePdf to show its pages.",
  );
};

/**
 * Lets the video and audio components play adaptive streams through hls.js in browsers that
 * don't play HLS themselves (all but Safari and iOS). Without it they play the rendered file
 * there. Call it once, before the components render; hls.js downloads only when a stream plays.
 */
export const enableHls = (load: HlsLoader): void => {
  hls = load;
};

/**
 * Lets the document viewer show PDF pages with pdf.js. Without it the viewer links to the file.
 * Call it once, before the viewers render; pdf.js downloads only when a document opens.
 */
export const enablePdf = (loaders: PdfLoaders): void => {
  pdf = loaders;
};

/** The registered hls.js loader, if any. */
export const getHlsLoader = (): HlsLoader | undefined => hls;

/** The registered pdf.js loaders, if any. */
export const getPdfLoaders = (): PdfLoaders | undefined => pdf;

/** Clears recorded one-time missing-library warnings (for tests). */
export const resetMissingLibraryWarnings = (): void => {
  warned.clear();
};
