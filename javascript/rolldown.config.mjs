import { isAbsolute } from "node:path";
import { defineConfig } from "rolldown";
import { dts } from "rolldown-plugin-dts";

// `shared` is a private workspace package that is never published, so its source is
// bundled into the SDK, as are the syntax-lowering helpers from `@oxc-project/runtime`.
// Every other package stays an import and must be listed in `dependencies`;
// scripts/verify-package.mjs enforces both rules after the build.
const BUNDLED_PACKAGES = /^(?:shared|zod-meta|@oxc-project\/runtime|lit-html)(?:\/|$)/;

const external = (id) =>
  !id.startsWith(".") && !id.startsWith("\0") && !isAbsolute(id) && !BUNDLED_PACKAGES.test(id);

// Database imports from shared schema helpers are unused by the public SDK, and the lens
// transform types the SDK declares itself replace json-schema-to-ts.
const SIDE_EFFECT_FREE = new Set(["zod", "zodbase", "json-schema-to-ts"]);
// Contract modules provide values and types. Their generated bare imports of schema helpers
// need no initialisation when a widget only consumes constants such as the comment limits.
const treeshake = {
  moduleSideEffects: (id) =>
    !SIDE_EFFECT_FREE.has(id) && !id.startsWith("trusted-types") && !id.includes("/src/contract/"),
};

const input = {
  index: "src/index.ts",
  server: "src/server.ts",
  app: "src/app.ts",
  ui: "src/ui.ts",
  "ui/context": "src/ui/context.ts",
  "ui/Icons": "src/ui/Icons.ts",
  "ui/ServerPreview": "src/ui/ServerPreview.ts",
  "ui/ServerTheme": "src/ui/ServerTheme.ts",
  "ui/uploader": "src/ui/uploader.ts",
  "ui/Asset": "src/ui/Asset.ts",
  "ui/Audio": "src/ui/Audio.ts",
  "ui/Image": "src/ui/Image.ts",
  "ui/PendingImage": "src/ui/PendingImage.ts",
  "ui/Video": "src/ui/Video.ts",
  "ui/VideoControls": "src/ui/VideoControls.ts",
  "ui/MediaStream": "src/ui/MediaStream.ts",
  "ui/media": "src/ui/media.ts",
  "ui/chat/index": "src/ui/chat/index.ts",
  "ui/report/index": "src/ui/report/index.ts",
  "ui/photos/index": "src/ui/photos/index.ts",
  "ui/queue/index": "src/ui/queue/index.ts",
  "ui/comments/index": "src/ui/comments/index.ts",
  "ui/reviews/index": "src/ui/reviews/index.ts",
  "ui/composer/index": "src/ui/composer/index.ts",
  "ui/picker/index": "src/ui/picker/index.ts",
  "ui/viewers/index": "src/ui/viewers/index.ts",
  "ui/timeline/index": "src/ui/timeline/index.ts",
  "ui/waveform/index": "src/ui/waveform/index.ts",
  "ui/filmstrip/index": "src/ui/filmstrip/index.ts",
  "ui/cropper/index": "src/ui/cropper/index.ts",
  "ui/pages/index": "src/ui/pages/index.ts",
  "file-icons": "src/file-icons.ts",
  theme: "src/theme.ts",
  "locales/index": "src/locales/index.ts",
  "locales/en": "src/locales/en.ts",
  "locales/es": "src/locales/es.ts",
  "locales/fr": "src/locales/fr.ts",
  "locales/de": "src/locales/de.ts",
  "locales/pt": "src/locales/pt.ts",
  "locales/it": "src/locales/it.ts",
  "locales/nl": "src/locales/nl.ts",
  "locales/ja": "src/locales/ja.ts",
  "locales/ko": "src/locales/ko.ts",
  "locales/zh": "src/locales/zh.ts",
  "locales/ar": "src/locales/ar.ts",
  "locales/he": "src/locales/he.ts",
  react: "src/react.tsx",
  vue: "src/vue.ts",
  elements: "src/elements.ts",
  testing: "src/testing.ts",
};

