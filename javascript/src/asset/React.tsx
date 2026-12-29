"use client";

import {
  forwardRef,
  type HTMLAttributes,
  type ReactNode,
  useImperativeHandle,
  useRef,
} from "react";
import { drawPart } from "../ui/NativePieces";
import type { AssetProps } from "../ui/Props";
import type { StyleOptions } from "../ui/ReactProps";
import { assetSheets } from "../ui/ReactStyleSheets";
import { WidgetStyles } from "../ui/ReactStyles";
import { WidgetErrorBoundary } from "../ui/ReactWidget";
import { ageGate, content, unavailable, useAsset } from "./Parts";
import { assetPieces } from "./Pieces";

export interface CalmLensAssetHandle {
  readonly element: HTMLElement | null;
  refresh(): Promise<string>;
  play(): Promise<void> | undefined;
  pause(): void;
}

export type CalmLensAssetProps = AssetProps &
  StyleOptions &
  Omit<
    HTMLAttributes<HTMLElement>,
    "children" | "placeholder" | "onLoad" | "onError" | "onPlay" | "onEnded" | "onTimeUpdate"
  > & {
    /** Replaces the unavailable notice. */
    renderUnavailable?: () => ReactNode;
    /** Replaces the age notice; call `confirm` from your own reveal button. */
    renderAgeGate?: (props: { placeholderUrl?: string; confirm?: () => void }) => ReactNode;
  };

/** The asset with its own layout. */
const StyledAsset = /* @__PURE__ */ forwardRef<CalmLensAssetHandle, CalmLensAssetProps>(
  function CalmLensAsset(
    { renderUnavailable, renderAgeGate, unstyled, styleNonce, className, style, ...props },
    ref,
  ) {
    const { attributes, asset, actions } = useAsset(props);
    const { view, confirm } = asset;
    const root = useRef<HTMLElement>(null);
    useImperativeHandle(
      ref,
      () => ({
        get element() {
          return root.current;
        },
        ...actions,
      }),
      [actions],
    );
    const { attributes: box, children } = content(asset);
    const { "data-cl-part": _, style: boxStyle, ...shown } = box;
    return (
      <WidgetErrorBoundary name="asset">
        <figure
          {...attributes}
          ref={root}
          className={className}
          data-cl-widget="asset"
          {...shown}
          style={{ ...boxStyle, ...style }}
        >
          <WidgetStyles sheets={assetSheets} unstyled={unstyled} nonce={styleNonce} />
          {children}
          {view.kind === "age-restricted" && renderAgeGate
            ? renderAgeGate({ placeholderUrl: view.placeholderUrl, confirm })
            : drawPart("figcaption", ageGate(asset))}
          {view.kind === "unavailable" && renderUnavailable
            ? renderUnavailable()
            : drawPart("figcaption", unavailable(asset))}
        </figure>
      </WidgetErrorBoundary>
    );
  },
);

/**
 * Shows any asset from its asset URL (public, or signed by your server), natively in the page: an
 * image with responsive widths, a website's screenshot and link, video and audio with their
 * adaptive stream, a document, text or spreadsheet viewer, or a preview still or file icon. It
 * reads `{src}/info` once mounted, unless `info` is given, in which case the first render, on the
 * server too, is the real element. Age-restricted content stays behind its blurred placeholder
 * and a reveal button; content the CDN refuses shows the unavailable notice.
 *
 * For a layout of your own, put its pieces inside `CalmLensAsset.Root`.
 */
export const CalmLensAsset = /* @__PURE__ */ Object.assign(StyledAsset, assetPieces);

export {
  type CalmLensAssetRootProps,
  type UseCalmLensAssetResult,
  useCalmLensAsset,
} from "./Pieces";
