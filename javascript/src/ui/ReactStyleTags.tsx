export type StyleSheetEntry = { readonly id: string; readonly css: string };

/** Renders React 19 hoisted `<style>` tags without client hooks, safe for Server Components. */
export function renderStyleTags(
  sheets: readonly StyleSheetEntry[],
  unstyled?: boolean,
  nonce?: string,
) {
  return unstyled
    ? null
    : sheets.map(({ id, css }) => (
        <style
          key={id}
          href={`calmlens-styles-${id}`}
          precedence={id === "base" ? "calmlens-base" : "calmlens"}
          nonce={nonce}
        >
          {css}
        </style>
      ));
}
