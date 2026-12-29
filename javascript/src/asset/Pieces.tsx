"use client";

// The asset's pieces, for a layout of your own: `CalmLensAsset.Root` and what goes in it.
import {
  type ForwardRefExoticComponent,
  forwardRef,
  type HTMLAttributes,
  type ReactNode,
  type RefAttributes,
  useMemo,
} from "react";
import { createNativePieces } from "../ui/NativePieces";
import type { AssetProps } from "../ui/Props";
import { assignRef, type StyleOptions } from "../ui/ReactProps";
import { assetSheets } from "../ui/ReactStyleSheets";
import { WidgetStyles } from "../ui/ReactStyles";
import * as parts from "./Parts";

export type CalmLensAssetRootProps = AssetProps &
  StyleOptions &
  Omit<HTMLAttributes<HTMLDivElement>, keyof AssetProps | "children"> & {
    children?: ReactNode;
  };

export interface UseCalmLensAssetResult extends parts.AssetWidgetState {
  /** Asks `onExpired` for a fresh asset URL. */
  refresh(): Promise<string>;
  /** Plays video or audio. */
  play(): Promise<void> | undefined;
  pause(): void;
  /** Calls `onAgeConfirmRequest`, when you gave one. */
  confirmAge?: () => void;
}

interface AssetValue {
  asset: parts.Asset;
  actions: Pick<UseCalmLensAssetResult, "refresh" | "play" | "pause">;
}

const created = /* @__PURE__ */ (() => {
  const { Provider, useRoot, piece } = createNativePieces<AssetValue>("CalmLensAsset");

  const Root = forwardRef<HTMLDivElement, CalmLensAssetRootProps>(function Root(
    { unstyled, styleNonce, children, ...props },
    ref,
  ) {
    const { root, attributes, asset, actions } = parts.useAsset(props);
    const attach = useMemo(
      () => (node: HTMLDivElement | null) => {
        root.current = node;
        assignRef(ref, node);
      },
      [root, ref],
    );
    return (
      <Provider value={{ asset, actions }}>
        <WidgetStyles sheets={assetSheets} unstyled={unstyled} nonce={styleNonce} />
        <div {...attributes} ref={attach} data-cl-widget="asset" data-cl-composed="">
          {children}
        </div>
      </Provider>
    );
  }) as ForwardRefExoticComponent<CalmLensAssetRootProps & RefAttributes<HTMLDivElement>>;
  Root.displayName = "CalmLensAsset.Root";

  return {
    useRoot,
    pieces: {
      /** Finds out what to show. It takes every option `CalmLensAsset` does, and your layout. */
      Root,
      /**
       * The image, player, viewer or file icon, in a box of its size. Behind an age notice it's the
       * blurred placeholder, and there's none for an asset that's unavailable.
       */
      Content: piece("Content", "div", ({ asset }) =>
        asset.view.kind === "unavailable" ? undefined : parts.content(asset),
      ),
      /** That the asset is age-restricted for this viewer. */
      AgeGate: piece("AgeGate", "div", ({ asset }) => parts.ageGate(asset)),
      /** Calls `onAgeConfirmRequest`. There's none without it. */
      Reveal: piece("Reveal", "button", ({ asset }) => parts.reveal(asset)),
      /** That the asset can't be shown. */
      Unavailable: piece("Unavailable", "div", ({ asset }) => parts.unavailable(asset)),
    },
  };
})();

export const assetPieces = /* @__PURE__ */ (() => created.pieces)();

/**
 * What the asset around it shows, and what can be done with it, for elements of your own. Use it
 * inside `CalmLensAsset.Root`.
 */
export const useCalmLensAsset = (): UseCalmLensAssetResult => {
  const { asset, actions } = created.useRoot("useCalmLensAsset");
  const { view, state, current, availability, alt, confirm } = asset;
  const error = current.error ?? state.error;
  return useMemo(
    () => ({
      view,
      status: current.state,
      info: state.info,
      availability,
      alt,
      error,
      ...actions,
      confirmAge: confirm,
    }),
    [view, current.state, state.info, availability, alt, error, actions, confirm],
  );
};
