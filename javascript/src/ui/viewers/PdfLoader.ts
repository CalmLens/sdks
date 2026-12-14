import type { PDFDocumentProxy } from "pdfjs-dist";
import { getPdfLoaders, warnMissingLibrary } from "../MediaLibraries";
import type { PdfAssetOptions } from "./ViewerAsset";

export type PdfJs = typeof import("pdfjs-dist");
export type PdfDocument = PDFDocumentProxy;

let loading: Promise<PdfJs> | undefined;

const configureWorker = (
  pdfjs: PdfJs,
  loaders: NonNullable<ReturnType<typeof getPdfLoaders>>,
  options: PdfAssetOptions,
) => {
  const workerSrc = options.workerSrc ?? loaders.workerSrc;
  if (workerSrc && pdfjs.GlobalWorkerOptions.workerSrc !== workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  } else if (
    !pdfjs.GlobalWorkerOptions.workerSrc &&
    loaders.worker &&
    !(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker
  ) {
    return Promise.resolve(loaders.worker()).then((worker) => {
      (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
      return pdfjs;
    });
  }
  return pdfjs;
};

/**
 * Loads the pdf.js the app registered with `enablePdf`, the first time a document viewer needs
 * it: never at import, so pages without documents never download it. With `workerSrc`, pdf.js
 * reads documents in a worker loaded from your app; otherwise the registered worker module is
 * loaded too and reads them on the main thread. Fails when the app registered no pdf.js.
 */
export const loadPdfJs = (options: PdfAssetOptions = {}): Promise<PdfJs> => {
  const loaders = getPdfLoaders();
  if (!loaders) {
    warnMissingLibrary("pdf");
    return Promise.reject(new Error("pdf.js isn't registered: call enablePdf first."));
  }
  loading ??= (async () => {
    const pdfjs = (await loaders.pdfjs()) as PdfJs;
    const workerSrc = options.workerSrc ?? loaders.workerSrc;
    if (workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
    else if (loaders.worker) {
      // pdf.js reads documents on the main thread through the worker module it finds here.
      (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = await loaders.worker();
    }
    return pdfjs;
  })().catch((error) => {
    // A failed download (offline, a stale deploy) may work next time.
    loading = undefined;
    throw error;
  });
  return loading.then((pdfjs) => configureWorker(pdfjs, loaders, options));
};

/** Opens a document from its URL with pdf.js, cancelling its download when `signal` aborts. */
export const openPdfDocument = async (
  url: string,
  options: PdfAssetOptions = {},
  signal?: AbortSignal,
): Promise<PdfDocument> => {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const pdfjs = await loadPdfJs(options);
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const task = pdfjs.getDocument({
    url,
    standardFontDataUrl: options.standardFontDataUrl,
    cMapUrl: options.cMapUrl,
    cMapPacked: options.cMapUrl ? true : undefined,
    wasmUrl: options.wasmUrl,
    // Only errors: warnings about missing fonts or decoders aren't the app's to fix.
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });
  const onAbort = () => {
    void task.destroy();
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    return await task.promise;
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
};
