import { createSignal, onCleanup, untrack, useContext } from "solid-js";
import { mergeDefaults, takeDefaults } from "../hosted.js";
import { createUploadController } from "../ui/uploader.js";
import { CalmLensContext, ContextProvider, readProps, watch } from "./reactivity.js";

const DEFAULT_NAMES = [
  "projectId",
  "uploaderId",
  "upload",
  "checkStatus",
  "token",
  "getToken",
  "tokenUrl",
  "baseUrl",
  "cdnBaseUrl",
  "createClient",
  "viewerClaims",
  "theme",
  "messages",
  "icons",
  "classNames",
  "locale",
];

/**
 * Gives every CalmLens widget inside it defaults, so they needn't be passed to each one. One inside
 * another adds to it.
 */
export const CalmLensProvider = (props) => {
  const outer = useContext(CalmLensContext);
  const defaults = () => mergeDefaults(outer(), readProps(props, DEFAULT_NAMES));
  return <ContextProvider value={defaults}>{props.children}</ContextProvider>;
};

/** What an upload has no use for. */
const LOOK_NAMES = new Set(["viewerClaims", "theme", "icons", "classNames", "locale"]);

const withDefaults = /* @__PURE__ */ takeDefaults(
  ...DEFAULT_NAMES.filter((name) => !LOOK_NAMES.has(name)),
);

/**
 * Uploads files through an uploader, for an upload UI of your own. `snapshot()` has each file as
 * it uploads and is checked. Pass a function to give options that change. Uploads still running
 * when the component goes are cancelled.
 */
export const createCalmLensUpload = (options) => {
  const defaults = useContext(CalmLensContext);
  const read = () => withDefaults(typeof options === "function" ? options() : options, defaults());
  const controller = createUploadController(untrack(read));
  const [snapshot, setSnapshot] = createSignal(controller.getSnapshot());
  const stop = controller.subscribe((next) => setSnapshot(() => next));
  watch(read, (next) => controller.setOptions(next));
  onCleanup(() => {
    stop();
    controller.clear();
  });
  return {
    snapshot,
    controller,
    addFiles: (files) => controller.addFiles(files),
    retry: (key) => controller.retry(key),
    cancel: (key) => controller.cancel(key),
    remove: (key) => controller.remove(key),
    clear: () => controller.clear(),
    start: () => controller.start(),
  };
};
