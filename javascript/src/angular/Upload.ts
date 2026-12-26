import {
  assertInInjectionContext,
  DestroyRef,
  effect,
  inject,
  type Signal,
  signal,
  untracked,
} from "@angular/core";
import { takeDefaults } from "../hosted.js";
import {
  createUploadController,
  type UploadController,
  type UploadControllerOptions,
  type UploadFile,
  type UploadSnapshot,
} from "../ui.js";
import { CALMLENS_DEFAULTS } from "./Defaults.js";

export interface CalmLensUploads<F extends UploadFile = File> {
  /** Every file, as it uploads and is checked. */
  snapshot: Signal<UploadSnapshot<F>>;
  /** The queue itself, with `addFiles`, `retry`, `cancel`, `remove`, `clear` and `start`. */
  controller: UploadController<F>;
}

const withDefaults = /* @__PURE__ */ takeDefaults(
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
  "messages",
);

/**
 * Uploads files through an uploader, for an upload UI of your own. Call it where `inject` works,
 * such as a component's field. Give a function that reads signals for options that change. Uploads
 * still running when the component goes are cancelled.
 */
export const injectCalmLensUpload = <F extends UploadFile = File>(
  options: UploadControllerOptions<F> | (() => UploadControllerOptions<F>),
): CalmLensUploads<F> => {
  assertInInjectionContext(injectCalmLensUpload);
  const defaults = inject(CALMLENS_DEFAULTS);
  const read = () => withDefaults(typeof options === "function" ? options() : options, defaults());
  const controller = createUploadController<F>(untracked(read));
  const snapshot = signal(controller.getSnapshot());
  const stop = controller.subscribe((next) => snapshot.set(next));
  effect(() => {
    const next = read();
    untracked(() => controller.setOptions(next));
  });
  inject(DestroyRef).onDestroy(() => {
    stop();
    controller.clear();
  });
  return { snapshot: snapshot.asReadonly(), controller };
};
