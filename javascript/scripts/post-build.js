#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");

/**
 * Marks each output directory's module format so Node loads `esm/*.js` as ES modules and
 * `cjs/*.js` as CommonJS, without changing the published file names.
 */
function writeModuleTypeMarkers() {
  for (const [targetDir, type] of [
    ["esm", "module"],
    ["cjs", "commonjs"],
  ]) {
    fs.writeFileSync(
      path.join(__dirname, "..", targetDir, "package.json"),
      `${JSON.stringify({ type, sideEffects: ["*.css", "./elements.js"] }, null, 2)}\n`,
    );
  }
}

/**
 * rolldown-plugin-dts only emits declarations for ES module builds. The bundled declarations
 * contain no format-specific syntax, so copies beside the CommonJS files give `require`
 * consumers (e.g. `moduleResolution: node16`) declarations that TypeScript treats as CommonJS.
 */
function copyDeclarationsToCjs() {
  const esmDir = path.join(__dirname, "..", "esm");
  const cjsDir = path.join(__dirname, "..", "cjs");
  for (const file of fs.readdirSync(esmDir)) {
    if (file.endsWith(".d.ts")) {
      const esmFile = path.join(esmDir, file);
      const source = fs.readFileSync(esmFile, "utf8");
      const cleaned = source.replace(/^import\s+["']trusted-types(?:\/[^"']*)?["'];\r?\n/gm, "");
      if (cleaned !== source) fs.writeFileSync(esmFile, cleaned);
      fs.copyFileSync(esmFile, path.join(cjsDir, file));
    }
  }
}

const TESTING_EXPORTS = [
  "MockCalmLensServerClient",
  "MockCalmLensAppClient",
  "createMockApiKey",
  "MOCK_API_KEY_PREFIX",
  "InMemoryMockDatabaseStorage",
  "InMemoryMockImageStorage",
  "toWebhookEventPayload",
  "createWebhookHeaders",
  "signClientToken",
  "generateMediaTestCode",
  "MEDIA_TEST_SIGNALS",
];

/**
 * Svelte and Solid components ship as source, as their libraries do, so the consumer's own compiler
 * builds them. They import the core from `../ui.js`, which sits beside them in `esm/`.
 */
function copyComponentSource(library) {
  const sourceDir = path.join(__dirname, "..", "src", library);
  const targetDir = path.join(__dirname, "..", "esm", library);
  fs.mkdirSync(targetDir, { recursive: true });
  for (const file of fs.readdirSync(sourceDir)) {
    fs.copyFileSync(path.join(sourceDir, file), path.join(targetDir, file));
  }
}

/** Schema modules that must never be bundled into production SDK entries. */
const FORBIDDEN_SCHEMA_MODULES = [
  /LazySchema/,
  /zod-meta/,
  /zodbase/,
  /(?:^|\/)node_modules\/zod\//,
];

/** Source modules each production entry must not bundle, by the module markers rolldown writes. */
const FORBIDDEN_MODULES = {
  index: [
    /^src\/testing/,
    /CalmLensServerClient\.ts$/,
    /CalmLensAppClient\.ts$/,
    ...FORBIDDEN_SCHEMA_MODULES,
  ],
  server: [/^src\/testing/, /CalmLensAppClient\.ts$/, ...FORBIDDEN_SCHEMA_MODULES],
  // Browsers and apps download this entry, so it carries uploads only.
  app: [
    /^src\/testing/,
    /CalmLensServerClient\.ts$/,
    /CalmLensWebhooks\.ts$/,
    /CalmLensClientTokens\.ts$/,
    /CryptoUtils\.ts$/,
    ...FORBIDDEN_SCHEMA_MODULES,
  ],
};
const PEER_ENTRIES = new Set(["react", "vue"]);
// The UI entries run in browsers too, so they carry no more than the app entry.
for (const entry of ["ui", "react", "vue", "elements"])
  FORBIDDEN_MODULES[entry] = FORBIDDEN_MODULES.app;
for (const entry of ["file-icons", "theme"]) FORBIDDEN_MODULES[entry] = FORBIDDEN_MODULES.app;

