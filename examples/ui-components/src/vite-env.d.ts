/// <reference types="vite/client" />

// pdf.js's worker module ships no declarations; it's only handed to the SDK's enablePdf.
declare module "pdfjs-dist/build/pdf.worker.min.mjs" {
  export const WorkerMessageHandler: unknown;
}
