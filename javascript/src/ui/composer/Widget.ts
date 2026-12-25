import { nothing, render } from "lit-html";
import CalmLensAppClient from "../../client/CalmLensAppClient";
import { CalmLensError } from "../../client/CalmLensError";
import type { AssetModerationStatus } from "../../client/CalmLensTypes";
import { decodeClientToken } from "../../contract/ClientToken.js";
import { browserDefaultHumanCheck, createUploadController } from "../BrowserUpload";
import type { WidgetIcons } from "../Icons";
import { isUploadItemBusy } from "../Messages";
import type { SiteTheme, SiteThemeFont } from "../SiteTheme";
import { tokenRequestHeaders } from "../TokenRequest";
import type {
  UploadClient,
  UploadController,
  UploadControllerOptions,
  UploadItem,
} from "../UploadController";
import { syncUploaderTheme, uploaderThemeKey } from "../UploaderTheme";
import { type ComposerMessages, formatComposerMessage, resolveComposerMessages } from "./Messages";
import { type ComposerAttachmentItem, composerTemplate } from "./View";

export interface ComposerAttachment {
  file: File;
  assetId?: string;
  status?: AssetModerationStatus;
}

export interface ComposerSubmission {
  text: string;
  files: readonly File[];
  attachments: readonly ComposerAttachment[];
  bundleId?: string;
}

export interface ComposerSubmittedResult {
  text: string;
  assetId?: string;
  status?: AssetModerationStatus;
  bundleId?: string;
  attachments: readonly ComposerAttachment[];
}

export interface ComposerBundleStart {
  bundleId: string;
  uploaderId: string;
  tokens: readonly string[];
}

export interface ComposerOptions {
  value?: string;
  defaultValue?: string;
  label?: string;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  accept?: string;
  multiple?: boolean;
  maxFiles?: number;
  /** The largest file to attach, in bytes. */
  maxFileSizeInBytes?: number;
  /** @deprecated Use `maxFileSizeInBytes`, which wins when both are set. */
  maxFileSize?: number;
  allowEmpty?: boolean;
  clearOnSubmit?: boolean;
  /** Enter submits and Shift+Enter starts a new line. On touchscreens, Enter starts a new line. */
  submitOnEnter?: boolean;
  disabled?: boolean;
  submitLabel?: string;
  cancelLabel?: string;
  /** Whether to show attachment picking & drag/drop. Defaults to `true`. */
  attachments?: boolean;
  projectId?: string;
  uploaderId?: string;
  token?: UploadControllerOptions<File>["token"];
  getToken?: UploadControllerOptions<File>["getToken"];
  tokenUrl?: string;
  baseUrl?: string;
  cdnBaseUrl?: string;
  humanCheck?: UploadControllerOptions<File>["humanCheck"];
  createUploadClient?: UploadControllerOptions<File>["createClient"];
  upload?: UploadControllerOptions<File>["upload"];
  startAttachments?: () => Promise<ComposerBundleStart>;
  theme?: SiteTheme | null;
  font?: SiteThemeFont;
  messages?: Partial<ComposerMessages>;
  icons?: WidgetIcons;
  onChange?: (text: string) => void;
  onAttachmentsChange?: (files: readonly File[]) => void;
  onSubmit?: (submission: ComposerSubmission) => void | Promise<void>;
  onSubmitted?: (result: ComposerSubmittedResult) => void;
  onCancel?: () => void;
  onError?: (error: unknown) => void;
}

export const COMPOSER_OPTION_NAMES = [
  "value",
  "defaultValue",
  "label",
  "placeholder",
  "rows",
  "maxLength",
  "accept",
  "multiple",
  "maxFiles",
  "maxFileSizeInBytes",
  "maxFileSize",
  "allowEmpty",
  "clearOnSubmit",
  "submitOnEnter",
  "disabled",
  "submitLabel",
  "cancelLabel",
  "attachments",
  "projectId",
  "uploaderId",
  "token",
  "getToken",
  "tokenUrl",
  "baseUrl",
  "cdnBaseUrl",
  "humanCheck",
  "createUploadClient",
  "upload",
  "startAttachments",
  "theme",
  "font",
  "messages",
  "icons",
  "onChange",
  "onAttachmentsChange",
  "onSubmit",
  "onSubmitted",
  "onCancel",
  "onError",
] as const satisfies readonly (keyof ComposerOptions)[];

