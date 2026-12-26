import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { Component } from "svelte";
import { render } from "svelte/server";
import { createSSRApp, h } from "vue";
import { renderToString as renderVue } from "vue/server-renderer";
import { registerBindings } from "./compile-bindings";
import { loadSolid } from "./solid";

if (typeof document !== "undefined" || typeof window !== "undefined")
  throw Error("Expected a server runtime");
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
const solids = [await loadSolid(2, "ssr"), await loadSolid(1, "ssr")];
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
    ...solids.map(({ components, core, web }) =>
      web.renderToString(() => core.createComponent(components[name], props)),
    ),
  ];
}
if (requests) throw Error("SSR made network requests");
process.stdout.write(JSON.stringify(output));
