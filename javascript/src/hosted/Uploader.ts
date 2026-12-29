import { renderUploaderPreview } from "../ElementPreviews";
import type { UploaderProps } from "../ui/BrowserUpload";
import type { WidgetLook } from "../ui/MountedWidget";
import type { UploadController } from "../ui/UploadController";
import { CalmLensUploaderElement, UPLOADER_PROPERTIES } from "../uploader/Elements";
import { type HostedWidget, hostElement, takeDefaults } from "./Hosted";

export type UploaderOptions = UploaderProps<File> & Pick<WidgetLook, "classNames" | "locale">;
export interface UploaderHandle {
  /** The upload queue, for reading items or calling `start`, `retry`, `remove` and `clear`. */
  controller(): UploadController<File> | undefined;
  /** Opens the browser's file picker. */
  openPicker(): void;
  /** Uploads what was picked, with `autoUpload` off. */
  start(): void;
  clear(): void;
}

const queueOf = (root: HTMLElement) => (root as CalmLensUploaderElement).controller;
// What only a form reads goes to the element, as any other attribute does
const PROPERTIES = /* @__PURE__ */ UPLOADER_PROPERTIES.filter(
  (name) => name !== "name" && name !== "required",
);

export const hostedUploader: HostedWidget<UploaderOptions, UploaderHandle> =
  /* @__PURE__ */ hostElement<UploaderOptions, UploaderHandle>({
    name: "uploader",
    element: () => CalmLensUploaderElement,
    optionNames: PROPERTIES,
    properties: PROPERTIES,
    defaults: { autoUpload: true },
    events: {
      onUploaded: "calmlens-uploaded",
      onRejected: "calmlens-rejected",
      onFailed: "calmlens-failed",
      onRemoved: "calmlens-removed",
    },
    methods: {
      controller: queueOf,
      openPicker: (root) =>
        root.querySelector<HTMLInputElement>('input[type="file"]:not([data-cl-camera])')?.click(),
      start: (root) => queueOf(root).start(),
      clear: (root) => queueOf(root).clear(),
    },
    withDefaults: /* @__PURE__ */ takeDefaults(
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
      "theme",
      "messages",
    ),
    preview: renderUploaderPreview,
  });
