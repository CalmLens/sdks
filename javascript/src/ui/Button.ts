/** Shared native button props. Each binding supplies its own children and event handlers. */
type Variant = "primary" | "outline" | "light" | "bare" | "icon";

export function widgetButton(
  variant: Variant = "primary",
  options: { type?: "button" | "submit"; size?: "small"; part?: string } = {},
) {
  return {
    type: options.type ?? "button",
    "data-cl-button": variant,
    "data-cl-size": options.size,
    "data-cl-part": options.part,
  };
}

/** Links that look like buttons keep their native link semantics. */
export function widgetButtonAttrs(part?: string, variant: Variant = "primary") {
  return {
    "data-cl-button": variant,
    ...(part ? { "data-cl-part": part } : {}),
  };
}

/** The bindings share each action's appearance, even where they render native elements differently. */
export const widgetButtons = {
  choose: /* @__PURE__ */ widgetButton("outline"),
  camera: /* @__PURE__ */ widgetButton("outline", { part: "camera" }),
  chooseAnother: /* @__PURE__ */ widgetButton("outline", { size: "small" }),
  retry: /* @__PURE__ */ widgetButton("icon"),
  remove: /* @__PURE__ */ widgetButton("icon"),
  reveal: /* @__PURE__ */ widgetButton("light"),
  website: /* @__PURE__ */ widgetButtonAttrs(),
  document: /* @__PURE__ */ widgetButtonAttrs("asset-open"),
} as const;

export const BUTTON_STYLES = `
[data-cl-button] {
  font: inherit; font-weight: 500; font-size: 0.875em; padding: 7px 14px; border-radius: var(--calmlens-control-radius); cursor: pointer;
  margin: 0; width: auto; text-transform: none; letter-spacing: normal;
  border: 1px solid var(--calmlens-primary); background: var(--calmlens-primary); color: var(--calmlens-primary-text);
  white-space: nowrap;
}
@media (prefers-reduced-motion: no-preference) {
  [data-cl-button] { transition: background-color 150ms, border-color 150ms; }
}
[data-cl-button="light"] { border-color: #fff; background: #fff; color: #111; }
:is([data-cl-button="outline"], [data-cl-button="bare"], [data-cl-button="icon"]) {
  background: none; color: inherit; border-color: transparent;
}
[data-cl-button="outline"] {
  background: var(--calmlens-outline-background, transparent);
  border-color: var(--calmlens-outline-border, var(--calmlens-control-border));
  border-radius: var(--calmlens-outline-radius, var(--calmlens-control-radius));
}
[data-cl-button="bare"] { padding: 4px 8px; min-block-size: 32px; }
[data-cl-button="icon"] { display: grid; place-items: center; width: 30px; height: 30px; padding: 0; }
[data-cl-button][data-cl-size="small"] { padding: 4px 10px; }
[data-cl-button]:hover:not(:disabled) { filter: brightness(1.08); }
[data-cl-button="light"]:hover:not(:disabled) { filter: brightness(0.92); }
:is([data-cl-button="outline"], [data-cl-button="bare"], [data-cl-button="icon"]):hover:not(:disabled) {
  filter: none; background: var(--calmlens-button-hover, color-mix(in srgb, var(--calmlens-primary) 8%, transparent));
}
[data-cl-button="outline"]:hover:not(:disabled) {
  border-color: var(--calmlens-hover-border);
}
[data-cl-button="icon"]:hover:not(:disabled) { border-color: var(--calmlens-border); }
[data-cl-button]:disabled:not([aria-busy="true"]) {
  cursor: not-allowed; border-style: dashed; background: none; color: var(--calmlens-muted); border-color: var(--calmlens-border);
}
[data-cl-button][aria-busy="true"] { display: inline-grid; place-items: center; cursor: progress; }
[data-cl-button][aria-busy="true"] > * { grid-area: 1 / 1; }
[data-cl-button][aria-busy="true"] > span { visibility: hidden; }
@media (forced-colors: active) {
  [data-cl-button] { border-color: ButtonText; background: ButtonFace; color: ButtonText; }
  [data-cl-button="primary"] { border-color: Highlight; background: Highlight; color: HighlightText; }
  [data-cl-button]:hover:not(:disabled) { filter: none; border-color: Highlight; }
  [data-cl-button]:disabled:not([aria-busy="true"]) { color: GrayText; border-color: GrayText; }
}
`;
