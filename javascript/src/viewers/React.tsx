"use client";
// React asset viewers (preview): `CalmLensText`, `CalmLensDocument` and
// `CalmLensSpreadsheet`. Each mounts the shared viewer from `calmlens/ui` into its element
// once it is in the page.

import {
  type CSSProperties,
  type ForwardedRef,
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
import { useCalmLensContext } from "../ui/ReactContext";
import { lookAttributes } from "../ui/ReactLook";
import { viewerSheets } from "../ui/ReactStyleSheets";
import { WidgetStyles } from "../ui/ReactStyles";
import { WidgetErrorBoundary } from "../ui/ReactWidget";
import {
  ASSET_VIEWERS,
  type AssetViewer,
  type AssetViewerName,
  type AssetViewerOptionsByKind,
  type DocumentViewerOptions,
  type SpreadsheetViewerOptions,
  type TextViewerOptions,
} from "../ui/viewers";
import { renderViewerPreview } from "../ui/viewers/Preview";
import { splitViewerProps } from "./Options";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface CalmLensViewerHandle {
  readonly element: HTMLDivElement | null;
}

type ElementProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  /** Leaves out the stylesheet the viewers render, so you can style the `[data-cl-widget="viewer"]` attributes. */
  unstyled?: boolean;
  /** CSP nonce for hoisted widget `<style>` tags when not using `CalmLensProvider.styleNonce`. */
  styleNonce?: string;
  className?: string;
  style?: CSSProperties;
};

export type CalmLensTextProps = TextViewerOptions & ElementProps;
export type CalmLensDocumentProps = DocumentViewerOptions & ElementProps;
export type CalmLensSpreadsheetProps = SpreadsheetViewerOptions & ElementProps;

/** Mounts a viewer into the element after it renders, and shows each render's options. */
function Viewer<K extends AssetViewerName>({
  kind,
  props,
  viewerRef,
}: {
  kind: K;
  props: AssetViewerOptionsByKind[K] & ElementProps;
  viewerRef: ForwardedRef<CalmLensViewerHandle>;
}) {
  const ctx = useCalmLensContext();
  const { options: rawOptions, rest } = splitViewerProps<K, typeof props>(props);
  const { unstyled, styleNonce, className, ...attributes } = rest as ElementProps;
  const options = {
    ...rawOptions,
    viewerClaims:
      ctx?.viewerClaims || rawOptions.viewerClaims
        ? { ...ctx?.viewerClaims, ...rawOptions.viewerClaims }
        : undefined,
    messages:
      ctx?.messages || rawOptions.messages
        ? { ...ctx?.messages, ...rawOptions.messages }
        : undefined,
    icons: mergeIcons(ctx?.icons, rawOptions.icons),
    classNames: mergeClassNames(ctx?.classNames, rawOptions.classNames),
    locale: rawOptions.locale ?? ctx?.locale,
  } as AssetViewerOptionsByKind[K];

  const root = useRef<HTMLDivElement>(null);
  const viewer = useRef<AssetViewer<AssetViewerOptionsByKind[K]>>(undefined);
  const skipFirstUpdate = useRef(true);
  const latest = useRef(options);
  // Freeze the initial HTML. The mounted widget owns subsequent updates.
  const [preview] = useState(() => renderViewerPreview(kind, options));

  useImperativeHandle(
    viewerRef,
    () => ({
      get element() {
        return root.current;
      },
    }),
    [],
  );

  useIsomorphicLayoutEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    skipFirstUpdate.current = true;
    const mounted = ASSET_VIEWERS[kind](root.current!, latest.current);
    viewer.current = mounted;
    return () => {
      mounted.destroy();
      viewer.current = undefined;
    };
  }, [kind]);
  // Every render: the viewer loads again only when what it shows changed.
  useEffect(() => {
    if (skipFirstUpdate.current) {
      skipFirstUpdate.current = false;
      return;
    }
    viewer.current?.update(latest.current);
  });

  return (
    <WidgetErrorBoundary name="viewer">
      <WidgetStyles sheets={viewerSheets} unstyled={unstyled} nonce={styleNonce} />
      <div
        {...attributes}
        ref={root}
        dangerouslySetInnerHTML={{ __html: preview }}
        {...lookAttributes(className, options.classNames, options.locale)}
        data-cl-widget="viewer"
        data-cl-kind={kind}
      />
    </WidgetErrorBoundary>
  );
}

/** Shows a text asset's text, escaped, in a scrolling region. */
export const CalmLensText = /* @__PURE__ */ forwardRef<CalmLensViewerHandle, CalmLensTextProps>(
  function CalmLensText(props, ref) {
    return <Viewer kind="text" props={props} viewerRef={ref} />;
  },
);

/** Shows a PDF, or a document rendered as one, a page at a time with pdf.js (loaded lazily). */
export const CalmLensDocument = /* @__PURE__ */ forwardRef<
  CalmLensViewerHandle,
  CalmLensDocumentProps
>(function CalmLensDocument(props, ref) {
  return <Viewer kind="document" props={props} viewerRef={ref} />;
});

/** Shows a spreadsheet's sheets as tabs and paged tables, from its extracted text. */
export const CalmLensSpreadsheet = /* @__PURE__ */ forwardRef<
  CalmLensViewerHandle,
  CalmLensSpreadsheetProps
>(function CalmLensSpreadsheet(props, ref) {
  return <Viewer kind="spreadsheet" props={props} viewerRef={ref} />;
});

export {
  /** @deprecated Use `CalmLensDocument`. */
  CalmLensDocument as CalmLensDocumentViewer,
  /** @deprecated Use `CalmLensSpreadsheet`. */
  CalmLensSpreadsheet as CalmLensSpreadsheetViewer,
  /** @deprecated Use `CalmLensText`. */
  CalmLensText as CalmLensTextViewer,
};
/** @deprecated Use `CalmLensTextProps`. */
export type CalmLensTextViewerProps = CalmLensTextProps;
/** @deprecated Use `CalmLensDocumentProps`. */
export type CalmLensDocumentViewerProps = CalmLensDocumentProps;
/** @deprecated Use `CalmLensSpreadsheetProps`. */
export type CalmLensSpreadsheetViewerProps = CalmLensSpreadsheetProps;