/** The source modules bundled into an entry and every chunk it imports. */
function bundledModules(buildDir, entryFile) {
  const modules = new Set();
  const visited = new Set();
  const visit = (file) => {
    if (visited.has(file)) return;
    visited.add(file);
    const source = fs.readFileSync(file, "utf8");
    // Rolldown marks each module with `// <path>` (before 1.2.15, `//#region <path>`).
    for (const [, name] of source.matchAll(/^\/\/(?:#region)? (\S+\.[cm]?[jt]sx?)$/gm)) {
      modules.add(name.replace(/^(?:\.\.\/)+/, ""));
    }
    for (const [, specifier] of source.matchAll(/(?:from|require\()\s*"(\.\/[^"]+)"/g)) {
      visit(path.join(path.dirname(file), specifier));
    }
  };
  visit(path.join(buildDir, entryFile));
  return modules;
}

function checkProductionEntries(targetDir) {
  const buildDir = path.join(__dirname, "..", targetDir);
  for (const [entry, forbidden] of Object.entries(FORBIDDEN_MODULES)) {
    const modules = bundledModules(buildDir, `${entry}.js`);
    const hasExpectedMarker =
      entry === "file-icons" || entry === "theme"
        ? modules.size > 0
        : modules.has("src/client/CalmLensError.ts");
    if (!hasExpectedMarker) {
      throw new Error(`Could not read the modules bundled into ${targetDir}/${entry}.js`);
    }
    for (const name of modules) {
      if (forbidden.some((pattern) => pattern.test(name))) {
        throw new Error(`${targetDir}/${entry}.js must not bundle ${name}`);
      }
    }
    // Entries for an optional peer dependency need the host app's copy of it to load.
    if (targetDir !== "cjs" || PEER_ENTRIES.has(entry)) continue;
    const entryExports = require(path.join(buildDir, `${entry}.js`));
    for (const name of TESTING_EXPORTS) {
      if (name in entryExports) {
        throw new Error(`Testing export ${name} must only be available from calmlens/testing`);
      }
    }
  }
}

// The media components play streams and show PDFs through libraries the app registers
// (`enableHls`, `enablePdf`), so apps bundle the SDK without those optional peers installed.
const OPTIONAL_PEER_IMPORT =
  /(?:import\(|require\(|from)\s*["'](?:hls\.js|pdfjs-dist)(?:\/[^"']*)?["']/;

function checkNoOptionalPeerImports(targetDir) {
  const buildDir = path.join(__dirname, "..", targetDir);
  for (const file of fs.readdirSync(buildDir, { recursive: true })) {
    if (!/\.[cm]?js$/.test(file)) continue;
    const source = fs.readFileSync(path.join(buildDir, file), "utf8");
    if (OPTIONAL_PEER_IMPORT.test(source)) {
      throw new Error(`${targetDir}/${file} must not import hls.js or pdfjs-dist`);
    }
  }
}

function runMockClientSanityCheck(targetDir) {
  if (targetDir !== "cjs") {
    return;
  }

  const testingEntry = path.join(__dirname, "..", targetDir, "testing.js");
  const {
    MockCalmLensServerClient,
    InMemoryMockDatabaseStorage,
    InMemoryMockImageStorage,
    createMockApiKey,
  } = require(testingEntry);

  const projectId = "proj_8fK2mQx7Lp4NvB3tRz9Y";
  const client = new MockCalmLensServerClient({
    apiKey: createMockApiKey([
      { actions: ["assets:download"], folderId: null, includeSubfolders: true },
    ]),
    projectId,
    mockOptions: {
      createId: (prefix) => `${prefix}_987fcdeb51a243d7b890`,
      now: () => 1700000000000,
      databaseStorage: new InMemoryMockDatabaseStorage(),
      imageStorage: new InMemoryMockImageStorage(),
    },
  });

  const pngBase64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

  return client.assets
    .classify({
      name: "sanity.png",
      content: {
        base64: pngBase64,
        type: "image/png",
      },
    })
    .then(async (asset) => {
      if (asset.id !== "asset_987fcdeb51a243d7b890") {
        throw new Error("Mock asset ID sanity check failed");
      }
      const retrieved = await client.assets.retrieve({ assetId: asset.id });
      if (retrieved.id !== asset.id) {
        throw new Error("Mock retrieve sanity check failed");
      }
      const response = await client.cdn.serve({ assetId: asset.id });
      if (response.status !== 200) {
        throw new Error(`Mock CDN sanity check failed with status ${response.status}`);
      }
    });
}

/** The components' stylesheets as files, for pages whose CSP refuses injected styles. */
function writeStylesheet() {
  const ui = require(path.join(__dirname, "..", "cjs", "ui.js"));
  const sheets = {
    "styles.css": ui.CALMLENS_STYLES,
    "comments.css": ui.COMMENTS_STYLES,
    "reviews.css": ui.REVIEWS_STYLES,
    "uploader.css": `${ui.WIDGET_STYLES}${ui.UPLOADER_STYLES}`,
    "media.css": `${ui.WIDGET_STYLES}${ui.MEDIA_STYLES}${ui.ASSET_STYLES}${ui.AUDIO_STYLES}${ui.TIMELINE_RULES}${ui.WAVEFORM_RULES}${ui.VIEWER_RULES}`,
    "picker.css": `${ui.WIDGET_STYLES}${ui.CROP_RULES}${ui.PICKER_STYLES}`,
    "composer.css": ui.COMPOSER_STYLES,
    "chat.css": ui.CHAT_STYLES,
    "cropper.css": ui.CROPPER_STYLES,
    "photos.css": ui.PHOTO_EDITOR_STYLES,
    "report.css": ui.REPORT_STYLES,
    "queue.css": ui.REVIEW_QUEUE_STYLES,
    "timeline.css": `${ui.WIDGET_STYLES}${ui.TIMELINE_RULES}${ui.WAVEFORM_RULES}${ui.FILMSTRIP_RULES}`,
    "pages.css": ui.PAGE_STRIP_STYLES,
    "viewers.css": ui.VIEWER_STYLES,
  };
  for (const [fileName, css] of Object.entries(sheets)) {
    fs.writeFileSync(path.join(__dirname, "..", "esm", fileName), `${css.trim()}\n`);
    for (const targetDir of ["esm", "cjs"]) {
      fs.writeFileSync(path.join(__dirname, "..", targetDir, `${fileName}.d.ts`), "export {};\n");
    }
  }
}

function writeLocaleDeclarations() {
  const codes = ["en", "es", "fr", "de", "pt", "it", "nl", "ja", "ko", "zh", "ar", "he"];
  const indexDts = [
    'import type { CalmLensLocale } from "../ui.js";',
    ...codes.map((code) => `export declare const ${code}: CalmLensLocale;`),
    "export declare const locales: Record<string, CalmLensLocale>;",
    "export declare function registerLocale(pack: CalmLensLocale): CalmLensLocale;",
    "export type { CalmLensLocale };",
    "",
  ].join("\n");
  for (const targetDir of ["esm", "cjs"]) {
    const dir = path.join(__dirname, "..", targetDir, "locales");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "index.d.ts"), indexDts);
    for (const code of codes) {
      fs.writeFileSync(
        path.join(dir, `${code}.d.ts`),
        [
          'import type { CalmLensLocale } from "../ui.js";',
          `export declare const ${code}: CalmLensLocale;`,
          `export { ${code} as default };`,
          "",
        ].join("\n"),
      );
    }
  }
}

writeModuleTypeMarkers();
copyDeclarationsToCjs();
writeLocaleDeclarations();
copyComponentSource("svelte");
copyComponentSource("solid");
writeStylesheet();
checkProductionEntries("esm");
checkProductionEntries("cjs");
checkNoOptionalPeerImports("esm");
checkNoOptionalPeerImports("cjs");
Promise.resolve(runMockClientSanityCheck("cjs")).catch((error) => {
  console.error(error);
  process.exit(1);
});
