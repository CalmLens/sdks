// Mounts CalmLensImage, CalmLensVideo, CalmLensAudio and the media picker through each binding, so every media
// test runs once per UI library against the same props.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { flushSync as flushSvelte, mount as mountSvelte, unmount as unmountSvelte } from "svelte";
import { createApp, h } from "vue";
import "../src/elements";
import * as react from "../src/react";
import * as svelte from "../src/svelte/index.js";
import type { AudioOptions, ImageOptions, MediaPickerOptions, VideoOptions } from "../src/ui";
import * as vue from "../src/vue";
import { mountAngular } from "./angular-mount";
import { mountSolid, solid } from "./solid-mount";

export type Mounted = { container: HTMLElement; unmount: () => void };

type Component = "image" | "video" | "audio" | "picker";
type PropsOf = {
  image: ImageOptions;
  video: Omit<VideoOptions, "controls"> & { controls?: boolean | "custom" };
  audio: AudioOptions & { controls?: boolean };
  picker: MediaPickerOptions;
};

export type MediaBinding = {
  name: string;
  mount: <K extends Component>(kind: K, props: PropsOf[K]) => Mounted;
};

const containerFor = () => document.body.appendChild(document.createElement("div"));
const done = (container: HTMLElement, unmount: () => void): Mounted => ({
  container,
  unmount: () => {
    unmount();
    container.remove();
  },
});

const REACT = {
  image: react.CalmLensImage,
  video: react.CalmLensVideo,
  audio: react.CalmLensAudio,
  picker: react.CalmLensMediaPicker,
};
const VUE = {
  image: vue.CalmLensImage,
  video: vue.CalmLensVideo,
  audio: vue.CalmLensAudio,
  picker: vue.CalmLensMediaPicker,
};
const SVELTE = {
  image: svelte.CalmLensImage,
  video: svelte.CalmLensVideo,
  audio: svelte.CalmLensAudio,
  picker: svelte.CalmLensMediaPicker,
};
const SOLID = {
  image: solid.CalmLensImage,
  video: solid.CalmLensVideo,
  audio: solid.CalmLensAudio,
  picker: solid.CalmLensMediaPicker,
};
const ANGULAR = {
  image: "CalmLensImage",
  video: "CalmLensVideo",
  audio: "CalmLensAudio",
  picker: "CalmLensMediaPicker",
};
const TAGS = {
  image: "calmlens-image",
  video: "calmlens-video",
  audio: "calmlens-audio",
  picker: "calmlens-media-picker",
} as const;

/** The elements' options that are attributes, by option name. */
const ATTRIBUTES: Record<string, string> = {
  src: "src",
  alt: "alt",
  sizes: "sizes",
  lens: "lens",
  transform: "transform",
  width: "width",
  height: "height",
  fetchPriority: "fetch-priority",
  placeholder: "placeholder",
  projectId: "project-id",
  token: "token",
  tokenUrl: "token-url",
  maxSelected: "max-selected",
  accept: "accept",
  folderId: "folder-id",
  baseUrl: "base-url",
};
const FLAGS: Record<string, string> = { eager: "eager", multiple: "multiple" };
const EVENTS: Record<string, string> = {
  onSelect: "calmlens-select",
  onSelectionChange: "calmlens-selection-change",
  onCancel: "calmlens-cancel",
};

export const MEDIA_BINDINGS: MediaBinding[] = [
  {
    name: "React",
    mount: (kind, props) => {
      const container = containerFor();
      const root = createRoot(container);
      flushSync(() => root.render(createElement(REACT[kind] as never, props as never)));
      return done(container, () => root.unmount());
    },
  },
  {
    name: "Vue",
    mount: (kind, props) => {
      const container = containerFor();
      const app = createApp({ render: () => h(VUE[kind] as never, props as never) });
      app.mount(container);
      return done(container, () => app.unmount());
    },
  },
  {
    name: "Svelte",
    mount: (kind, props) => {
      const container = containerFor();
      const component = mountSvelte(SVELTE[kind] as never, {
        target: container,
        props: props as never,
      });
      flushSvelte();
      return done(container, () => void unmountSvelte(component));
    },
  },
  {
    name: "Solid",
    mount: (kind, props) => {
      const container = containerFor();
      const { unmount } = mountSolid(container, SOLID[kind], props);
      return done(container, unmount);
    },
  },
  {
    name: "Angular",
    mount: (kind, props) => {
      const container = containerFor();
      return done(container, mountAngular(container, ANGULAR[kind], props).unmount);
    },
  },
  {
    name: "Web components",
    mount: (kind, props) => {
      const container = containerFor();
      const element = document.createElement(TAGS[kind]);
      for (const [name, value] of Object.entries(props)) {
        if (value === undefined) continue;
        if (ATTRIBUTES[name]) element.setAttribute(ATTRIBUTES[name], String(value));
        else if (FLAGS[name]) element.toggleAttribute(FLAGS[name], Boolean(value));
        else if (EVENTS[name]) {
          if (name === "onCancel") element.setAttribute("cancelable", "");
          element.addEventListener(EVENTS[name], (event) =>
            (value as (detail: unknown) => void)((event as CustomEvent).detail),
          );
        } else if (name === "widths") element.setAttribute("widths", (value as number[]).join(","));
        else if (name === "viewerClaims")
          element.setAttribute("viewer-claims", JSON.stringify(value));
        else if (name === "stream") element.toggleAttribute("no-stream", value === false);
        else if (name === "captions") element.toggleAttribute("no-captions", value === false);
        else if (name === "waveform") element.toggleAttribute("no-waveform", value === false);
        else if (name === "controls" && value === "custom")
          element.setAttribute("controls", "custom");
        else if (name === "poster")
          element.setAttribute("poster", value === false ? "none" : String(value));
        else (element as unknown as Record<string, unknown>)[name] = value;
      }
      container.append(element);
      return done(container, () => element.remove());
    },
  },
];
