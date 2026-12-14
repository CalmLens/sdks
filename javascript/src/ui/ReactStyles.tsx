"use client";

import * as React from "react";
import { useEffect, useLayoutEffect } from "react";
import {
  assetSheets,
  commentSheets,
  composerSheets,
  mediaSheets,
  pickerSheets,
  renderStyleTags,
  type StyleSheetEntry,
  uploaderSheets,
  viewerSheets,
} from "./ReactStyleSheets";
import { useCalmLensContext } from "./ReactUpload";

export {
  assetSheets,
  commentSheets,
  composerSheets,
  mediaSheets,
  pickerSheets,
  type StyleSheetEntry,
  uploaderSheets,
  viewerSheets,
};

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
const reactMajor = typeof React.version === "string" ? Number.parseInt(React.version, 10) : 0;
const SUPPORTS_STYLE_PRECEDENCE = Number.isFinite(reactMajor) && reactMajor >= 19;

const headStyleCounts = /* @__PURE__ */ new Map<string, number>();

function LegacyWidgetStyles({
  sheets,
  nonce,
}: {
  sheets: readonly StyleSheetEntry[];
  nonce?: string;
}) {
  useIsomorphicLayoutEffect(() => {
    const head = globalThis.document?.head;
    if (!head) return;
    const mountedIds: string[] = [];
    for (const { id, css } of sheets) {
      const count = headStyleCounts.get(id) ?? 0;
      headStyleCounts.set(id, count + 1);
      mountedIds.push(id);
      if (!head.querySelector(`style[data-calmlens-style="${id}"]`)) {
        const style = head.ownerDocument.createElement("style");
        style.dataset.calmlensStyle = id;
        if (nonce) style.nonce = nonce;
        style.textContent = css;
        head.append(style);
      }
    }
    return () => {
      for (const id of mountedIds) {
        const next = (headStyleCounts.get(id) ?? 1) - 1;
        if (next <= 0) {
          headStyleCounts.delete(id);
          head.querySelector(`style[data-calmlens-style="${id}"]`)?.remove();
        } else {
          headStyleCounts.set(id, next);
        }
      }
    };
  }, [sheets, nonce]);
  return null;
}

/**
 * React 19 hoists each sheet once per page, including during server rendering; React 18 and
 * Preact inject deduplicated `<style>` nodes into `document.head` via layout effect.
 */
export function WidgetStyles({
  unstyled,
  sheets,
  nonce,
}: {
  unstyled?: boolean;
  sheets: readonly StyleSheetEntry[];
  nonce?: string;
}) {
  const ctx = useCalmLensContext();
  const effectiveNonce = nonce ?? ctx?.styleNonce;
  if (unstyled) return null;
  if (SUPPORTS_STYLE_PRECEDENCE) return renderStyleTags(sheets, false, effectiveNonce);
  return <LegacyWidgetStyles sheets={sheets} nonce={effectiveNonce} />;
}
