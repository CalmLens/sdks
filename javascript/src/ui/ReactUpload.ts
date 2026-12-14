"use client";
// The web uploader and custom React screens share this headless upload queue and provider defaults.

import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ViewerClaims } from "../client/CalmLensTypes";
import { createUploadController } from "./BrowserUpload";
import { mergeIcons, type WidgetIcons } from "./Icons";
import type { CalmLensMessages } from "./Messages";
import type { SiteTheme } from "./SiteTheme";
import {
  type CalmLensProvidedOptions,
  type UploadController,
  type UploadControllerOptions,
  type UploadFile,
  type UploadSnapshot,
  withProvidedOptions,
} from "./UploadController";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface CalmLensContextValue<F extends UploadFile = File>
  extends CalmLensProvidedOptions<F> {
  /** Viewer claims shared across asset, image, video, and viewer components. */
  viewerClaims?: ViewerClaims;
  /** Default site theme for uploaders, composer, and media picker. Pass `null` to disable. */
  theme?: SiteTheme | null;
  /** Default UI messages for uploaders, assets, and viewers. */
  messages?: Partial<CalmLensMessages>;
  /** Custom icon paths merged across widgets. */
  icons?: WidgetIcons;
  /** CSP nonce applied to hoisted `<style>` tags injected by widgets. */
  styleNonce?: string;
}

const CalmLensContext = /* @__PURE__ */ createContext<CalmLensContextValue<any> | undefined>(
  undefined,
);

export type CalmLensProviderProps<F extends UploadFile = File> = CalmLensContextValue<F> & {
  children?: ReactNode;
};

/** Reads all defaults provided by the nearest `CalmLensProvider`. */
export const useCalmLensContext = <F extends UploadFile = File>():
  | CalmLensContextValue<F>
  | undefined => useContext(CalmLensContext) as CalmLensContextValue<F> | undefined;

/**
 * Gives every CalmLens widget and `useCalmLensUpload` beneath it these defaults (`uploaderId`,
 * `tokenUrl`, `baseUrl`, `cdnBaseUrl`, `viewerClaims`, `theme`, `messages`, `icons`, `styleNonce`),
 * so they needn't be passed to each one. An option a component sets itself wins. A provider inside
 * another adds to the outer one's options.
 */
export function CalmLensProvider<F extends UploadFile = File>({
  children,
  ...options
}: CalmLensProviderProps<F>) {
  const outer = useContext(CalmLensContext);
  const {
    projectId,
    uploaderId,
    token,
    getToken,
    tokenUrl,
    baseUrl,
    cdnBaseUrl,
    createClient,
    upload,
    checkStatus,
    viewerClaims,
    theme,
    messages,
    icons,
    styleNonce,
  } = options;
  const value = useMemo(
    () =>
      withProvidedOptions(outer, {
        projectId,
        uploaderId,
        token,
        getToken,
        tokenUrl,
        baseUrl,
        cdnBaseUrl,
        createClient,
        upload,
        checkStatus,
        viewerClaims:
          outer?.viewerClaims || viewerClaims
            ? { ...outer?.viewerClaims, ...viewerClaims }
            : undefined,
        theme: theme !== undefined ? theme : outer?.theme,
        messages: outer?.messages || messages ? { ...outer?.messages, ...messages } : undefined,
        icons: mergeIcons(outer?.icons, icons),
        styleNonce,
      }) as CalmLensContextValue<F>,
    [
      outer,
      projectId,
      uploaderId,
      token,
      getToken,
      tokenUrl,
      baseUrl,
      cdnBaseUrl,
      createClient,
      upload,
      checkStatus,
      viewerClaims,
      theme,
      messages,
      icons,
      styleNonce,
    ],
  );
  return createElement(CalmLensContext.Provider, { value }, children);
}

export interface UseCalmLensUploadResult<F extends UploadFile = UploadFile>
  extends UploadSnapshot<F> {
  controller: UploadController<F>;
  addFiles: UploadController<F>["addFiles"];
  retry: UploadController<F>["retry"];
  cancel: UploadController<F>["cancel"];
  remove: UploadController<F>["remove"];
  clear: UploadController<F>["clear"];
  start: UploadController<F>["start"];
}

/** Re-renders with a controller's snapshot. */
export const useUploadSnapshot = <F extends UploadFile>(
  controller: UploadController<F>,
): UseCalmLensUploadResult<F> => {
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  return useMemo(
    () => ({
      ...snapshot,
      controller,
      addFiles: (files) => controller.addFiles(files),
      retry: (key) => controller.retry(key),
      cancel: (key) => controller.cancel(key),
      remove: (key) => controller.remove(key),
      clear: () => controller.clear(),
      start: () => controller.start(),
    }),
    [snapshot, controller],
  );
};

const pickUploadProvided = <F extends UploadFile>(
  ctx: CalmLensContextValue<F> | undefined,
): CalmLensProvidedOptions<F> & { messages?: Partial<CalmLensMessages> } =>
  ctx
    ? {
        projectId: ctx.projectId,
        uploaderId: ctx.uploaderId,
        token: ctx.token,
        getToken: ctx.getToken,
        tokenUrl: ctx.tokenUrl,
        baseUrl: ctx.baseUrl,
        cdnBaseUrl: ctx.cdnBaseUrl,
        createClient: ctx.createClient,
        upload: ctx.upload,
        checkStatus: ctx.checkStatus,
        ...(ctx.messages ? { messages: ctx.messages } : {}),
      }
    : {};

/** A controller this component owns: it takes the latest options and cancels on unmount. */
export const useOwnController = <F extends UploadFile>(
  own: UploadControllerOptions<F>,
  active = true,
) => {
  const provided = pickUploadProvided(useCalmLensContext<F>());
  const options = withProvidedOptions(
    provided,
    own.messages || provided.messages
      ? { ...own, messages: { ...provided.messages, ...own.messages } }
      : own,
  );
  const [controller] = useState(() => createUploadController(options));
  // Sync latest callbacks outside render so StrictMode double renders remain pure.
  useIsomorphicLayoutEffect(() => {
    if (active) controller.setOptions(options);
  });
  // Cancels uploads on unmount. The cancel waits a tick so StrictMode's simulated unmount, which
  // mounts again straight away, keeps them.
  const pendingClear = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(pendingClear.current);
    return () => {
      pendingClear.current = setTimeout(() => controller.clear());
    };
  }, [controller]);
  return controller;
};

/**
 * Uploads files through an uploader and re-renders as each one uploads and is checked. Use
 * it to build your own upload UI; `CalmLensUploader` is built on it. Uploads still running when
 * the component unmounts are cancelled.
 */
export const useCalmLensUpload = <F extends UploadFile = UploadFile>(
  options: UploadControllerOptions<F>,
): UseCalmLensUploadResult<F> => useUploadSnapshot(useOwnController(options));
