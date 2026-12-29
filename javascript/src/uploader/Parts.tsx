"use client";

// The uploader's state and its parts, for the finished uploader and for a layout of the app's own.
import {
  type DragEvent,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { UploaderProps, UploadItem, UseCalmLensUploadResult } from "../ui/BrowserUpload";
import { widgetButtons } from "../ui/Button";
import { mergeClassNames } from "../ui/ClassNames";
import { toInputAccept } from "../ui/FileAccept";
import { mergeIcons, OUTCOME_ICONS, type WidgetIcons } from "../ui/Icons";
import { resolveLocaleMessages } from "../ui/Locale";
import {
  type CalmLensMessages,
  describeUploader,
  describeUploadItem,
  isUploadItemBusy,
  resolveMessages,
  type UploaderView,
} from "../ui/Messages";
import { drawPart, type Part } from "../ui/NativePieces";
import { useCalmLensContext } from "../ui/ReactContext";
import { Icon } from "../ui/ReactIcon";
import { lookAttributes, usePartClasses } from "../ui/ReactLook";
import { useOwnController, useUploadSnapshot } from "../ui/ReactUpload";
import {
  closeUploaderDialog,
  openUploaderDialog,
  uploaderModalParts,
  uploaderSurface,
} from "../ui/UploaderModal";
import { syncUploaderTheme, uploaderThemeKey } from "../ui/UploaderTheme";

export interface Uploader {
  upload: UseCalmLensUploadResult<File>;
  view: UploaderView;
  messages: CalmLensMessages;
  icons?: WidgetIcons;
  disabled?: boolean;
  camera?: boolean;
  dragging: boolean;
  setDragging(dragging: boolean): void;
  openPicker(): void;
  openCamera(): void;
  modal?: boolean;
  triggerLabel?: string;
  dialog: RefObject<HTMLDialogElement | null>;
}

const UPLOADER_CONTROLLER_OPTION_NAMES = /* @__PURE__ */ new Set<string>([
  "projectId",
  "uploaderId",
  "upload",
  "checkStatus",
  "token",
  "getToken",
  "tokenUrl",
  "accept",
  "maxFileSizeInBytes",
  "maxFileSize",
  "byType",
  "crop",
  "resize",
  "resumable",
  "autoUpload",
  "multiple",
  "maxFiles",
  "concurrency",
  "decisionTimeoutMs",
  "baseUrl",
  "fetch",
  "humanCheck",
  "cdnBaseUrl",
  "element",
  "messages",
  "createClient",
  "checkUpload",
  "onUploaded",
  "onRejected",
  "onFailed",
  "onRemoved",
]);

/** Runs an uploader in `root`, from its component's props. */
export const useUploader = ({
  disabled,
  capture,
  camera,
  theme: themeProp,
  font,
  messages: overrides,
  icons: iconsProp,
  controller: external,
  modal,
  triggerLabel,
  locale: localeProp,
  classNames: classNamesProp,
  className,
  ...rest
}: UploaderProps<File> & Omit<HTMLAttributes<HTMLDivElement>, keyof UploaderProps<File>>) => {
  const ctx = useCalmLensContext<File>();
  const options: Record<string, unknown> = {};
  const domProps: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(rest)) {
    (UPLOADER_CONTROLLER_OPTION_NAMES.has(name) ? options : domProps)[name] = value;
  }
  const theme = themeProp !== undefined ? themeProp : ctx?.theme;
  const icons = mergeIcons(ctx?.icons, iconsProp);
  const locale = localeProp ?? ctx?.locale;
  const mergedOverrides = resolveLocaleMessages(
    "uploader",
    locale,
    ctx?.messages || overrides ? { ...ctx?.messages, ...overrides } : undefined,
  );
  const classNames = mergeClassNames(ctx?.classNames, classNamesProp);
  Object.assign(domProps, lookAttributes(className, classNames, locale));
  const root = useRef<HTMLDivElement>(null);
  const own = useOwnController<File>(
    // The site's human check shows below the uploader, in the colour scheme the theme applied.
    { element: () => uploaderSurface(root.current), messages: mergedOverrides, icons, ...options },
    !external,
  );
  const upload = useUploadSnapshot(external ?? own);
  const { multiple } = upload.controller.options;
  const accept = toInputAccept(upload.controller.options.accept);
  const messages = useMemo(() => resolveMessages(mergedOverrides), [mergedOverrides]);
  const view = describeUploader(upload, upload.controller.options, messages);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const { controller } = upload;
  const { projectId, uploaderId, baseUrl, token } = controller.options;
  const tokenKey = typeof token === "string" ? token : "";
  // The theme applies again only when its values, or the project whose own it reads, change.
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    return syncUploaderTheme(element, { theme, font }, () => controller.loadTheme());
  }, [uploaderThemeKey({ theme, font }), projectId, uploaderId, baseUrl, tokenKey, controller]);

  usePartClasses(root, classNames);
  const dialog = useRef<HTMLDialogElement>(null);
  const { openPicker, openCamera } = useMemo(
    () => ({
      openPicker() {
        if (!disabled) input.current?.click();
      },
      openCamera() {
        if (!disabled) cameraInput.current?.click();
      },
    }),
    [disabled],
  );
  const uploader: Uploader = {
    upload,
    view,
    messages,
    icons,
    disabled,
    camera,
    dragging,
    setDragging,
    openPicker,
    openCamera,
    modal,
    triggerLabel,
    dialog,
  };
  const inputProps: InputHTMLAttributes<HTMLInputElement> = {
    type: "file",
    hidden: true,
    accept,
    onChange: (event) => {
      if (event.target.files) upload.addFiles(event.target.files);
      event.target.value = "";
    },
  };
  return {
    root,
    domProps: domProps as HTMLAttributes<HTMLDivElement>,
    uploader,
    /** What the file picker and the camera open from. */
    inputs: (withCamera = camera) => (
      <>
        {withCamera && (
          <input
            {...inputProps}
            ref={cameraInput}
            capture="environment"
            disabled={disabled}
            data-cl-camera=""
          />
        )}
        <input
          {...inputProps}
          ref={input}
          multiple={multiple}
          capture={capture}
          disabled={disabled}
        />
      </>
    ),
  };
};

