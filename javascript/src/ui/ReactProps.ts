import type { Ref } from "react";

export const assignRef = <T>(ref: Ref<T> | undefined, value: T | null) => {
  if (typeof ref === "function") ref(value);
  else if (ref) (ref as { current: T | null }).current = value;
};

/** Both elements' props: the child's own win, except that each one's events and classes are kept. */
export const mergeProps = (outer: Record<string, unknown>, inner: Record<string, unknown>) => {
  const merged = { ...outer, ...inner };
  for (const [name, value] of Object.entries(outer)) {
    const other = inner[name];
    if (other === undefined) merged[name] = value;
    else if (/^on[A-Z]/.test(name) && typeof value === "function" && typeof other === "function")
      merged[name] = (...args: unknown[]) => {
        other(...args);
        value(...args);
      };
    else if (name === "className") merged[name] = `${value} ${other}`;
    else if (name === "style") merged[name] = { ...(value as object), ...(other as object) };
  }
  return merged;
};

/** Leaves out the stylesheet the components render, so you can style the `[data-cl-widget]` / `[data-cl-part]` attributes. */
export type StyleOptions = {
  unstyled?: boolean;
  /** CSP nonce for hoisted widget `<style>` tags when not using `CalmLensProvider.styleNonce`. */
  styleNonce?: string;
};
