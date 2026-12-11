// pdf.js's worker module ships no declarations; the tests only hand it to the SDK.
declare module "pdfjs-dist/build/pdf.worker.min.mjs" {
  export const WorkerMessageHandler: unknown;
}
