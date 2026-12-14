import type { ViewerClaims } from "../client/CalmLensTypes";

// SSR and workers have no custom elements; classes only run in a DOM environment.
export const BaseElement = (
  typeof HTMLElement === "undefined" ? class {} : HTMLElement
) as typeof HTMLElement;

export const numberAttribute = (element: Element, name: string): number | undefined => {
  const value = element.getAttribute(name);
  if (value === null || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

export const claimsAttribute = (element: Element): ViewerClaims | undefined => {
  const raw = element.getAttribute("viewer-claims");
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as ViewerClaims;
  } catch {
    return undefined;
  }
};

/**
 * Moves properties set on an element before it was defined onto its setters. Until then they're
 * plain own properties, which would hide the class's accessors.
 */
export const upgradeProperties = (element: HTMLElement, names: readonly string[]): void => {
  const record = element as unknown as Record<string, unknown>;
  for (const name of names) {
    if (!Object.hasOwn(element, name)) continue;
    const value = record[name];
    delete record[name];
    record[name] = value;
  }
};

export const setStringAttr = (
  element: Element,
  name: string,
  value: string | null | undefined,
): void => {
  if (value === undefined || value === null) element.removeAttribute(name);
  else if (element.getAttribute(name) !== value) element.setAttribute(name, value);
};

export const setNumberAttr = (element: Element, name: string, value: number | undefined): void => {
  if (value === undefined || !Number.isFinite(value)) element.removeAttribute(name);
  else if (element.getAttribute(name) !== String(value)) element.setAttribute(name, String(value));
};

export const setBooleanAttr = (element: Element, name: string, value: boolean): void => {
  if (value) {
    if (!element.hasAttribute(name)) element.setAttribute(name, "");
  } else {
    element.removeAttribute(name);
  }
};

export const dispatchElementEvent = (
  element: EventTarget,
  name: string,
  detail?: unknown,
): boolean =>
  element.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));

export const syncMultipleFormValue = (
  internals: ElementInternals | undefined,
  name: string,
  values: readonly string[],
): void => {
  if (!internals?.setFormValue) return;
  if (values.length === 0) {
    internals.setFormValue(null);
    return;
  }
  const data = new FormData();
  for (const value of values) data.append(name, value);
  internals.setFormValue(data);
};

export type CustomElementAttributes<E = Record<string, unknown>> = {
  class?: string;
  id?: string;
  style?: string;
  slot?: string;
  title?: string;
  hidden?: boolean | string;
  tabindex?: number | string;
  [attribute: string]: unknown;
} & Partial<E>;
