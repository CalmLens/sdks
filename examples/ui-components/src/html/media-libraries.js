import { enableHls, enablePdf } from "calmlens/elements";

// Register once, before the components render. Each library loads only when a stream plays or a
// document is shown, so your app bundles without them.
enableHls(() => import("hls.js"));
enablePdf({
  pdfjs: () => import("pdfjs-dist"),
  worker: () => import("pdfjs-dist/build/pdf.worker.min.mjs"),
});
