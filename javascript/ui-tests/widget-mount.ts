// Mounts a widget through each binding with the same options, and changes them afterwards.
import { createElement, createRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { flushSync as flushSvelte, mount as mountSvelte, unmount as unmountSvelte } from "svelte";
import { createApp, h, nextTick, ref, shallowRef } from "vue";
import "../src/elements";
import * as react from "../src/react";
import * as svelte from "../src/svelte/index.js";
import * as vue from "../src/vue";
import { mountAngular } from "./angular-mount";
import ChangingWidget from "./ChangingWidget.svelte";
import { mountSolid, solid } from "./solid-mount";

export type WidgetName =
  | "CalmLensChat"
  | "CalmLensReportDialog"
  | "CalmLensPhotoEditor"
  | "CalmLensReviewQueue"
  | "CalmLensWaveform"
  | "CalmLensFilmstrip"
  | "CalmLensCropper"
  | "CalmLensPageStrip";

export interface MountedBinding {
  container: HTMLElement;
  update: (options: Record<string, unknown>) => Promise<void>;
  call: (method: string, ...args: unknown[]) => unknown;
  unmount: () => void;
}

type Methods = Record<string, (...args: unknown[]) => unknown>;

const TAGS: Record<WidgetName, string> = {
  CalmLensChat: "calmlens-chat",
  CalmLensReportDialog: "calmlens-report-dialog",
  CalmLensPhotoEditor: "calmlens-photo-editor",
  CalmLensReviewQueue: "calmlens-review-queue",
  CalmLensWaveform: "calmlens-waveform",
  CalmLensFilmstrip: "calmlens-filmstrip",
  CalmLensCropper: "calmlens-cropper",
  CalmLensPageStrip: "calmlens-page-strip",
};

const COMPONENTS = {
  CalmLensChat: { react: react.CalmLensChat, vue: vue.CalmLensChat, svelte: svelte.CalmLensChat },
  CalmLensReportDialog: {
    react: react.CalmLensReportDialog,
    vue: vue.CalmLensReportDialog,
    svelte: svelte.CalmLensReportDialog,
  },
  CalmLensPhotoEditor: {
    react: react.CalmLensPhotoEditor,
    vue: vue.CalmLensPhotoEditor,
    svelte: svelte.CalmLensPhotoEditor,
  },
  CalmLensReviewQueue: {
    react: react.CalmLensReviewQueue,
    vue: vue.CalmLensReviewQueue,
    svelte: svelte.CalmLensReviewQueue,
  },
  CalmLensWaveform: {
    react: react.CalmLensWaveform,
    vue: vue.CalmLensWaveform,
    svelte: svelte.CalmLensWaveform,
  },
  CalmLensFilmstrip: {
    react: react.CalmLensFilmstrip,
    vue: vue.CalmLensFilmstrip,
    svelte: svelte.CalmLensFilmstrip,
  },
  CalmLensCropper: {
    react: react.CalmLensCropper,
    vue: vue.CalmLensCropper,
    svelte: svelte.CalmLensCropper,
  },
  CalmLensPageStrip: {
    react: react.CalmLensPageStrip,
    vue: vue.CalmLensPageStrip,
    svelte: svelte.CalmLensPageStrip,
  },
};

const host = () => document.body.appendChild(document.createElement("div"));

export const WIDGET_BINDINGS: {
  name: string;
  mount: (widget: WidgetName, options: Record<string, unknown>) => Promise<MountedBinding>;
}[] = [
  {
    name: "React",
    mount: async (widget, options) => {
      const container = host();
      const root = createRoot(container);
      const handle = createRef<Methods>();
      const render = (props: Record<string, unknown>) =>
        flushSync(() =>
          root.render(
            createElement(COMPONENTS[widget].react as never, { ...props, ref: handle } as never),
          ),
        );
      render(options);
      return {
        container,
        update: async (next) => render(next),
        call: (method, ...args) => handle.current?.[method]?.(...args),
        unmount: () => {
          flushSync(() => root.unmount());
          container.remove();
        },
      };
    },
  },
  {
    name: "Vue",
    mount: async (widget, options) => {
      const container = host();
      const props = shallowRef(options);
      const handle = ref<Methods>();
      const app = createApp({
        render: () => h(COMPONENTS[widget].vue as never, { ...props.value, ref: handle }),
      });
      app.mount(container);
      return {
        container,
        update: async (next) => {
          props.value = next;
          await nextTick();
        },
        call: (method, ...args) => handle.value?.[method]?.(...args),
        unmount: () => {
          app.unmount();
          container.remove();
        },
      };
    },
  },
  {
    name: "Svelte",
    mount: async (widget, options) => {
      const container = host();
      const component = mountSvelte(ChangingWidget as never, {
        target: container,
        props: { component: COMPONENTS[widget].svelte, initial: options } as never,
      }) as Methods;
      flushSvelte();
      return {
        container,
        update: async (next) => {
          component.change?.(next);
          flushSvelte();
        },
        call: (method, ...args) => component.call?.(method, ...args),
        unmount: () => {
          void unmountSvelte(component);
          container.remove();
        },
      };
    },
  },
  {
    name: "Solid",
    mount: async (widget, options) => {
      const container = host();
      const mounted = mountSolid(container, solid[widget], options);
      return {
        container,
        update: async (next) => mounted.update(next),
        call: (method, ...args) => (mounted.handle() as Methods | undefined)?.[method]?.(...args),
        unmount: () => {
          mounted.unmount();
          container.remove();
        },
      };
    },
  },
  {
    name: "Angular",
    mount: async (widget, options) => {
      const container = host();
      const mounted = mountAngular(container, widget, options);
      return {
        container,
        update: async (next) => mounted.update(next),
        call: (method, ...args) => (mounted.handle() as Methods)[method]?.(...args),
        unmount: () => {
          mounted.unmount();
          container.remove();
        },
      };
    },
  },
  {
    name: "Web components",
    mount: async (widget, options) => {
      const container = host();
      const element = document.createElement(TAGS[widget]);
      Object.assign(element, options);
      container.append(element);
      return {
        container,
        update: async (next) => {
          Object.assign(element, next);
          await Promise.resolve();
        },
        call: (method, ...args) => (element as unknown as Methods)[method]?.(...args),
        unmount: () => container.remove(),
      };
    },
  },
];
