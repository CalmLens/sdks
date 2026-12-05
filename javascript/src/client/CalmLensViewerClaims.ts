// Viewer claims for CDN URLs, written without zod so `calmlens/app` loads in a browser with no
// other packages, as through an import map. Only their shape is checked here; the CDN decides
// which regions it accepts.

import type { ViewerClaims } from "./CalmLensTypes";

/**
 * The claims to send, with `region` and `ageConfirmed` in that order, or `undefined` when the
 * value isn't an object of only a string `region` and a boolean `ageConfirmed`.
 */
export const parseViewerClaims = (value: unknown): ViewerClaims | undefined => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const { region, ageConfirmed, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length) return undefined;
  if (region !== undefined && typeof region !== "string") return undefined;
  if (ageConfirmed !== undefined && typeof ageConfirmed !== "boolean") return undefined;
  return {
    ...(region !== undefined && { region }),
    ...(ageConfirmed !== undefined && { ageConfirmed }),
  } as ViewerClaims;
};
