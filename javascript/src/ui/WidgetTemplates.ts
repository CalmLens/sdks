import { html, nothing, type TemplateResult } from "lit-html";
import { type IconName, iconAttributes, iconPath, SPINNER_PART, type WidgetIcons } from "./Icons";
import { NOTICE_ROLES, type NoticeTone } from "./Notice";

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
  iconTemplate("spinner", icons, SPINNER_PART);

/** What every widget shows until its content arrives; `drawLoading` draws the same for viewers. */
export const loadingTemplate = (message: string, icons?: WidgetIcons): TemplateResult =>
  html`<span data-cl-part="loading">${spinnerTemplate(icons)}<span>${message}</span></span>`;

/**
 * What stands in for a widget's content while it loads, when it couldn't, or when there's none.
 * `drawNotice` draws the same for viewers. `part` is the widget's own name for it.
 */
export const noticeTemplate = (options: {
  part: string;
  tone: NoticeTone;
  message: string;
  /** Above the message, as the widget's own heading. */
  title?: TemplateResult;
  action?: { label: string; onClick: () => void; focusKey?: string };
  icons?: WidgetIcons;
}): TemplateResult => html`
  <div
    data-cl-part=${options.part}
    data-cl-notice=${options.tone}
    role=${NOTICE_ROLES[options.tone] ?? nothing}
    aria-label=${options.tone === "loading" ? options.message : nothing}
  >
    ${options.title ?? nothing}
    ${
      options.tone === "loading"
        ? loadingTemplate(options.message, options.icons)
        : options.message
          ? html`<p>${options.message}</p>`
          : nothing
    }
    ${options.action ? buttonTemplate(options.action) : nothing}
  </div>
`;

/** Why an action failed, beside its controls. With `focusKey`, the widget can move focus to it. */
export const errorTemplate = (options: {
  part: string;
  message: string | null | undefined;
  id?: string;
  focusKey?: string;
}): TemplateResult | typeof nothing =>
  options.message
    ? html`<p
        id=${options.id ?? nothing}
        data-cl-part=${options.part}
        data-cl-error
        role="alert"
        tabindex=${options.focusKey ? -1 : nothing}
        data-cl-focus=${options.focusKey ?? nothing}
      >${options.message}</p>`
    : nothing;

/** Someone's picture, or the first letter of their name without one that loads. */
export const avatarTemplate = (options: {
  part: string;
  name: string;
  url?: string;
  onError?: () => void;
}): TemplateResult =>
  options.url
    ? html`<img
        data-cl-part=${options.part}
        data-cl-avatar
        src=${options.url}
        alt=""
        width="32"
        height="32"
        loading="lazy"
        referrerpolicy="no-referrer"
        @error=${() => options.onError?.()}
      />`
    : html`<span data-cl-part=${options.part} data-cl-avatar aria-hidden="true">${
        [...options.name.trim()][0]?.toUpperCase() ?? "?"
      }</span>`;

/** A button that keeps its label's width while it's busy. */
export const buttonTemplate = (options: {
  label: string;
  variant?: "primary" | "outline" | "bare";
  type?: "button" | "submit";
  small?: boolean;
  busy?: boolean;
  /** Its name while it's busy, if not its label. */
  busyLabel?: string;
  disabled?: boolean;
  /** Lets the widget give it focus back after a render. */
  focusKey?: string;
  icons?: WidgetIcons;
  onClick?: () => void;
}): TemplateResult => html`
  <button
    type=${options.type ?? "button"}
    data-cl-button=${options.variant ?? "outline"}
    data-cl-size=${options.small ? "small" : nothing}
    aria-busy=${options.busy ? "true" : nothing}
    aria-label=${options.busy ? (options.busyLabel ?? options.label) : nothing}
    data-cl-focus=${options.focusKey ?? nothing}
    ?disabled=${Boolean(options.disabled)}
    @click=${() => {
      if (!options.busy) options.onClick?.();
    }}
  >${options.busy ? html`<span aria-hidden="true">${options.label}</span>${spinnerTemplate(options.icons)}` : options.label}</button>
`;