const codeChunk = (pattern) => (id) =>
  !/\.d\.[cm]?ts$/.test(id) && !id.includes("\0") && pattern.test(id);

const output = (dir, format) => ({
  dir,
  format,
  entryFileNames: "[name].js",
  chunkFileNames: "[name]-[hash].js",
  // Keep widget families and lit-html in their own chunks so importing e.g. `CalmLensImage`
  // from `calmlens/react` does not pull in Comments, SpreadsheetViewer, or lit-html's
  // top-level runtime registration.
  codeSplitting: {
    includeDependenciesRecursively: false,
    groups: [
      { name: "lit-html", test: codeChunk(/\/node_modules\/lit-html\//), priority: 20 },
      { name: "image", test: codeChunk(/\/src\/ui\/Image\.ts$/), priority: 15 },
      {
        name: "placeholder-hash",
        test: codeChunk(/\/src\/(?:ui\/PlaceholderHash\.ts|contract\/PlaceholderHashDecode\.js)$/),
        priority: 15,
      },
      {
        name: "floating-overlay",
        test: codeChunk(/\/src\/ui\/FloatingOverlay\.ts$/),
        priority: 15,
      },
      {
        name: "human-check",
        test: codeChunk(/\/src\/ui\/(?:BrowserHumanCheck|comments\/HumanCheck)\.ts$/),
        priority: 15,
      },
      { name: "preview", test: codeChunk(/\/src\/ui\/ServerPreview\.ts$/), priority: 15 },
      { name: "player", test: codeChunk(/\/src\/ui\/Player\.ts$/), priority: 15 },
      {
        name: "upload-controller",
        test: codeChunk(/\/src\/ui\/UploadController\.ts$/),
        priority: 15,
      },
      {
        name: "comments-messages",
        test: codeChunk(/\/src\/ui\/comments\/Messages\.ts$/),
        priority: 15,
      },
      {
        name: "asset-content",
        test: codeChunk(/\/src\/ui\/(?:AssetContent|UploaderContent)\.ts$/),
        priority: 15,
      },
      {
        name: "reviews-messages",
        test: codeChunk(/\/src\/ui\/reviews\/Messages\.ts$/),
        priority: 15,
      },
      {
        name: "reviews-summaries",
        test: codeChunk(/\/src\/ui\/reviews\/Summaries\.ts$/),
        priority: 15,
      },
      {
        name: "composer-messages",
        test: codeChunk(/\/src\/ui\/composer\/Messages\.ts$/),
        priority: 15,
      },
      {
        name: "locale-messages",
        test: codeChunk(/\/src\/ui\/(?:pages|photos|queue|report)\/Messages\.ts$/),
        priority: 15,
      },
      {
        name: "viewer-shared",
        test: codeChunk(/\/src\/ui\/viewers\/(?:ViewerMessages|Spreadsheet|ViewerUrls)\.ts$/),
        priority: 15,
      },
      {
        name: "comments-uploads",
        test: codeChunk(/\/src\/ui\/comments\/Uploads\.ts$/),
        priority: 15,
      },
      {
        name: "ui-utils",
        test: codeChunk(
          /\/src\/(?:ui\/(?:SafeUrl|TokenRequest|Dom|EscapeHtml|Icons)|contract\/HumanCheck)\.[jt]s$/,
        ),
        priority: 15,
      },
      {
        name: "media-styles",
        test: codeChunk(/\/src\/ui\/MediaStyles\.ts$/),
        priority: 15,
      },
      {
        name: "widget-styles",
        test: codeChunk(/\/src\/ui\/(?:WidgetStyles|Theme|Button)\.ts$/),
        priority: 15,
      },
      {
        name: "styles",
        test: codeChunk(
          /\/src\/ui\/(?:Styles|(?:chat|comments|composer|photos|queue|report|reviews|waveform|filmstrip|timeline|cropper|pages|picker|music)\/Styles|viewers\/ViewerStyles)\.ts$/,
        ),
        priority: 15,
      },
      {
        name: "widget-states",
        test: codeChunk(
          /\/src\/ui\/(?:WidgetText|chat\/(?:State|Messages)|photos\/State|queue\/Item)\.ts$/,
        ),
        priority: 15,
      },
      {
        name: "mounted-widget",
        test: codeChunk(/\/src\/ui\/(?:MountedWidget|WidgetTemplates)\.ts$/),
        priority: 15,
      },
      // Each widget's custom element, so `attach` with one widget doesn't bundle the others.
      ...["asset", "chat", "comments", "composer", "media", "photos", "picker", "queue"]
        .concat(
          "report",
          "reviews",
          "uploader",
          "viewers",
          "waveform",
          "filmstrip",
          "cropper",
          "pages",
        )
        .map((family) => ({
          name: `${family}-element`,
          test: codeChunk(new RegExp(`/src/${family}/Elements?\\.ts$`)),
          priority: 15,
        })),
      {
        name: "attach",
        test: codeChunk(/\/src\/ui\/(?:Attach|ElementUtils|ElementWidget)\.ts$/),
        priority: 15,
      },
      { name: "image-widget", test: codeChunk(/\/src\/ui\/ImageWidget\.ts$/), priority: 15 },
      {
        name: "element-previews",
        test: codeChunk(/\/src\/ElementPreviews\.ts$/),
        priority: 15,
      },
      { name: "chat", test: codeChunk(/\/src\/ui\/chat\//), priority: 10 },
      { name: "report", test: codeChunk(/\/src\/ui\/report\//), priority: 10 },
      { name: "photos", test: codeChunk(/\/src\/ui\/photos\//), priority: 10 },
      { name: "queue", test: codeChunk(/\/src\/ui\/queue\//), priority: 10 },
      { name: "comments", test: codeChunk(/\/src\/ui\/comments\//), priority: 10 },
      { name: "reviews", test: codeChunk(/\/src\/ui\/reviews\//), priority: 10 },
      { name: "composer", test: codeChunk(/\/src\/ui\/composer\//), priority: 10 },
      { name: "picker", test: codeChunk(/\/src\/ui\/picker\//), priority: 10 },
      { name: "timeline", test: codeChunk(/\/src\/ui\/timeline\//), priority: 10 },
      { name: "waveform", test: codeChunk(/\/src\/ui\/waveform\//), priority: 10 },
      { name: "filmstrip", test: codeChunk(/\/src\/ui\/filmstrip\//), priority: 10 },
      { name: "cropper", test: codeChunk(/\/src\/ui\/cropper\//), priority: 10 },
      { name: "pages", test: codeChunk(/\/src\/ui\/pages\//), priority: 10 },
      { name: "music", test: codeChunk(/\/src\/(?:ui\/)?music\//), priority: 10 },
      {
        name: "viewers",
        test: codeChunk(/\/src\/ui\/viewers\/(?!ViewerAsset\.ts$)/),
        priority: 10,
      },
    ],
  },
});

export default defineConfig([
  {
    // The Solid components, which ship as source, import `hosted`.
    input: { ...input, hosted: "src/hosted.ts" },
    external,
    treeshake,
    preserveEntrySignatures: "allow-extension",
    resolve: { mainFields: ["module", "main"], conditionNames: ["node", "import", "default"] },
    platform: "neutral",
    tsconfig: "tsconfig.json",
    transform: { target: "es2022" },
    plugins: [dts({ tsconfig: "tsconfig.json" })],
    output: output("esm", "esm"),
  },
  {
    input,
    external,
    treeshake,
    preserveEntrySignatures: "allow-extension",
    resolve: { mainFields: ["module", "main"], conditionNames: ["node", "import", "default"] },
    platform: "neutral",
    tsconfig: "tsconfig.json",
    transform: { target: "es2022" },
    output: output("cjs", "cjs"),
  },
]);
