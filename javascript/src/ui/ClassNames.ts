/**
 * Extra CSS classes applied to a widget's root element (`root`) or any `data-cl-part` /
 * `data-cl-piece` descendant, keyed by part name (for example `{ root: "my-box", dropzone: "p-6" }`).
 */
export type WidgetClassNames = Partial<Record<string, string>>;

const tracked = new WeakMap<Element, Set<string>>();

const tokenize = (value: string | undefined): string[] =>
  value ? value.split(/\s+/).filter(Boolean) : [];

/** Merges two `classNames` maps per key, joining non-empty class lists with a space. */
export const mergeClassNames = (
  outer?: WidgetClassNames,
  inner?: WidgetClassNames,
): WidgetClassNames | undefined => {
  if (!outer && !inner) return undefined;
  if (!outer) return inner;
  if (!inner) return outer;
  const merged: WidgetClassNames = {};
  const keys = new Set([...Object.keys(outer), ...Object.keys(inner)]);
  for (const key of keys) {
    const tokens = [...tokenize(outer[key]), ...tokenize(inner[key])];
    if (tokens.length > 0) merged[key] = tokens.join(" ");
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
};

const applyTokens = (element: Element, nextTokens: readonly string[]): void => {
  const prev = tracked.get(element);
  const next = new Set(nextTokens);
  if (prev) {
    for (const token of prev) {
      if (!next.has(token)) element.classList.remove(token);
    }
  }
  if (next.size === 0) {
    tracked.delete(element);
    return;
  }
  for (const token of next) element.classList.add(token);
  tracked.set(element, next);
};

/**
 * Syncs `classNames` onto `root` and matching `[data-cl-part]` / `[data-cl-piece]` elements,
 * tracking only the tokens added by CalmLens so host-owned classes are never removed.
 */
export const syncClassNames = (
  root: HTMLElement | null | undefined,
  classNames: WidgetClassNames | undefined,
): void => {
  if (!root || typeof root.querySelectorAll !== "function") return;
  applyTokens(root, tokenize(classNames?.root));
  const parts = root.querySelectorAll("[data-cl-part], [data-cl-piece]");
  for (const element of parts) {
    const partName = element.getAttribute("data-cl-part") ?? element.getAttribute("data-cl-piece");
    const tokens =
      partName && partName !== "root" && classNames ? tokenize(classNames[partName]) : [];
    if (tokens.length > 0 || tracked.has(element)) applyTokens(element, tokens);
  }
};

/** Removes all CalmLens-applied classes tracked on `root` and its part descendants. */
export const clearClassNames = (root: HTMLElement | null | undefined): void => {
  if (!root || typeof root.querySelectorAll !== "function") return;
  applyTokens(root, []);
  for (const element of root.querySelectorAll("[data-cl-part], [data-cl-piece]")) {
    if (tracked.has(element)) applyTokens(element, []);
  }
};
