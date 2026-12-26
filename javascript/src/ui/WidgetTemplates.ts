import { html, nothing, type TemplateResult } from "lit-html";
import { type IconName, iconAttributes, iconPath, type WidgetIcons } from "./Icons";

export const iconTemplate = (
  name: IconName,
  icons?: WidgetIcons,
  part?: string,
  size = 18,
  filled = false,
): TemplateResult => {
  const { viewBox, fill, stroke } = iconAttributes(name, icons);
  return html`
  <svg
    data-cl-part=${part ?? nothing}
    data-cl-filled=${filled ? "" : nothing}
    width=${size}
    height=${size}
    viewBox=${viewBox}
    fill=${fill}
    stroke=${stroke}
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d=${iconPath(name, icons)} />
  </svg>
`;
};

export const spinnerTemplate = (icons?: WidgetIcons): TemplateResult =>
  iconTemplate("spinner", icons, "spinner");

/** A button that keeps its label's width while it's busy. */
export const buttonTemplate = (options: {
  label: string;
  variant?: "primary" | "outline" | "bare";
  type?: "button" | "submit";
  small?: boolean;
  busy?: boolean;
  disabled?: boolean;
  icons?: WidgetIcons;
  onClick?: () => void;
}): TemplateResult => html`
  <button
    type=${options.type ?? "button"}
    data-cl-button=${options.variant ?? "outline"}
    data-cl-size=${options.small ? "small" : nothing}
    aria-busy=${options.busy ? "true" : nothing}
    aria-label=${options.busy ? options.label : nothing}
    ?disabled=${Boolean(options.disabled)}
    @click=${() => {
      if (!options.busy) options.onClick?.();
    }}
  >${options.busy ? html`<span aria-hidden="true">${options.label}</span>${spinnerTemplate(options.icons)}` : options.label}</button>
`;
