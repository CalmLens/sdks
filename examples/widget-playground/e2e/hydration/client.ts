/// <reference path="../../../../javascript/ui-tests/pdfjs-worker.d.ts" />
import { createElement, useEffect } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { type Component, hydrate, mount, tick } from "svelte";
import { createApp, createSSRApp, h, nextTick } from "vue";
import { bindings } from "./bindings";
import { type Framework, names, propsFor, component as widgetName } from "./widgets";

// Upgrade the original light DOM, then supply its options before the first connectedCallback.
async function connect(fresh: boolean) {
  const elements = names.map((id) => document.getElementById(id)!.firstElementChild);
  for (const el of elements) el?.remove();
  await import("../../../../javascript/esm/elements.js");
  const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  for (const id of names) {
    const target = document.getElementById(id)!;
    const tag = kebab(widgetName(id).replace("CalmLens", "calmlens"));
    const element = fresh ? document.createElement(tag) : elements[names.indexOf(id)]!;
    customElements.upgrade(element);
    const props = propsFor(id, "elements");
    for (const [key, value] of Object.entries(props)) {
      if (key === "initialPage") continue;
      if (key === "video") {
        element.setAttribute("no-controls", "");
        element.setAttribute("no-stream", "");
      } else if (key === "text" || typeof value === "object" || typeof value === "function")
        Object.assign(element, { [key]: value });
      else if (typeof value === "boolean")
        element.setAttribute(value ? kebab(key) : `no-${key}`, "");
      else element.setAttribute(kebab(key), String(value));
    }
    target.append(element);
  }
}

export const mediaLoads = { AssetAudio: 0, AssetVideo: 0 };

export async function start(framework: Framework, fresh: boolean) {
  bindings.react.enablePdf({
    pdfjs: () => import("pdfjs-dist"),
    worker: () => import("pdfjs-dist/build/pdf.worker.min.mjs"),
  });
  const errors: string[] = [];
  if (framework === "elements") {
    await connect(fresh);
    return errors;
  }
  await Promise.all(
    names.map(async (id) => {
      const name = widgetName(id);
      const target = document.getElementById(id)!;
      const props = propsFor(id, framework);
      if (id === "AssetAudio" || id === "AssetVideo") {
        props.onLoad = () => {
          mediaLoads[id]++;
        };
      }
      switch (framework) {
        case "react":
          await new Promise<void>((resolve) => {
            function Root() {
              useEffect(() => {
                resolve();
              }, []);
              return createElement(bindings.react[name] as never, props);
            }
            if (fresh) createRoot(target).render(createElement(Root));
            else
              hydrateRoot(target, createElement(Root), {
                onRecoverableError: (error) => errors.push(String(error)),
              });
          });
          break;
        case "vue":
          (fresh ? createApp : createSSRApp)({
            render: () => h(bindings.vue[name] as never, props),
          }).mount(target);
          await nextTick();
          break;
        case "svelte": {
          const component = bindings.svelte[name] as Component<Record<string, unknown>>;
          if (fresh) mount(component, { target, props });
          else hydrate(component, { target, props, recover: false });
          await tick();
        }
      }
    }),
  );
  return errors;
}
