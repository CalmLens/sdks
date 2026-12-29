"use client";

import {
  type CSSProperties,
  forwardRef,
  type HTMLAttributes,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { mergeClassNames } from "../ui/ClassNames";
import { mergeIcons } from "../ui/Icons";
import type { PickedAsset } from "../ui/picker/Api";
import {
  createMediaPicker,
  MEDIA_PICKER_OPTION_NAMES,
  type MediaPicker,
  type MediaPickerOptions,
} from "../ui/picker/Widget";
import { useCalmLensContext } from "../ui/ReactContext";
import { pickerSheets } from "../ui/ReactStyleSheets";
import { WidgetStyles } from "../ui/ReactStyles";
import { WidgetErrorBoundary } from "../ui/ReactWidget";
import { renderPickerPreview } from "../ui/ServerPreview";
import { serverTheme } from "../ui/ServerTheme";
import { pickerPieces } from "./PickerPieces";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface CalmLensMediaPickerHandle {
  readonly element: HTMLDivElement | null;
  readonly selected: readonly PickedAsset[];
  clearSelection(): void;
}

export type CalmLensMediaPickerProps = MediaPickerOptions &
  Omit<HTMLAttributes<HTMLDivElement>, "children" | "onSelect"> & {
    unstyled?: boolean;
    /** CSP nonce for hoisted widget `<style>` tags when not using `CalmLensProvider.styleNonce`. */
    styleNonce?: string;
    className?: string;
    style?: CSSProperties;
  };

const PICKER_OPTION_NAMES: ReadonlySet<string> = /* @__PURE__ */ new Set(MEDIA_PICKER_OPTION_NAMES);

/** The picker with its own layout. */
const StyledMediaPicker = /* @__PURE__ */ forwardRef<
  CalmLensMediaPickerHandle,
  CalmLensMediaPickerProps
>(function CalmLensMediaPicker(props, ref) {
  const ctx = useCalmLensContext();
  const options: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) {
    (PICKER_OPTION_NAMES.has(name) ? options : rest)[name] = value;
  }
  const { unstyled, styleNonce, className, ...attributes } = rest as Omit<
    CalmLensMediaPickerProps,
    keyof MediaPickerOptions
  >;
  const rawOptions = options as unknown as MediaPickerOptions;
  const effectiveOptions: MediaPickerOptions = {
    ...rawOptions,
    baseUrl: rawOptions.baseUrl ?? ctx?.baseUrl,
    theme: rawOptions.theme !== undefined ? rawOptions.theme : ctx?.theme,
    icons: mergeIcons(ctx?.icons, rawOptions.icons),
    classNames: mergeClassNames(ctx?.classNames, rawOptions.classNames),
    locale: rawOptions.locale ?? ctx?.locale,
  };

  const root = useRef<HTMLDivElement>(null);
  const picker = useRef<MediaPicker>(undefined);
  const skipFirstUpdate = useRef(true);
  const latest = useRef(effectiveOptions);
  // Freeze the initial HTML. The mounted widget owns subsequent updates.
  const [{ html, scheme, themeStyle }] = useState(() => {
    const { style, ...first } = serverTheme(effectiveOptions);
    return {
      html: { __html: renderPickerPreview(effectiveOptions) },
      scheme: first,
      themeStyle: style as CSSProperties | undefined,
    };
  });

  useImperativeHandle(
    ref,
    () => ({
      get element() {
        return root.current;
      },
      get selected() {
        return picker.current?.selected ?? [];
      },
      clearSelection() {
        picker.current?.clearSelection();
      },
    }),
    [],
  );

  useIsomorphicLayoutEffect(() => {
    latest.current = effectiveOptions;
  });

  useEffect(() => {
    skipFirstUpdate.current = true;
    const mounted = createMediaPicker(root.current!, latest.current);
    picker.current = mounted;
    return () => {
      mounted.destroy();
      picker.current = undefined;
    };
  }, []);
  useEffect(() => {
    if (skipFirstUpdate.current) {
      skipFirstUpdate.current = false;
      return;
    }
    picker.current?.update(latest.current);
  });

  const mergedClassName = [className, effectiveOptions.classNames?.root].filter(Boolean).join(" ");
  return (
    <WidgetErrorBoundary name="picker" onError={effectiveOptions.onError}>
      <WidgetStyles sheets={pickerSheets} unstyled={unstyled} nonce={styleNonce} />
      <div
        {...scheme}
        {...attributes}
        ref={root}
        style={themeStyle ? { ...themeStyle, ...attributes.style } : attributes.style}
        dangerouslySetInnerHTML={html}
        className={mergedClassName || undefined}
        data-cl-widget="picker"
      />
    </WidgetErrorBoundary>
  );
});

/**
 * Lists a site's folders and assets for your users to choose one or several, with search, and
 * calls `onSelect` with each chosen asset's ID and URL. It needs a client token from your server:
 * `token`, `getToken` or `tokenUrl`.
 *
 * For a layout of your own, put its pieces inside `CalmLensMediaPicker.Root`.
 */
export const CalmLensMediaPicker = /* @__PURE__ */ Object.assign(StyledMediaPicker, pickerPieces);

export { type UseCalmLensMediaPickerResult, useCalmLensMediaPicker } from "./PickerPieces";
