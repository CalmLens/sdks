// Headless React & React Native upload hooks built on `@calmlens/sdk/app` with zero native module
// or browser DOM imports. Works in Expo Go, development builds, and web.

import {
  type CalmLensProvidedOptions,
  createUploadController,
  type UploadController,
  type UploadControllerOptions,
  type UploadFile,
  type UploadSnapshot,
  withProvidedOptions,
} from "@calmlens/sdk/app";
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

export type {
  CalmLensProvidedOptions,
  CalmLensUpload,
  CustomUploadContext,
  CustomUploadResult,
  UploadClient,
  UploadController,
  UploadControllerOptions,
  UploaderTheme,
  UploadFile,
  UploadItem,
  UploadSnapshot,
  UploadStage,
} from "@calmlens/sdk/app";
export { createUploadController, isFileAccepted, withProvidedOptions } from "@calmlens/sdk/app";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ||
  (typeof navigator !== "undefined" && navigator.product === "ReactNative")
    ? useLayoutEffect
    : useEffect;

export interface CalmLensContextValue<F extends UploadFile = UploadFile>
  extends CalmLensProvidedOptions<F> {}

const CalmLensContext = createContext<CalmLensContextValue<any> | undefined>(undefined);

export type CalmLensProviderProps<F extends UploadFile = UploadFile> = CalmLensContextValue<F> & {
  children?: ReactNode;
};

/** Reads all defaults provided by the nearest `CalmLensProvider`. */
export const useCalmLensContext = <F extends UploadFile = UploadFile>():
  | CalmLensContextValue<F>
  | undefined => useContext(CalmLensContext) as CalmLensContextValue<F> | undefined;

/**
 * Gives descendant `useCalmLensUpload` hooks default options (`uploaderId`, `token`, `tokenUrl`,
 * `baseUrl`, `cdnBaseUrl`, `createClient`, `upload`, `checkStatus`). Nested providers merge with
 * outer ones.
 */
export function CalmLensProvider<F extends UploadFile = UploadFile>({
  children,
  ...options
}: CalmLensProviderProps<F>): ReactNode {
  const outer = useContext(CalmLensContext);
  const {
    uploaderId,
    token,
    tokenUrl,
    baseUrl,
    cdnBaseUrl,
    createClient,
    upload,
    checkStatus,
  } = options;
  const value = useMemo(
    () =>
      withProvidedOptions(outer, {
        uploaderId,
        token,
        tokenUrl,
        baseUrl,
        cdnBaseUrl,
        createClient,
        upload,
        checkStatus,
      }) as CalmLensContextValue<F>,
    [outer, uploaderId, token, tokenUrl, baseUrl, cdnBaseUrl, createClient, upload, checkStatus],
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

/**
 * Headless upload queue hook for custom React Native and Expo upload UIs. Uploads still running when
 * the component unmounts are cancelled.
 */
export function useCalmLensUpload<F extends UploadFile = UploadFile>(
  options: UploadControllerOptions<F>,
): UseCalmLensUploadResult<F> {
  const provided = useCalmLensContext<F>();
  const resolved = withProvidedOptions(provided, options);
  const [controller] = useState(() => createUploadController(resolved));
  useIsomorphicLayoutEffect(() => {
    controller.setOptions(resolved);
  });
  const pendingClear = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(pendingClear.current);
    return () => {
      pendingClear.current = setTimeout(() => controller.clear());
    };
  }, [controller]);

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
}
