import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { Component } from "svelte";
import { render } from "svelte/server";
import { createSSRApp, h } from "vue";
import { renderToString as renderVue } from "vue/server-renderer";
import * as elements from "../../../../javascript/esm/elements.js";
import styles from "../../../../javascript/esm/styles.css?inline";
import { bindings } from "./bindings";
import { component, type Framework, names, propsFor, type Scenario, type Widget } from "./widgets";

function lightDom(name: Widget, props: Record<string, unknown>) {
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
    case "CalmLensPageStrip":
      return elements.renderPageStripPreview(props as never);
    case "CalmLensUploader":
      return elements.renderUploaderPreview(props);
    case "CalmLensComments":
      if (!props.initialPage) return "";
      return elements.renderCommentsPreview(props.initialPage as never);
    case "CalmLensAsset":
      return elements.renderAssetPreview(props as never);
    case "CalmLensMediaPicker":
      return elements.renderPickerPreview(props);
    case "CalmLensSpreadsheet":
      return elements.renderViewerPreview("spreadsheet", props as never);
    case "CalmLensDocument":
      return elements.renderViewerPreview("document", props as never);
    case "CalmLensText":
      return elements.renderViewerPreview("text", props as never);
  }
}
// A pending preload holds WebKit's document.fonts.ready. Keep the preview
// inert until then, leaving custom element hosts in the original document.
function deferred(id: Scenario, content: string) {
  return id === "ImageLoading" || id === "VideoBuffering"
    ? `<template data-defer>${content}</template>`
    : content;
}
async function preview(framework: Framework, id: Scenario) {
  const props = propsFor(id, framework);
  const name = component(id);
  switch (framework) {
    case "elements": {
      const tag = name
        .replace("CalmLens", "calmlens")
        .replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      const contents = lightDom(name, props);
      return `<${tag}>${deferred(id, contents)}</${tag}>`;
    }
    case "react":
      return renderToString(createElement(bindings.react[name] as never, props));
    case "vue":
      return renderVue(createSSRApp({ render: () => h(bindings.vue[name] as never, props) }));
    case "svelte":
      return render(bindings.svelte[name] as Component<Record<string, unknown>>, { props }).body;
  }
}

export async function html(framework: Framework, fresh: boolean) {
  const roots = await Promise.all(
    names.map(async (id) => {
      const content = fresh ? "" : await preview(framework, id);
      return `<section id="${id}">${framework === "elements" || fresh ? content : deferred(id, content)}</section>`;
    }),
  );
  const css = framework === "react" ? "" : `<style>${styles}</style>`;
  return `<!doctype html><html><head><meta charset="utf-8">
  <style>/* Fixed row origins isolate each screenshot from fractional heights in earlier examples.
     Each section still takes its own natural height. */
  body{display:grid;grid-template-columns:minmax(0,1fr);grid-auto-rows:1600px;align-items:start;margin:0;font:16px/1.5 sans-serif;background:Canvas;color:CanvasText;color-scheme:light dark}
  section{padding:16px;display:flow-root}</style>
  ${css}</head><body>${roots.join("")}</body></html>`;
}