/** The uploader's layout, which `modal` puts in a dialog with a button that opens it. */
export const inDialog = (uploader: Uploader, layout: ReactNode): ReactNode => {
  const { modal, triggerLabel, view, messages, icons, disabled, dialog } = uploader;
  if (!modal) return layout;
  const label = triggerLabel ?? view.chooseLabel;
  const close = () => closeUploaderDialog(dialog.current);
  return (
    <>
      <button
        {...uploaderModalParts.trigger}
        disabled={disabled}
        onClick={() => openUploaderDialog(dialog.current)}
      >
        {label}
      </button>
      <dialog
        {...uploaderModalParts.dialog}
        ref={dialog}
        aria-label={label}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        <div {...uploaderModalParts.header}>
          <h2 {...uploaderModalParts.title}>{label}</h2>
          <button {...uploaderModalParts.close} aria-label={messages.cropCancel} onClick={close}>
            <Icon icons={icons} name="remove" />
          </button>
        </div>
        {layout}
      </dialog>
    </>
  );
};

/** Takes the click itself, so the drop zone around it doesn't open the picker too. */
const press = (open: () => void) => (event: MouseEvent) => {
  event.stopPropagation();
  open();
};

/** Opens the file picker, for the first files or, once there's room for no more, for another. */
export const choose = ({ view, messages, disabled, openPicker }: Uploader): Part =>
  view.showDropzone
    ? {
        attributes: { ...widgetButtons.choose, disabled, onClick: press(openPicker) },
        children: view.chooseLabel,
      }
    : {
        attributes: { ...widgetButtons.chooseAnother, disabled, onClick: openPicker },
        children: messages.chooseAnother,
      };

export const camera = ({ messages, icons, disabled, openCamera }: Uploader): Part => ({
  attributes: { ...widgetButtons.camera, disabled, onClick: press(openCamera) },
  children: (
    <>
      <Icon icons={icons} name="camera" />
      {messages.useCamera}
    </>
  ),
});

export const hint = ({ view }: Uploader): Part | undefined =>
  view.hint ? { attributes: { "data-cl-part": "dropzone-hint" }, children: view.hint } : undefined;

export const notice = ({ view }: Uploader): Part | undefined =>
  view.notice
    ? { attributes: { "data-cl-part": "upload-notice", role: "status" }, children: view.notice }
    : undefined;

const CONTROL = "a, button, input, label, select, textarea";

/** Keyboard users open the picker with the button; the zone adds drop and click targets. */
export const dropzone = (uploader: Uploader): Part | undefined => {
  const { upload, view, messages, icons, disabled, dragging, setDragging, openPicker } = uploader;
  if (!view.showDropzone) return undefined;
  const onDragOver = (event: DragEvent) => {
    event.preventDefault();
    if (!disabled) setDragging(true);
  };
  return {
    attributes: {
      "data-cl-part": "dropzone",
      "data-cl-dragging": dragging || undefined,
      "data-cl-disabled": disabled || undefined,
      onClick: ({ target, currentTarget }: MouseEvent) => {
        // The app's own links and buttons in it have their own use
        const control = (target as Element).closest(CONTROL);
        if (!control || control.contains(currentTarget)) openPicker();
      },
      onDragOver,
      onDragEnter: onDragOver,
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault();
        setDragging(false);
        if (!disabled) upload.addFiles(event.dataTransfer.files);
      },
      onPaste: (event: React.ClipboardEvent) => {
        if (!disabled && event.clipboardData.files.length)
          upload.addFiles(event.clipboardData.files);
      },
    },
    children: (
      <>
        <span data-cl-part="dropzone-icon">
          <Icon icons={icons} name="upload" />
        </span>
        <div data-cl-part="dropzone-text">
          <p data-cl-part="dropzone-title">
            {dragging ? messages.dropzoneTitleDragging : messages.dropzoneTitle}
          </p>
          {drawPart("p", hint(uploader))}
        </div>
        <div data-cl-part="dropzone-actions">
          {drawPart("button", choose(uploader))}
          {uploader.camera && drawPart("button", camera(uploader))}
        </div>
      </>
    ),
  };
};