export interface ComposerWidget {
  readonly value: string;
  readonly files: readonly File[];
  update(options: ComposerOptions): void;
  clear(): void;
  focus(): void;
  destroy(): void;
}

const DEFAULT_ACCEPT = "image/*,video/*";

const isFileRejection = (code: string | undefined) => Boolean(code?.startsWith("file/"));

const shallowEqualRecords = (
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined,
): boolean => {
  if (a === b) return true;
  if (!a || !b) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!Object.hasOwn(b, key) || a[key] !== b[key]) return false;
  }
  return true;
};

const hasVisualOptionChange = (
  prev: ComposerOptions,
  next: ComposerOptions,
  prevMessages: ComposerMessages,
  nextMessages: ComposerMessages,
): boolean =>
  prev.label !== next.label ||
  prev.placeholder !== next.placeholder ||
  prev.rows !== next.rows ||
  prev.maxLength !== next.maxLength ||
  prev.accept !== next.accept ||
  prev.multiple !== next.multiple ||
  prev.maxFiles !== next.maxFiles ||
  prev.maxFileSizeInBytes !== next.maxFileSizeInBytes ||
  prev.maxFileSize !== next.maxFileSize ||
  prev.disabled !== next.disabled ||
  prev.submitOnEnter !== next.submitOnEnter ||
  prev.submitLabel !== next.submitLabel ||
  prev.cancelLabel !== next.cancelLabel ||
  prev.attachments !== next.attachments ||
  Boolean(prev.onCancel) !== Boolean(next.onCancel) ||
  !shallowEqualRecords(
    prev.icons as Record<string, unknown> | undefined,
    next.icons as Record<string, unknown> | undefined,
  ) ||
  !shallowEqualRecords(prevMessages, nextMessages);

let nextComposerId = 0;

class ComposerWidgetView implements ComposerWidget {
  readonly #root: HTMLElement;
  readonly #renderBefore: Comment;
  readonly #errorId = `calmlens-composer-error-${++nextComposerId}`;
  #options: ComposerOptions;
  #messages: ComposerMessages;
  #value: string;
  #busy = false;
  #attaching = false;
  #error: string | undefined;
  #form: HTMLFormElement | undefined;
  #controller: UploadController<File> | undefined;
  #unsubscribe: (() => void) | undefined;
  #items: readonly UploadItem<File>[] = [];
  #bundleId: string | undefined;
  #bundleLimit: number | undefined;
  #bundleTokens: string[] = [];
  #startingBundle: Promise<UploadController<File>> | undefined;
  #submitAbort: AbortController | undefined;
  #themeKey = "";
  #stopTheme: (() => void) | undefined;
  #destroyed = false;

  constructor(root: HTMLElement, options: ComposerOptions = {}) {
    this.#root = root;
    this.#options = options;
    this.#messages = resolveComposerMessages(options.messages);
    this.#value = options.value ?? options.defaultValue ?? "";
    this.#root.setAttribute("data-cl-widget", "composer");
    // Render before a per-instance marker so destroy() + remount on the same element gets a fresh lit-html part.
    this.#renderBefore = root.ownerDocument.createComment("");
    this.#root.replaceChildren(this.#renderBefore);
    this.#syncTheme();
    this.#syncControllerOptions();
    this.#render();
  }

  get value(): string {
    return this.#value;
  }

  get files(): readonly File[] {
    return this.#items.filter((item) => item.stage !== "failed").map((item) => item.file);
  }

  update(options: ComposerOptions): void {
    const prev = this.#options;
    const prevMessages = this.#messages;
    const nextMessages = resolveComposerMessages(options.messages);
    this.#options = options;
    this.#messages = nextMessages;
    let valueChanged = false;
    if (
      options.value !== undefined &&
      options.value !== prev.value &&
      options.value !== this.#value
    ) {
      this.#value = options.value;
      valueChanged = true;
    }
    const controllerChanged =
      Boolean(prev.startAttachments) !== Boolean(options.startAttachments) ||
      Boolean(prev.uploaderId || prev.upload) !== Boolean(options.uploaderId || options.upload) ||
      prev.uploaderId !== options.uploaderId ||
      prev.tokenUrl !== options.tokenUrl;
    if (controllerChanged) {
      this.#resetController();
    } else {
      this.#syncControllerOptions();
    }
    this.#syncTheme();
    if (
      valueChanged ||
      controllerChanged ||
      hasVisualOptionChange(prev, options, prevMessages, nextMessages)
    ) {
      this.#render();
    }
  }

