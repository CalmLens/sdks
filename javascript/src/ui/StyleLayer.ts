/**
 * Declares CalmLens cascade layer ordering so host styles (both unlayered CSS and higher layers
 * such as Tailwind v4 `@layer utilities`) override widget defaults cleanly without `!important`.
 */
export const CALMLENS_LAYER_ORDER = "@layer calmlens.base, calmlens.components;\n";

export const inBaseLayer = (css: string): string =>
  `${CALMLENS_LAYER_ORDER}@layer calmlens.base {\n${css.trim()}\n}\n`;

export const inComponentLayer = (css: string): string =>
  `${CALMLENS_LAYER_ORDER}@layer calmlens.components {\n${css.trim()}\n}\n`;
