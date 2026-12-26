// Runs a case's widget live, in the page a visual test opens.
import { attach, enableHls, enablePdf } from "../../src/ui";
import { CASES } from "./cases";

declare global {
  interface Window {
    show(widget: string, name: string): void;
  }
}

enableHls(() => import("hls.js"));
enablePdf({
  pdfjs: () => import("pdfjs-dist"),
  worker: () => import("pdfjs-dist/build/pdf.worker.min.mjs"),
});

window.show = (widget, name) => {
  const { widget: token, options } = CASES[widget]![name]!;
  attach(document.getElementById("host")!, token, options as never);
};