  clear(): void {
    this.#submitAbort?.abort();
    this.#submitAbort = undefined;
    this.#value = "";
    this.#error = undefined;
    this.#resetAttachments();
    if (!this.#destroyed) this.#render();
  }

  focus(): void {
    this.#form?.querySelector("textarea")?.focus();
  }

  destroy(): void {
    this.#destroyed = true;
    this.#submitAbort?.abort();
    this.#submitAbort = undefined;
    this.#stopTheme?.();
    this.#stopTheme = undefined;
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
    this.#controller?.clear();
    this.#controller = undefined;
    render(nothing, this.#root, { renderBefore: this.#renderBefore });
    this.#root.replaceChildren();
    this.#form = undefined;
  }

  get #autoUpload(): boolean {
    return Boolean(
      this.#options.startAttachments ||
        this.#options.upload ||
        (this.#options.uploaderId && !this.#options.onSubmit),
    );
  }

  #errorMessage(code: string | undefined): string {
    if (code && code in this.#messages) return this.#messages[code]!;
    if (code === "file/not-accepted") return this.#messages.fileNotAccepted;
    if (code === "file/too-large") return this.#messages.fileTooLarge;
    if (code === "post-attachments/too-many") return this.#messages.tooManyAttachments;
    return this.#messages.uploadFailed;
  }

  #createClient(
    tokenOverride?: UploadControllerOptions<File>["token"],
    signal?: AbortSignal,
    file?: Pick<File, "name" | "type" | "size">,
  ): UploadClient {
    const {
      projectId,
      uploaderId,
      token,
      getToken,
      tokenUrl,
      baseUrl,
      cdnBaseUrl,
      humanCheck,
      createUploadClient,
    } = this.#options;
    const resolvedToken =
      tokenOverride ?? this.#resolveToken(getToken ?? token, tokenUrl, signal, file);
    const resolvedHumanCheck =
      humanCheck ??
      browserDefaultHumanCheck(
        { uploaderId, projectId, cdnBaseUrl, element: () => this.#root },
        signal,
      );
    const clientOptions = {
      uploaderId: uploaderId ?? "",
      projectId,
      token: resolvedToken as string | (() => Promise<string>) | undefined,
      baseUrl,
      cdnBaseUrl,
      humanCheck: resolvedHumanCheck,
    };
    return createUploadClient
      ? createUploadClient(clientOptions)
      : new CalmLensAppClient(clientOptions);
  }

  #resolveToken(
    token: UploadControllerOptions<File>["token"],
    tokenUrl: string | undefined,
    signal?: AbortSignal,
    file?: Pick<File, "name" | "type" | "size">,
  ): (() => Promise<string>) | string | undefined {
    if (typeof token === "string") return token;
    if (typeof token === "function") {
      const target =
        file instanceof File
          ? file
          : new File([], file?.name ?? "", { type: file?.type ?? "text/plain" });
      return () => Promise.resolve(token(target));
    }
    if (!tokenUrl) return undefined;
    return async () => {
      const response = await fetch(tokenUrl, {
        method: "POST",
        credentials: "same-origin",
        headers: tokenRequestHeaders(tokenUrl),
        body: JSON.stringify(file ? { name: file.name, type: file.type, size: file.size } : {}),
        signal,
      });
      if (!response.ok) {
        throw new CalmLensError("client-token/refused" as never, {
          message: "Could not get a client token",
          status: response.status,
        });
      }
      const body = (await response.json()) as { token?: string };
      if (!body.token) {
        throw new CalmLensError("client-token/refused" as never, {
          message: "Token response missing token",
          status: response.status,
        });
      }
      return body.token;
    };
  }

  #syncTheme(): void {
    const projectId =
      this.#options.projectId ??
      (typeof this.#options.token === "string"
        ? decodeClientToken(this.#options.token)?.claims.p
        : undefined);
    const key = `${uploaderThemeKey(this.#options)} ${projectId ?? ""} ${this.#options.baseUrl ?? ""}`;
    if (key === this.#themeKey) return;
    this.#themeKey = key;
    this.#stopTheme?.();
    const { theme, font } = this.#options;
    if (theme === undefined && !projectId) {
      this.#stopTheme = undefined;
      return;
    }
    this.#stopTheme = syncUploaderTheme(this.#root, { theme, font }, async () => {
      if (!projectId) return undefined;
      const client = this.#createClient();
      return client.getTheme ? client.getTheme() : undefined;
    });
  }

