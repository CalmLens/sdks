import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import { compile as compileSvelte } from "svelte/compiler";
import packageJson from "../package.json";
import rolldownConfigs from "../rolldown.config.mjs";

const SDK_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

/**
 * Ensures we have a built `esm/` + `package.json` directory to bundle from: uses the
 * workspace's built `esm/` when present, or builds the ESM config into a temp package directory on
 * a clean checkout before `npm run build`.
 */
async function ensureBuiltEsmPackage(): Promise<{
  esmDir: string;
  esmReactPath: string;
  packageDir: string;
}> {
  const builtReact = join(SDK_DIR, "esm", "react.js");
  if (existsSync(builtReact)) {
    return { esmDir: join(SDK_DIR, "esm"), esmReactPath: builtReact, packageDir: SDK_DIR };
  }
  const tempPkg = await mkdtemp(join(tmpdir(), "calmlens-treeshake-pkg-"));
  tempDirs.push(tempPkg);
  await cp(join(SDK_DIR, "package.json"), join(tempPkg, "package.json"));
  // For a build that is imported, not bundled. They may be installed in a folder above the SDK.
  for (const name of Object.keys(packageJson.dependencies)) {
    const installed = Bun.resolveSync(`${name}/package.json`, SDK_DIR);
    const link = join(tempPkg, "node_modules", name);
    await mkdir(dirname(link), { recursive: true });
    await symlink(dirname(installed), link);
  }
  const [esmConfig] = rolldownConfigs as Array<Record<string, unknown>>;
  const { output: outOpts, plugins: _plugins, ...inputOpts } = esmConfig!;
  const bundle = await rolldown({
    ...inputOpts,
    cwd: SDK_DIR,
  } as Parameters<typeof rolldown>[0]);
  try {
    await bundle.write({
      ...(outOpts as Record<string, unknown>),
      dir: join(tempPkg, "esm"),
    } as Parameters<typeof bundle.write>[0]);
  } finally {
    await bundle.close();
  }
  await cp(join(SDK_DIR, "src", "svelte"), join(tempPkg, "esm", "svelte"), { recursive: true });
  await mkdir(join(tempPkg, "esm"), { recursive: true });
  await writeFile(
    join(tempPkg, "esm", "package.json"),
    JSON.stringify({ type: "module", sideEffects: ["*.css", "./elements.js"] }, null, 2),
  );
  return {
    esmDir: join(tempPkg, "esm"),
    esmReactPath: join(tempPkg, "esm", "react.js"),
    packageDir: tempPkg,
  };
}

async function bundleWithRolldown(
  packageDir: string,
  code: string,
  external: string[],
): Promise<string> {
  const workDir = await mkdtemp(join(tmpdir(), "calmlens-treeshake-rl-"));
  tempDirs.push(workDir);
  const entry = join(workDir, "entry.js");
  await mkdir(join(workDir, "node_modules"), { recursive: true });
  await symlink(packageDir, join(workDir, "node_modules", "calmlens"));
  await writeFile(entry, code);
  const bundle = await rolldown({ input: entry, external });
  try {
    const out = await bundle.generate({ format: "esm" });
    return out.output[0]!.code;
  } finally {
    await bundle.close();
  }
}

async function bundleEntryImport(
  entryPath: string,
  specifier: string,
  code: string,
  options: { minify?: boolean; external?: string[]; svelte?: boolean; splitting?: boolean } = {},
): Promise<{ text: string; size: number }> {
  const workDir = await mkdtemp(join(tmpdir(), "calmlens-treeshake-app-"));
  tempDirs.push(workDir);
  const entry = join(workDir, "entry.js");
  const outDir = join(workDir, "out");
  const normalized = code.replaceAll(JSON.stringify(specifier), JSON.stringify(entryPath));
  const result = await Bun.build({
    entrypoints: [entry],
    files: { [entry]: normalized },
    outdir: options.splitting ? outDir : undefined,
    splitting: options.splitting ?? false,
    minify: options.minify ?? true,
    external: options.external ?? [],
    plugins: options.svelte
      ? [
          {
            name: "svelte-compile",
            setup(build) {
              build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
                const { js } = compileSvelte(await readFile(path, "utf8"), {
                  filename: path,
                  generate: "client",
                  dev: false,
                });
                return { contents: js.code, loader: "js" };
              });
            },
          },
        ]
      : undefined,
  });
  expect(result.success).toBe(true);
  const entryOutput =
    result.outputs.find((output) => output.kind === "entry-point") ?? result.outputs[0]!;
  const text = await entryOutput.text();
  return { text, size: text.length };
}

