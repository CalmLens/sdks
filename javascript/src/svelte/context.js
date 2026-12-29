// The defaults `setCalmLensContext` gives every CalmLens component beneath a component.

import { getContext, setContext } from "svelte";
import { mergeClassNames, mergeIcons, withProvidedOptions } from "../ui/context.js";

const KEY = Symbol("calmlens");

/**
 * Gives every CalmLens component in this component's descendants shared defaults (`uploaderId`,
 * `tokenUrl`, `baseUrl`, `cdnBaseUrl`, `viewerClaims`, `theme`, `messages`, `icons`, `classNames`, `locale`), so they
 * needn't be passed to each one. Call it while the component initialises. An option a component
 * sets itself wins, and a nested call merges with the outer one's options.
 *
 * @param {import("./index.js").CalmLensContextOptions} options
 */
export const setCalmLensContext = (options) => {
  const outer = getContext(KEY);
  const merged = withProvidedOptions(outer, options);
  if (outer?.viewerClaims || options?.viewerClaims) {
    merged.viewerClaims = { ...outer?.viewerClaims, ...options?.viewerClaims };
  }
  if (outer?.messages || options?.messages) {
    merged.messages = { ...outer?.messages, ...options?.messages };
  }
  const mergedIcons = mergeIcons(outer?.icons, options?.icons);
  if (mergedIcons) merged.icons = mergedIcons;
  const mergedClassNames = mergeClassNames(outer?.classNames, options?.classNames);
  if (mergedClassNames) merged.classNames = mergedClassNames;
  const locale = options?.locale ?? outer?.locale;
  if (locale !== undefined) merged.locale = locale;
  if (options?.theme !== undefined) merged.theme = options.theme;
  else if (outer?.theme !== undefined) merged.theme = outer.theme;
  setContext(KEY, merged);
};

/** The options the nearest `setCalmLensContext` gave, if any. */
export const getCalmLensContext = () => getContext(KEY);