  #controllerOptions(override?: {
    uploaderId: string;
    maxFiles: number;
    token: () => string;
  }): UploadControllerOptions<File> {
    const o = this.#options;
    const autoUpload = this.#autoUpload;
    return {
      projectId: o.projectId,
      uploaderId: override?.uploaderId ?? o.uploaderId,
      upload: o.upload,
      token: override?.token ?? o.token,
      getToken: override ? undefined : o.getToken,
      tokenUrl: override ? undefined : o.tokenUrl,
      accept: o.accept ?? DEFAULT_ACCEPT,
      maxFileSizeInBytes: o.maxFileSizeInBytes ?? o.maxFileSize,
      multiple: o.multiple ?? Boolean(o.startAttachments),
      maxFiles: override?.maxFiles ?? o.maxFiles,
      autoUpload,
      decisionTimeoutMs: o.startAttachments ? 0 : undefined,
      baseUrl: o.baseUrl,
      cdnBaseUrl: o.cdnBaseUrl,
      humanCheck: o.humanCheck,
      element: () => this.#root,
      createClient: o.createUploadClient,
      onFailed: (item) => {
        if (!autoUpload && isFileRejection(item.errorCode)) {
          this.#error = this.#errorMessage(item.errorCode);
          this.#controller?.remove(item.key);
          this.#render();
        }
      },
    };
  }

  #bindController(controller: UploadController<File>): void {
    this.#unsubscribe?.();
    this.#controller = controller;
    let prevFilesKey = "";
    this.#unsubscribe = controller.subscribe((snapshot) => {
      this.#items = snapshot.items;
      const nextFiles = this.files;
      const filesKey = nextFiles.map((file) => `${file.name}:${file.size}:${file.type}`).join("|");
      if (filesKey !== prevFilesKey) {
        prevFilesKey = filesKey;
        this.#options.onAttachmentsChange?.(nextFiles);
      }
      if (!this.#destroyed) this.#render();
    });
  }

  #ensureController(): UploadController<File> {
    if (this.#controller) return this.#controller;
    const controller = createUploadController<File>(this.#controllerOptions());
    this.#bindController(controller);
    return controller;
  }

  async #ensureBundleController(): Promise<UploadController<File>> {
    if (this.#controller) return this.#controller;
    if (this.#startingBundle) return this.#startingBundle;
    const start = this.#options.startAttachments;
    if (!start) return this.#ensureController();
    this.#startingBundle = start()
      .then((started) => {
        this.#bundleId = started.bundleId;
        this.#bundleLimit = started.tokens.length;
        this.#bundleTokens = [...started.tokens];
        const maxFiles =
          this.#options.maxFiles !== undefined
            ? Math.min(this.#options.maxFiles, started.tokens.length)
            : started.tokens.length;
        const controller = createUploadController<File>(
          this.#controllerOptions({
            uploaderId: started.uploaderId,
            maxFiles,
            token: () => {
              const next = this.#bundleTokens.shift();
              if (!next) {
                throw new CalmLensError("post-attachments/too-many" as never, {
                  message: "No uploads left",
                });
              }
              return next;
            },
          }),
        );
        this.#bindController(controller);
        return controller;
      })
      .finally(() => {
        this.#startingBundle = undefined;
      });
    return this.#startingBundle;
  }

  #syncControllerOptions(): void {
    if (!this.#controller || this.#options.startAttachments) return;
    this.#controller.setOptions(this.#controllerOptions());
  }

  #resetAttachments(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
    this.#controller?.clear();
    this.#controller = undefined;
    this.#items = [];
    this.#bundleId = undefined;
    this.#bundleLimit = undefined;
    this.#bundleTokens = [];
    this.#options.onAttachmentsChange?.([]);
  }

  #resetController(): void {
    this.#resetAttachments();
  }

  async #addFiles(files: File[]): Promise<void> {
    if (!files.length || this.#options.disabled || this.#busy) return;
    this.#error = undefined;
    if (this.#options.startAttachments || this.#bundleLimit !== undefined) {
      const needsStart = !this.#controller;
      if (needsStart) {
        this.#attaching = true;
        this.#render();
      }
      try {
        const controller = await this.#ensureBundleController();
        if (this.#destroyed) return;
        const limit =
          this.#bundleLimit ?? this.#options.maxFiles ?? this.#items.length + files.length;
        const room = Math.max(0, limit - this.#items.length);
        if (files.length > room) this.#error = this.#messages.tooManyAttachments;
        const slice = files.slice(0, room);
        if (slice.length) controller.addFiles(slice);
        else if (files.length > room) this.#render();
      } catch (error) {
        if (!this.#destroyed) {
          this.#error =
            error instanceof Error && error.message ? error.message : this.#messages.uploadFailed;
        }
      } finally {
        if (needsStart) this.#attaching = false;
        if (!this.#destroyed) this.#render();
      }
      return;
    }

    const controller = this.#ensureController();
    const multiple = this.#options.multiple ?? false;
    const maxFiles = this.#options.maxFiles ?? 10;
    if (multiple && this.#items.length + files.length > maxFiles) {
      this.#error = this.#messages.tooManyAttachments;
      this.#render();
    }
    controller.addFiles(files);
  }

  async #waitForUploads(signal: AbortSignal): Promise<void> {
    const controller = this.#controller;
    if (!controller || !this.#autoUpload) return;
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    const settled = (items: readonly UploadItem<File>[]) =>
      items.every((item) => item.stage === "complete" || item.stage === "failed");
    if (settled(this.#items)) return;
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        signal.removeEventListener("abort", onAbort);
        queueMicrotask(() => stop());
      };
      const onAbort = () => {
        cleanup();
        reject(new DOMException("Aborted", "AbortError"));
      };
      const stop = controller.subscribe((snapshot) => {
        if (this.#controller !== controller || this.#destroyed) {
          cleanup();
          resolve();
          return;
        }
        if (!settled(snapshot.items)) return;
        cleanup();
        resolve();
      });
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  async #submit(): Promise<void> {
    if (this.#busy || this.#options.disabled) return;
    const text = this.#value.trim();
    const currentAttachments = this.#items.filter((item) => item.stage !== "failed");
    if (!this.#options.allowEmpty && !text && currentAttachments.length === 0) {
      this.#error = this.#messages.empty;
      this.#render();
      this.focus();
      return;
    }

    const abort = new AbortController();
    this.#submitAbort = abort;
    this.#busy = true;
    this.#error = undefined;
    this.#render();

    try {
      await this.#waitForUploads(abort.signal);
      if (this.#destroyed || abort.signal.aborted) return;
      if (this.#autoUpload && this.#items.some((item) => item.stage === "failed")) {
        throw new Error(this.#messages.uploadFailed);
      }
      const attachments: ComposerAttachment[] = this.#items
        .filter((item) => item.stage !== "failed")
        .map((item) => ({
          file: item.file,
          assetId: item.assetId,
          status: item.status,
        }));
      const files = attachments.map((item) => item.file);
      const bundleId =
        this.#bundleId && attachments.some((item) => item.assetId) ? this.#bundleId : undefined;

      let assetId: string | undefined;
      let status: AssetModerationStatus | undefined;

      if (this.#options.onSubmit) {
        await this.#options.onSubmit({ text, files, attachments, bundleId });
      } else if (this.#options.uploaderId && text) {
        const postFile = new File([text], "post.txt", { type: "text/plain" });
        const client = this.#createClient(undefined, abort.signal, postFile);
        const uploaded = await client.assets.create(
          {
            name: "post.txt",
            content: { plainText: text, type: "text/plain" },
          },
          { signal: abort.signal },
        );
        assetId = uploaded.id;
        status = uploaded.classification.moderation?.decision ?? undefined;
      }

      if (this.#destroyed || abort.signal.aborted) return;
      if (this.#options.clearOnSubmit !== false) {
        // What's been typed since is the next post.
        if (this.#value.trim() === text) this.#value = "";
        this.#resetAttachments();
      }
      this.#options.onSubmitted?.({ text, assetId, status, bundleId, attachments });
    } catch (error) {
      if (this.#destroyed || abort.signal.aborted) return;
      this.#error =
        error instanceof Error && error.message ? error.message : this.#messages.submitFailed;
      this.#options.onError?.(error);
    } finally {
      if (this.#submitAbort === abort) this.#submitAbort = undefined;
      this.#busy = false;
      if (!this.#destroyed) this.#render();
    }
  }

  #clearInlineErrorOnInput(): void {
    if (!this.#error) return;
    this.#error = undefined;
    this.#render();
  }

  #render(): void {
    if (this.#destroyed) return;
    const o = this.#options;
    const m = this.#messages;

    const attachmentsEnabled = o.attachments !== false;
    const multiple = o.multiple ?? Boolean(o.startAttachments);
    const maxFiles = this.#bundleLimit ?? o.maxFiles ?? (multiple ? 10 : 1);
    const mappedItems: ComposerAttachmentItem[] = this.#items.map((item) => ({
      key: item.key,
      file: item.file,
      stage: item.stage,
      previewUrl: item.previewUrl,
      busy: isUploadItemBusy(item),
      progress: item.progress,
      canRetry:
        item.stage === "failed" &&
        Boolean(this.#controller) &&
        (item.canRetryCheck || !isFileRejection(item.errorCode)),
      error: item.stage === "failed" ? this.#errorMessage(item.errorCode) : undefined,
    }));

    render(
      composerTemplate({
        value: this.#value,
        label: o.label ?? m.label,
        placeholder: o.placeholder ?? m.placeholder,
        rows: o.rows ?? 3,
        maxLength: o.maxLength,
        submitOnEnter: o.submitOnEnter,
        disabled: o.disabled,
        busy: this.#busy,
        submitLabel: o.submitLabel ?? m.submit,
        submittingLabel: m.submitting,
        cancelLabel: o.cancelLabel ?? (o.onCancel ? m.cancel : undefined),
        error: this.#error,
        errorId: this.#errorId,
        icons: o.icons,
        attachments: attachmentsEnabled
          ? {
              enabled: true,
              items: mappedItems,
              canAdd: !multiple || mappedItems.length < maxFiles,
              busy: this.#attaching,
              accept: o.accept ?? DEFAULT_ACCEPT,
              multiple,
              attachLabel: m.attach,
              uploadingLabel: m.attachmentUploading,
              removeLabel: (name) => formatComposerMessage(m.attachmentRemove, { name }),
              retryLabel: (name) => formatComposerMessage(m.attachmentRetry, { name }),
              onAddFiles: (files) => {
                void this.#addFiles(files);
              },
              onRemove: (key) => {
                this.#controller?.remove(key);
                if (
                  this.#options.startAttachments &&
                  this.#controller?.getSnapshot().items.length === 0
                ) {
                  this.#resetAttachments();
                  this.#render();
                }
              },
              onRetry: (key) => {
                this.#controller?.retry(key);
              },
              onDirectoryDropped: () => {
                this.#error = m.fileDirectory;
                this.#render();
              },
            }
          : undefined,
        onInput: (nextValue) => {
          this.#value = nextValue;
          this.#clearInlineErrorOnInput();
          this.#options.onChange?.(nextValue);
        },
        onSubmit: () => {
          void this.#submit();
        },
        onCancel: o.onCancel,
        onPasteFiles: attachmentsEnabled
          ? (files) => {
              void this.#addFiles(files);
            }
          : undefined,
      }),
      this.#root,
      { renderBefore: this.#renderBefore },
    );

    this.#form = this.#root.querySelector("form") ?? undefined;
  }
}

/**
 * Mounts the shared composer into `element`, which it owns the children of: an auto-sizing
 * textarea, optional drag-and-drop/paste/picker attachments, submit/cancel actions and inline
 * error feedback.
 */
export const createComposer = (element: HTMLElement, options?: ComposerOptions): ComposerWidget =>
  new ComposerWidgetView(element, options);
