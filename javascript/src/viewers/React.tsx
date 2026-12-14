"use client";
// React asset viewers (preview): `CalmLensTextViewer`, `CalmLensDocumentViewer` and
// `CalmLensSpreadsheetViewer`. Each mounts the shared viewer from `calmlens/ui` into its element
// once it is in the page.

import { type CSSProperties, type HTMLAttributes, useEffect, useRef, useState } from "react";
import { viewerSheets, WidgetStyles } from "../ui/ReactStyles";
import { renderViewerPreview } from "../ui/ServerPreview";
import {
  ASSET_VIEWERS,
  type AssetViewer,
  type AssetViewerName,
  type AssetViewerOptionsByKind,
  type DocumentViewerOptions,
  type SpreadsheetViewerOptions,
  type TextViewerOptions,
} from "../ui/viewers";
import { splitViewerProps } from "./Options";

type ElementProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  /** Leaves out the stylesheet the viewers render, so you can style the `[data-cl-widget="viewer"]` attributes. */
  unstyled?: boolean;
  className?: string;
  style?: CSSProperties;
};

export type CalmLensTextViewerProps = TextViewerOptions & ElementProps;
export type CalmLensDocumentViewerProps = DocumentViewerOptions & ElementProps;
export type CalmLensSpreadsheetViewerProps = SpreadsheetViewerOptions & ElementProps;

/** Mounts a viewer into the element after it renders, and shows each render's options. */
function Viewer<K extends AssetViewerName>({
  kind,
  props,
}: {
  kind: K;
  props: AssetViewerOptionsByKind[K] & ElementProps;
}) {
  const { options, rest } = splitViewerProps<K, typeof props>(props);
  const { unstyled, className, ...attributes } = rest as ElementProps;
  const root = useRef<HTMLDivElement>(null);
  const viewer = useRef<AssetViewer<AssetViewerOptionsByKind[K]>>(undefined);
  const skipFirstUpdate = useRef(true);
  const latest = useRef(options);
  // Freeze the initial HTML. The mounted widget owns subsequent updates.
  const [preview] = useState(() => renderViewerPreview(kind, options));
  latest.current = options;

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
    viewer.current?.update(options);
  });

  return (
    <>
      <WidgetStyles sheets={viewerSheets} unstyled={unstyled} />
      <div
        {...attributes}
        ref={root}
        dangerouslySetInnerHTML={{ __html: preview }}
        className={className}
        data-cl-widget="viewer"
        data-cl-kind={kind}
      />
    </>
  );
}

/** Shows a text asset's text, escaped, in a scrolling region. */
export function CalmLensTextViewer(props: CalmLensTextViewerProps) {
  return <Viewer kind="text" props={props} />;
}

/** Shows a PDF, or a document rendered as one, a page at a time with pdf.js (loaded lazily). */
export function CalmLensDocumentViewer(props: CalmLensDocumentViewerProps) {
  return <Viewer kind="document" props={props} />;
}

/** Shows a spreadsheet's sheets as tabs and paged tables, from its extracted text. */
export function CalmLensSpreadsheetViewer(props: CalmLensSpreadsheetViewerProps) {
  return <Viewer kind="spreadsheet" props={props} />;
}
