---
"@calmlens/sdk": patch
---

The UI no longer imports `hls.js` or `pdfjs-dist` itself, so `calmlens/elements`, `calmlens/react`, `calmlens/vue` and `calmlens/svelte` bundle without them installed. Apps that play adaptive streams or show PDF pages register them once with `enableHls(() => import("hls.js"))` and `enablePdf({ pdfjs: () => import("pdfjs-dist"), worker: () => import("pdfjs-dist/build/pdf.worker.min.mjs") })`. Without them, videos play their file in browsers that don't play HLS natively, and the document viewer links to the PDF.
