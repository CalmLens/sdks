// The empty `<calmlens-uploader>`, for a page or for a server's HTML.
import { widgetButtons } from "./Button";
import type { Draw } from "./Dom";
import type { WidgetIcons } from "./Icons";
import type { CalmLensMessages, UploaderView } from "./Messages";

/** The drop zone, the file inputs its buttons open, and the list files go in. */
export const drawUploader = (
  { el, icon }: Draw,
  options: {
    view: UploaderView;
    messages: CalmLensMessages;
    icons?: WidgetIcons;
    /** As an `<input>` takes it. */
    accept?: string;
    multiple?: boolean;
    capture?: string;
    camera?: boolean;
    disabled?: boolean;
  },
): HTMLElement[] => {
  const { view, messages, icons, accept, multiple, capture, camera, disabled } = options;
  const zone = el("div", { "data-cl-part": "dropzone", "data-cl-disabled": disabled }, [
    el("span", { "data-cl-part": "dropzone-icon" }, [icon("upload", icons)]),
    el("div", { "data-cl-part": "dropzone-text" }, [
      el("p", { "data-cl-part": "dropzone-title" }, [messages.dropzoneTitle]),
      view.hint && el("p", { "data-cl-part": "dropzone-hint" }, [view.hint]),
    ]),
    el("div", { "data-cl-part": "dropzone-actions" }, [
      el("button", { ...widgetButtons.choose, disabled }, [view.chooseLabel]),
      camera &&
        el("button", { ...widgetButtons.camera, disabled }, [
          icon("camera", icons),
          messages.useCamera,
        ]),
    ]),
  ]);
  const input = { type: "file", hidden: true, accept, disabled };
  return [
    zone,
    el("input", { ...input, multiple, capture }),
    ...(camera ? [el("input", { ...input, capture: "environment", "data-cl-camera": "" })] : []),
    el("ul", { "data-cl-part": "uploads", hidden: true }),
  ];
};