type ItemPart = (uploader: Uploader, item: UploadItem<File>) => Part | undefined;

const describe = ({ messages, icons }: Uploader, item: UploadItem<File>) =>
  describeUploadItem(item, messages, icons);

export const thumbnail: ItemPart = (uploader, item) =>
  item.previewUrl
    ? {
        attributes: { "data-cl-part": "upload-thumb" },
        children: <img src={item.previewUrl} alt="" />,
      }
    : {
        attributes: {
          "data-cl-part": "upload-thumb",
          "data-cl-kind": "file",
          "aria-hidden": "true",
          dangerouslySetInnerHTML: { __html: describe(uploader, item).fileIcon },
        },
      };

export const fileName: ItemPart = (_, { file }) => ({
  attributes: { "data-cl-part": "upload-name" },
  children: file.name,
});

export const size: ItemPart = (uploader, item) => ({
  attributes: { "data-cl-part": "upload-size" },
  children: describe(uploader, item).size,
});

export const progress: ItemPart = (uploader, item) => {
  const { busy, message, progressPercent } = describe(uploader, item);
  return busy
    ? {
        attributes: {
          "data-cl-part": "upload-progress",
          "aria-label": message,
          max: 100,
          value: progressPercent,
        },
      }
    : undefined;
};

export const fileStatus: ItemPart = (uploader, item) => {
  const { message, outcome } = describe(uploader, item);
  return message
    ? {
        attributes: { "data-cl-part": "upload-message", role: "status" },
        children: (
          <>
            {outcome && (
              <Icon
                name={OUTCOME_ICONS[outcome]}
                icons={uploader.icons}
                size={14}
                part="status-icon"
              />
            )}
            <span>{message}</span>
          </>
        ),
      }
    : undefined;
};

export const retry: ItemPart = (uploader, item) => {
  const { messages, icons, upload } = uploader;
  return describe(uploader, item).canRetry
    ? {
        attributes: {
          ...widgetButtons.retry,
          "aria-label": messages.retry,
          title: messages.retry,
          onClick: () => upload.retry(item.key),
        },
        children: <Icon icons={icons} name="retry" />,
      }
    : undefined;
};

/** Cancels an upload that's still running, and takes any other file off the list. */
export const remove: ItemPart = (uploader, item) => {
  const { upload, icons } = uploader;
  const { removeLabel } = describe(uploader, item);
  return {
    attributes: {
      ...widgetButtons.remove,
      "aria-label": removeLabel,
      title: removeLabel,
      onClick: () => (isUploadItemBusy(item) ? upload.cancel(item.key) : upload.remove(item.key)),
    },
    children: <Icon icons={icons} name="remove" />,
  };
};

export const item = (uploader: Uploader, file: UploadItem<File>): Part => ({
  attributes: {
    "data-cl-part": "upload",
    "data-cl-stage": file.stage,
    "data-cl-outcome": describe(uploader, file).outcome,
  },
  children: (
    <>
      {drawPart("span", thumbnail(uploader, file))}
      <div data-cl-part="upload-body">
        {drawPart("span", fileName(uploader, file))}
        {drawPart("span", size(uploader, file))}
        {drawPart("progress", progress(uploader, file))}
        {drawPart("p", fileStatus(uploader, file))}
      </div>
      <div data-cl-part="upload-actions">
        {!uploader.view.showDropzone && drawPart("button", choose(uploader))}
        {drawPart("button", retry(uploader, file))}
        {drawPart("button", remove(uploader, file))}
      </div>
    </>
  ),
});

export const files = (uploader: Uploader): Part | undefined => {
  const { items } = uploader.upload;
  if (!items.length) return undefined;
  return {
    attributes: { "data-cl-part": "uploads" },
    children: items.map((file) => {
      const { attributes, children } = item(uploader, file);
      return (
        <li key={file.key} {...attributes}>
          {children}
        </li>
      );
    }),
  };
};
