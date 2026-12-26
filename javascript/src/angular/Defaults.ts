import { InjectionToken, inject, type Provider } from "@angular/core";
import { type HostedDefaults, mergeDefaults } from "../hosted.js";

/** Defaults for the CalmLens widgets, as `provideCalmLens` takes them. */
export type CalmLensDefaults = HostedDefaults;

export const CALMLENS_DEFAULTS = /* @__PURE__ */ new InjectionToken<() => CalmLensDefaults>(
  "CalmLens defaults",
  { factory: () => () => ({}) },
);

/**
 * Gives every CalmLens widget defaults, so they needn't be passed to each one: add it to the
 * application's providers, or to a component's or route's for the widgets inside it, where it adds
 * to the ones around it. Give a function that reads signals for defaults that change.
 */
export const provideCalmLens = (
  defaults: CalmLensDefaults | (() => CalmLensDefaults),
): Provider => ({
  provide: CALMLENS_DEFAULTS,
  useFactory: () => {
    const outer = inject(CALMLENS_DEFAULTS, { skipSelf: true, optional: true });
    const inner = typeof defaults === "function" ? defaults : () => defaults;
    return () => mergeDefaults(outer?.() ?? {}, inner());
  },
});
