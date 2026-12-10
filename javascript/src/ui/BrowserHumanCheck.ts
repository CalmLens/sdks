// The uploader's human check in a browser: when the uploader's site asks visitors for one, CalmLens's
// check runs in a CDN frame at the bottom of the page, hidden unless the visitor needs to click.
// `UploadController` uses it by default wherever there is a page; React Native apps pass their own
// `humanCheck`.

import type { CalmLensAppClientOptions } from "../client/CalmLensTypes";
import type { HumanCheckAction } from "../contract/HumanCheck";
import { humanCheckAppearance } from "../contract/HumanCheck";
import { renderHumanCheck } from "./comments/HumanCheck";

type HumanCheckRunner = NonNullable<CalmLensAppClientOptions["humanCheck"]>;

/** Whether this runs in a page, where the CDN frame can show. */
export const canShowHumanCheck = () =>
  typeof document !== "undefined" && typeof window !== "undefined" && Boolean(document.body);

/** Runs CalmLens's human check in a frame added to the page, resolving with its token. */
export const browserHumanCheck =
  (
    options: {
      cdnBaseUrl?: string;
      title?: string;
      /** The uploader's colour scheme; the visitor's preference when not given. */
      theme?: () => "light" | "dark";
    } = {},
  ): HumanCheckRunner =>
  async (required) => {
    const title = options.title ?? "Human check";
    const holder = document.createElement("div");
    holder.setAttribute("role", "dialog");
    holder.setAttribute("aria-label", title);
    holder.className = "calmlens-human-check";
    Object.assign(holder.style, {
      position: "fixed",
      insetInline: "0",
      bottom: "16px",
      display: "flex",
      justifyContent: "center",
      zIndex: "2147483647",
      pointerEvents: "none",
    });
    let shown: HTMLIFrameElement | undefined;
    const check = renderHumanCheck({
      cdnBaseUrl: options.cdnBaseUrl,
      theme:
        options.theme?.() ??
        (globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
      title,
      action: required.action as HumanCheckAction,
      appearance: humanCheckAppearance(required.mode),
      // Called during rendering for `always`; the frame's style below covers that case.
      onInteractive: () => {
        if (shown) shown.style.height = "65px";
      },
    });
    Object.assign(check.frame.style, {
      border: "0",
      width: "300px",
      maxWidth: "100%",
      height: check.frame.dataset.interactive === undefined ? "0" : "65px",
      pointerEvents: "auto",
    });
    shown = check.frame;
    holder.append(check.frame);
    document.body.append(holder);
    try {
      return await check.token();
    } finally {
      check.remove();
      holder.remove();
    }
  };