describe("SDK tree-shaking", () => {
  test("importing CalmLensImage from calmlens/react excludes Discussions, comments, picker, @floating-ui, Uploader, lit-html, and WIDGET_STYLES", async () => {
    const { esmReactPath, packageDir } = await ensureBuiltEsmPackage();
    const external = ["react", "react/jsx-runtime", "@floating-ui/dom"];

    const imageOnlyMin = await bundleEntryImport(
      esmReactPath,
      "calmlens/react",
      'import { CalmLensImage } from "calmlens/react"; console.log(CalmLensImage);',
      { minify: true, external },
    );
    const imageOnlyReadable = await bundleEntryImport(
      esmReactPath,
      "calmlens/react",
      'import { CalmLensImage } from "calmlens/react"; console.log(CalmLensImage);',
      { minify: false, external },
    );
    const imageOnlyRolldown = await bundleWithRolldown(
      packageDir,
      'import { CalmLensImage } from "calmlens/react"; console.log(CalmLensImage);',
      external,
    );
    const fullEntryMin = await bundleEntryImport(
      esmReactPath,
      "calmlens/react",
      'import * as calmlens from "calmlens/react"; console.log(calmlens);',
      { minify: true, external },
    );

    expect(imageOnlyReadable.text).toContain("CalmLensImage");
    expect(imageOnlyMin.text).toContain('"data-cl-widget":"image"');
    expect(imageOnlyRolldown).toContain("CalmLensImage");
    for (const bundleText of [imageOnlyMin.text, imageOnlyReadable.text, imageOnlyRolldown]) {
      expect(bundleText).not.toContain("Comments by CalmLens");
      expect(bundleText).not.toContain("CalmLensComments");
      expect(bundleText).not.toContain("CalmLensReviews");
      expect(bundleText).not.toContain("createReviewsWidget");
      expect(bundleText).not.toContain("CalmLensSpreadsheetViewer");
      expect(bundleText).not.toContain("viewer-sheet");
      expect(bundleText).not.toContain("CalmLensUploader");
      expect(bundleText).not.toContain("UploadController");
      expect(bundleText).not.toContain("AssetSession");
      expect(bundleText).not.toContain("CalmLensMediaPicker");
      expect(bundleText).not.toContain("litHtmlVersions");
      expect(bundleText).not.toContain("lit$");
      expect(bundleText).not.toContain("--calmlens-accent");
      expect(bundleText).not.toContain("calmlens-spin");
      expect(bundleText).not.toContain("[data-cl-button]");
      expect(bundleText).not.toContain("@floating-ui");
    }

    expect(fullEntryMin.text).toContain("Comments by CalmLens");
    expect(fullEntryMin.text).toContain("viewer-sheet");
    expect(fullEntryMin.text).toContain("--calmlens-accent");
    expect(imageOnlyMin.size).toBeLessThan(fullEntryMin.size / 4);
  });

  test("importing CalmLensComments from calmlens/react excludes UploadController and DEFAULT_MESSAGES", async () => {
    const { esmReactPath, packageDir } = await ensureBuiltEsmPackage();
    const external = ["react", "react/jsx-runtime", "@floating-ui/dom"];

    const commentsOnlyMin = await bundleEntryImport(
      esmReactPath,
      "calmlens/react",
      'import { CalmLensComments } from "calmlens/react"; console.log(CalmLensComments);',
      { minify: true, external, splitting: true },
    );
    const commentsOnlyReadable = await bundleEntryImport(
      esmReactPath,
      "calmlens/react",
      'import { CalmLensComments } from "calmlens/react"; console.log(CalmLensComments);',
      { minify: false, external, splitting: true },
    );
    const commentsOnlyRolldown = await bundleWithRolldown(
      packageDir,
      'import { CalmLensComments } from "calmlens/react"; console.log(CalmLensComments);',
      external,
    );

    expect(commentsOnlyReadable.text).toContain("CalmLensComments");
    for (const bundleText of [
      commentsOnlyMin.text,
      commentsOnlyReadable.text,
      commentsOnlyRolldown,
    ]) {
      expect(bundleText).not.toContain("UploadController");
      expect(bundleText).not.toContain("Click to upload or drag and drop");
      expect(bundleText).not.toContain("CalmLensUploader");
      expect(bundleText).not.toContain("CalmLensReviews");
      expect(bundleText).not.toContain("createReviewsWidget");
    }
  });

  test("importing CalmLensUploader and CalmLensAsset from calmlens/vue excludes Discussions, comments, picker, and lit-html", async () => {
    const { esmDir } = await ensureBuiltEsmPackage();
    const esmVuePath = join(esmDir, "vue.js");
    const external = ["vue", "@floating-ui/dom"];

    const vueBundleReadable = await bundleEntryImport(
      esmVuePath,
      "calmlens/vue",
      'import { CalmLensUploader, CalmLensAsset } from "calmlens/vue"; console.log(CalmLensUploader, CalmLensAsset);',
      { minify: false, external },
    );
    const vueBundleMin = await bundleEntryImport(
      esmVuePath,
      "calmlens/vue",
      'import { CalmLensUploader, CalmLensAsset } from "calmlens/vue"; console.log(CalmLensUploader, CalmLensAsset);',
      { minify: true, external },
    );
    const assetOnlyReadable = await bundleEntryImport(
      esmVuePath,
      "calmlens/vue",
      'import { CalmLensAsset } from "calmlens/vue"; console.log(CalmLensAsset);',
      { minify: false, external },
    );

    for (const bundleText of [vueBundleReadable.text, vueBundleMin.text, assetOnlyReadable.text]) {
      expect(bundleText).not.toContain("Comments by CalmLens");
      expect(bundleText).not.toContain("CalmLensComments");
      expect(bundleText).not.toContain("CalmLensMediaPicker");
      expect(bundleText).not.toContain("createMediaPicker");
      expect(bundleText).not.toContain("PickerApi");
      expect(bundleText).not.toContain("litHtmlVersions");
    }
    expect(assetOnlyReadable.text).not.toContain("@floating-ui");
    expect(assetOnlyReadable.text).not.toContain("UploadController");
  });

  test("importing CalmLensComments from calmlens/svelte excludes UploadController, CalmLensAsset, and picker", async () => {
    const { esmDir } = await ensureBuiltEsmPackage();
    const esmSveltePath = join(esmDir, "svelte", "index.js");
    const external = ["svelte", "@floating-ui/dom"];

    const svelteReadable = await bundleEntryImport(
      esmSveltePath,
      "calmlens/svelte",
      'import { CalmLensComments } from "calmlens/svelte"; console.log(CalmLensComments);',
      { minify: false, external, svelte: true, splitting: true },
    );
    const svelteMin = await bundleEntryImport(
      esmSveltePath,
      "calmlens/svelte",
      'import { CalmLensComments } from "calmlens/svelte"; console.log(CalmLensComments);',
      { minify: true, external, svelte: true, splitting: true },
    );

    expect(svelteReadable.text).toContain("CalmLensComments");
    for (const bundleText of [svelteReadable.text, svelteMin.text]) {
      expect(bundleText).not.toContain("UploadController");
      expect(bundleText).not.toContain("CalmLensAsset");
      expect(bundleText).not.toContain("AssetSession");
      expect(bundleText).not.toContain("CalmLensMediaPicker");
      expect(bundleText).not.toContain("picker-search");
    }
  });

  test("importing CalmLensUploader or CalmLensImage from calmlens/svelte and subpaths excludes CalmLensComments and picker", async () => {
    const { esmDir } = await ensureBuiltEsmPackage();
    const external = ["svelte", "@floating-ui/dom"];

    const cases = [
      {
        entry: join(esmDir, "svelte", "index.js"),
        specifier: "calmlens/svelte",
        code: 'import { CalmLensUploader } from "calmlens/svelte"; console.log(CalmLensUploader);',
        expectUploadController: true,
      },
      {
        entry: join(esmDir, "svelte", "uploader.js"),
        specifier: "calmlens/svelte/uploader",
        code: 'import { CalmLensUploader } from "calmlens/svelte/uploader"; console.log(CalmLensUploader);',
        expectUploadController: true,
      },
      {
        entry: join(esmDir, "svelte", "index.js"),
        specifier: "calmlens/svelte",
        code: 'import { CalmLensImage } from "calmlens/svelte"; console.log(CalmLensImage);',
        expectUploadController: false,
      },
      {
        entry: join(esmDir, "svelte", "media.js"),
        specifier: "calmlens/svelte/media",
        code: 'import { CalmLensImage } from "calmlens/svelte/media"; console.log(CalmLensImage);',
        expectUploadController: false,
      },
    ];

    for (const item of cases) {
      const bundled = await bundleEntryImport(item.entry, item.specifier, item.code, {
        minify: false,
        external,
        svelte: true,
      });
      expect(bundled.text).not.toContain("CalmLensComments");
      expect(bundled.text).not.toContain("Comments by CalmLens");
      expect(bundled.text).not.toContain("createCommentsWidget");
      expect(bundled.text).not.toContain("CalmLensMediaPicker");
      expect(bundled.text).not.toContain("createMediaPicker");
      expect(bundled.text).not.toContain("PickerApi");
      expect(bundled.text).not.toContain("litHtmlVersions");
      if (!item.expectUploadController) {
        expect(bundled.text).not.toContain("UploadController");
      }
    }
  });

  test("a build exports only what the source does", async () => {
    const { esmDir } = await ensureBuiltEsmPackage();
    // Code two chunks share can otherwise be exported from an entry, under a name like `t`
    for (const entry of ["ui", "elements"]) {
      const built = Object.keys(await import(join(esmDir, `${entry}.js`)));
      const source = Object.keys(await import(`../src/${entry}`));
      expect(built.sort()).toEqual(source.sort());
    }
  });

  test("attaching one widget from calmlens/ui bundles only that widget", async () => {
    const { esmDir, packageDir } = await ensureBuiltEsmPackage();
    const external = ["@floating-ui/dom"];
    const marks = {
      comments: "Comments by CalmLens",
      picker: "PickerApi",
      queue: "decideAgeRestricted",
      uploader: "UploadController",
      lit: "litHtmlVersions",
    };
    const cases = [
      { widget: "imageWidget", has: [] },
      { widget: "uploaderWidget", has: ["uploader"] },
      { widget: "commentsWidget", has: ["comments", "lit"] },
    ];
    for (const { widget, has } of cases) {
      const code = `import { attach, ${widget} } from "calmlens/ui"; console.log(attach, ${widget});`;
      const texts = [
        await bundleWithRolldown(packageDir, code, external),
        (
          await bundleEntryImport(join(esmDir, "ui.js"), "calmlens/ui", code, {
            minify: false,
            external,
            splitting: true,
          })
        ).text,
      ];
      for (const text of texts) {
        const found = Object.entries(marks).filter(([, mark]) => text.includes(mark));
        expect({ widget, has: found.map(([name]) => name) }).toEqual({ widget, has });
        // Only `calmlens/elements` defines elements by being imported
        expect(text).not.toContain("defineCalmLensElements");
      }
    }
  });

  test("builds esm/comments.css with comments styles only", async () => {
    const builtCss = join(SDK_DIR, "esm", "comments.css");
    if (!existsSync(builtCss)) return;
    const css = await readFile(builtCss, "utf8");
    expect(css).toContain('[data-cl-widget="comments"]');
    expect(css).not.toContain('[data-cl-part="dropzone"]');
  });

  test("builds esm/reviews.css with reviews styles only", async () => {
    const builtCss = join(SDK_DIR, "esm", "reviews.css");
    if (!existsSync(builtCss)) return;
    const css = await readFile(builtCss, "utf8");
    expect(css).toContain('[data-cl-widget="reviews"]');
    expect(css).not.toContain('[data-cl-part="dropzone"]');
  });
});
