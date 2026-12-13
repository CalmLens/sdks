/** Shared native button props. Each binding supplies its own children and event handlers. */
type Variant = "primary" | "outline" | "light" | "bare" | "icon";

export function widgetButton(
  variant: Variant = "primary",
  options: { type?: "button" | "submit"; size?: "small"; className?: string } = {},
) {
  return {
    type: options.type ?? "button",
    class: widgetButtonClass(options.className),
    "data-variant": variant,
    "data-size": options.size,
  };
}

/** Links that look like buttons keep their native link semantics. */
export function widgetButtonClass(extra?: string) {
  return extra ? `calmlens-button ${extra}` : "calmlens-button";
}

/** The bindings share each action's appearance, even where they render native elements differently. */
export const widgetButtons = {
  choose: widgetButton("outline"),
  camera: widgetButton("outline", { className: "calmlens-camera-button" }),
  chooseAnother: widgetButton("outline", { size: "small" }),
  retry: widgetButton("icon"),
  remove: widgetButton("icon"),
  reveal: widgetButton("light"),
  website: { class: widgetButtonClass() },
  document: { class: widgetButtonClass("calmlens-asset__open") },
} as const;

export const BUTTON_STYLES = `
.calmlens-button {
  font: inherit; font-weight: 500; font-size: 0.875em; padding: 7px 14px; border-radius: var(--calmlens-control-radius); cursor: pointer;
  margin: 0; width: auto; text-transform: none; letter-spacing: normal;
  border: 1px solid var(--calmlens-accent); background: var(--calmlens-accent); color: var(--calmlens-accent-text);
  white-space: nowrap; transition: background-color 150ms, border-color 150ms;
}
.calmlens-button:where([data-variant="light"]) { border-color: #fff; background: #fff; color: #111; }
.calmlens-button:where([data-variant="outline"], [data-variant="bare"], [data-variant="icon"]) {
  background: none; color: inherit; border-color: transparent;
}
.calmlens-button:where([data-variant="outline"]) {
  background: var(--calmlens-outline-background, transparent);
  border-color: var(--calmlens-outline-border, var(--calmlens-border));
  border-radius: var(--calmlens-outline-radius, var(--calmlens-control-radius));
}
.calmlens-button:where([data-variant="bare"]) { padding: 4px 8px; min-block-size: 32px; }
.calmlens-button:where([data-variant="icon"]) { display: grid; place-items: center; width: 30px; height: 30px; padding: 0; }
.calmlens-button:where([data-size="small"]) { padding: 4px 10px; }
.calmlens-button:hover:not(:disabled) { filter: brightness(1.08); }
.calmlens-button[data-variant="light"]:hover:not(:disabled) { filter: brightness(0.92); }
.calmlens-button:is([data-variant="outline"], [data-variant="bare"], [data-variant="icon"]):hover:not(:disabled) {
  filter: none; background: var(--calmlens-button-hover, color-mix(in srgb, var(--calmlens-accent) 8%, transparent));
}
.calmlens-button[data-variant="outline"]:hover:not(:disabled) {
  border-color: var(--calmlens-accent);
}
.calmlens-button[data-variant="icon"]:hover:not(:disabled) { border-color: var(--calmlens-border); }
.calmlens-button:disabled:not([aria-busy="true"]) {
  cursor: not-allowed; border-style: dashed; background: none; color: var(--calmlens-muted); border-color: var(--calmlens-border);
}
.calmlens-button[aria-busy="true"] { display: inline-grid; place-items: center; cursor: progress; }
.calmlens-button[aria-busy="true"] > * { grid-area: 1 / 1; }
.calmlens-button[aria-busy="true"] > span { visibility: hidden; }
`;
