import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { Component } from "svelte";
import { render } from "svelte/server";
import { createSSRApp, h } from "vue";
import { renderToString as renderVue } from "vue/server-renderer";
import { registerBindings } from "./compile-bindings";

if (typeof document !== "undefined" || typeof window !== "undefined")
  throw Error("Expected a server runtime");
// The output is JSON, and Angular logs that it's in development.
console.log = console.error;
let requests = 0;
globalThis.fetch = (async () => {
  requests++;
  throw Error("Unexpected request");
}) as unknown as typeof fetch;
await registerBindings("server");
const react = await import("../src/react");
const vue = await import("../src/vue");
const svelte = await import("../src/svelte/index.js");
const elements = await import("../src/elements");
type Render = (name: string, props: Record<string, unknown>) => Promise<string>;
/** Solid's and Angular's, whose components are compiled first. */
const compiled: Render[] = [];
// A test that needs neither doesn't wait for them
if (!process.argv.includes("--without-compiled")) {
  const { loadSolid } = await import("./solid");
  for (const version of [2, 1] as const) {
    const { components, core, web } = await loadSolid(version, "ssr");
    compiled.push(async (name, props) =>
      web.renderToString(() => core.createComponent(components[name], props)),
    );
  }
  const { appOf, browser, serverApp } = await import("./angular");
  const { provideServerRendering, renderApplication } = await serverApp();
  // What the server puts in the page's body: the app, and what hydrating it needs
  compiled.push(async (name, props) => {
    const App = appOf(name, props);
    const providers = [provideServerRendering(), browser.provideClientHydration()];
    const page: string = await renderApplication(
      (context: unknown) => browser.bootstrapApplication(App, { providers }, context),
      { document: "<html><head></head><body><app-root></app-root></body></html>", url: "/" },
    );
    return page.replace(/^[\s\S]*<body[^>]*>|<\/body>[\s\S]*$/g, "");
  });
}
type Name = keyof typeof react & keyof typeof vue & keyof typeof svelte;
const output: Record<string, string[]> = {};
for (const [key, props] of Object.entries(
  (await Bun.stdin.json()) as Record<string, Record<string, unknown>>,
)) {
  const name = key as Name;
  const html = () => {
    switch (name) {
      case "CalmLensImage":
        return elements.renderImagePreview(props as never);
      case "CalmLensVideo":
        return elements.renderVideoPreview(props as never);
      case "CalmLensAudio":
        return elements.renderAudioPreview(props as never);
      case "CalmLensWaveform":
        return elements.renderWaveformPreview(props as never);
      case "CalmLensFilmstrip":
        return elements.renderFilmstripPreview(props as never);
      case "CalmLensCropper":
        return elements.renderCropperPreview(props as never);
      case "CalmLensPageStrip":
        return elements.renderPageStripPreview(props as never);
      case "CalmLensAsset":
        return elements.renderAssetPreview(props as never);
      case "CalmLensUploader":
        return elements.renderUploaderPreview(props);
      case "CalmLensChat":
        return elements.renderChatPreview(props as never);
      case "CalmLensComments":
        return elements.renderCommentsPreview(props.initialPage as never);
      case "CalmLensReviews":
        return elements.renderReviewsPreview(props.initialPage as never);
      case "CalmLensComposer":
        return elements.renderComposerPreview(props as never);
      case "CalmLensMediaPicker":
        return elements.renderPickerPreview(props);
      case "CalmLensPhotoEditor":
        return elements.renderPhotoEditorPreview(props as never);
      case "CalmLensReportDialog":
        return elements.renderReportDialogPreview(props);
      case "CalmLensReviewQueue":
        return elements.renderReviewQueuePreview(props as never);
      case "CalmLensText":
        return elements.renderViewerPreview("text", props as never);
      case "CalmLensDocument":
        return elements.renderViewerPreview("document", props as never);
      case "CalmLensSpreadsheet":
        return elements.renderViewerPreview("spreadsheet", props as never);
      default:
        throw Error(key);
    }
  };
  output[key] = [
    renderToString(createElement(react[name] as never, props)),
    await renderVue(createSSRApp({ render: () => h(vue[name] as never, props) })),
    render(svelte[name] as Component<Record<string, unknown>>, { props }).body,
    html(),
    ...(await Promise.all(compiled.map((render) => render(name, props)))),
  ];
}
if (requests) throw Error("SSR made network requests");
process.stdout.write(JSON.stringify(output));
