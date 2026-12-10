// Builds the `<calmlens-comments>` element and the components' stylesheet from the repository's
// JavaScript SDK into widget/, which compose.yaml serves from the WordPress site at
// /wp-content/calmlens-widget/. The plugin loads them through CALMLENS_COMMENTS_SCRIPT_URL and
// CALMLENS_COMMENTS_STYLE_URL, so the example runs before the CDN serves the element.
const sdk = `${import.meta.dir}/../../javascript`;
const output = `${import.meta.dir}/widget`;
const result = await Bun.build({
  entrypoints: [`${sdk}/src/comments/Elements.ts`],
  outdir: output,
  naming: { entry: "comments.js" },
  target: "browser",
  format: "esm",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
const { CALMLENS_STYLES } = await import(`${sdk}/src/ui/Styles.ts`);
await Bun.write(`${output}/comments.css`, CALMLENS_STYLES.trim());
// biome-ignore lint/suspicious/noConsole: CLI output.
console.log("Built the comments element into widget/");
