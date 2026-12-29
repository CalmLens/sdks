"use client";
// `CalmLensComposer` for React. Renders a structural SSR preview and mounts `createComposer` from
// `calmlens/ui` after hydration.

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
import { renderComposerPreview } from "../ui/composer/Preview";
import {
  COMPOSER_OPTION_NAMES,
  type ComposerOptions,
  type ComposerWidget,
  createComposer,
} from "../ui/composer/Widget";
import { mergeIcons } from "../ui/Icons";
import { useCalmLensContext } from "../ui/ReactContext";
import { composerSheets } from "../ui/ReactStyleSheets";
import { WidgetStyles } from "../ui/ReactStyles";
import { WidgetErrorBoundary } from "../ui/ReactWidget";
import { serverTheme } from "../ui/ServerTheme";
import { composerPieces } from "./Pieces";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface CalmLensComposerHandle {
  readonly element: HTMLDivElement | null;
  readonly value: string;
  readonly files: readonly File[];
  clear(): void;
  focus(): void;
}

export type CalmLensComposerProps = ComposerOptions &
  Omit<HTMLAttributes<HTMLDivElement>, "children" | keyof ComposerOptions> & {
    /** Leaves out the stylesheet, so you can style `[data-cl-widget="composer"]` yourself. */
    unstyled?: boolean;
    /** CSP nonce for hoisted widget `<style>` tags when not using `CalmLensProvider.styleNonce`. */
    styleNonce?: string;
    className?: string;
    style?: CSSProperties;
  };

const OPTION_NAMES: ReadonlySet<string> = /* @__PURE__ */ new Set(COMPOSER_OPTION_NAMES);

/** The composer with its own layout. */
const StyledComposer = /* @__PURE__ */ forwardRef<CalmLensComposerHandle, CalmLensComposerProps>(
  function CalmLensComposer(props, ref) {
    const ctx = useCalmLensContext<File>();
    const options: Record<string, unknown> = {};
    const rest: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(props)) {
      (OPTION_NAMES.has(name) ? options : rest)[name] = value;
    }
    const { unstyled, styleNonce, className, ...attributes } = rest as Omit<
      CalmLensComposerProps,
      keyof ComposerOptions
    >;
    const rawOptions = options as unknown as ComposerOptions;
    const effectiveOptions: ComposerOptions = {
      ...rawOptions,
      projectId: rawOptions.projectId ?? ctx?.projectId,
      uploaderId: rawOptions.uploaderId ?? ctx?.uploaderId,
      token: rawOptions.token ?? ctx?.token,
      getToken: rawOptions.getToken ?? ctx?.getToken,
      tokenUrl: rawOptions.tokenUrl ?? ctx?.tokenUrl,
      baseUrl: rawOptions.baseUrl ?? ctx?.baseUrl,
      cdnBaseUrl: rawOptions.cdnBaseUrl ?? ctx?.cdnBaseUrl,
      createUploadClient: rawOptions.createUploadClient ?? ctx?.createClient,
      upload: rawOptions.upload ?? ctx?.upload,
      theme: rawOptions.theme !== undefined ? rawOptions.theme : ctx?.theme,
      icons: mergeIcons(ctx?.icons, rawOptions.icons),
      classNames: mergeClassNames(ctx?.classNames, rawOptions.classNames),
      locale: rawOptions.locale ?? ctx?.locale,
    };

    const root = useRef<HTMLDivElement>(null);
    const composer = useRef<ComposerWidget>(undefined);
    const skipFirstUpdate = useRef(true);
    const latest = useRef(effectiveOptions);
    // Freeze the initial HTML. The mounted widget owns subsequent updates.
    const [{ html, scheme, themeStyle }] = useState(() => {
      const { style, ...first } = serverTheme(effectiveOptions);
      return {
        html: { __html: renderComposerPreview(effectiveOptions) },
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
        get value() {
          return composer.current?.value ?? "";
        },
        get files() {
          return composer.current?.files ?? [];
        },
        clear() {
          composer.current?.clear();
        },
        focus() {
          composer.current?.focus();
        },
      }),
      [],
    );

    useIsomorphicLayoutEffect(() => {
      latest.current = effectiveOptions;
    });

    useEffect(() => {
      skipFirstUpdate.current = true;
      const mounted = createComposer(root.current!, latest.current);
      composer.current = mounted;
      return () => {
        mounted.destroy();
        composer.current = undefined;
      };
    }, []);

    useEffect(() => {
      if (skipFirstUpdate.current) {
        skipFirstUpdate.current = false;
        return;
      }
      composer.current?.update(latest.current);
    });

    const mergedClassName = [className, effectiveOptions.classNames?.root]
      .filter(Boolean)
      .join(" ");
    return (
      <WidgetErrorBoundary name="composer" onError={effectiveOptions.onError}>
        <WidgetStyles sheets={composerSheets} unstyled={unstyled} nonce={styleNonce} />
        <div
          {...scheme}
          {...attributes}
          ref={root}
          style={themeStyle ? { ...themeStyle, ...attributes.style } : attributes.style}
          dangerouslySetInnerHTML={html}
          className={mergedClassName || undefined}
          data-cl-widget="composer"
        />
      </WidgetErrorBoundary>
    );
  },
);

/**
 * A text and media composer widget. Supports custom submit handlers, direct asset uploads via
 * `uploaderId` and `token`, and bundle uploads via `startAttachments`.
 *
 * For a layout of your own, put its pieces inside `CalmLensComposer.Root`.
 */
export const CalmLensComposer = /* @__PURE__ */ Object.assign(StyledComposer, composerPieces);

export {
  type ComposerAttachmentProps,
  type UseCalmLensComposerResult,
  useCalmLensComposer,
} from "./Pieces";
