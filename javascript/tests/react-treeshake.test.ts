import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import rolldownConfigs from "../rolldown.config.mjs";

const SDK_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

/**
 * Ensures we have a built `esm/react.js` + `package.json` directory to bundle from: uses the
 * workspace's built `esm/` when present, or builds the ESM config into a temp package directory on
 * a clean checkout before `npm run build`.
 */
async function ensureBuiltEsmPackage(): Promise<{ esmReactPath: string; packageDir: string }> {
  const builtReact = join(SDK_DIR, "esm", "react.js");
  if (existsSync(builtReact)) {
    return { esmReactPath: builtReact, packageDir: SDK_DIR };
  }
  const tempPkg = await mkdtemp(join(tmpdir(), "calmlens-treeshake-pkg-"));
  tempDirs.push(tempPkg);
  await cp(join(SDK_DIR, "package.json"), join(tempPkg, "package.json"));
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
  await mkdir(join(tempPkg, "esm"), { recursive: true });
  return { esmReactPath: join(tempPkg, "esm", "react.js"), packageDir: tempPkg };
}

async function bundleReactImport(
  esmReactPath: string,
  code: string,
  minify = true,
): Promise<{ text: string; size: number }> {
  const workDir = await mkdtemp(join(tmpdir(), "calmlens-treeshake-app-"));
  tempDirs.push(workDir);
  const entry = join(workDir, "entry.js");
  const normalized = code.replaceAll('"calmlens/react"', JSON.stringify(esmReactPath));
  const result = await Bun.build({
    entrypoints: [entry],
    files: { [entry]: normalized },
    minify,
    external: ["react", "react/jsx-runtime", "@floating-ui/dom"],
  });
  expect(result.success).toBe(true);
  const text = await result.outputs[0]!.text();
  return { text, size: text.length };
}

describe("calmlens/react tree-shaking", () => {
  test("importing CalmLensImage excludes Comments, SpreadsheetViewer, Uploader, and lit-html", async () => {
    const { esmReactPath } = await ensureBuiltEsmPackage();

    const imageOnlyMin = await bundleReactImport(
      esmReactPath,
      'import { CalmLensImage } from "calmlens/react"; console.log(CalmLensImage);',
      true,
    );
    const imageOnlyReadable = await bundleReactImport(
      esmReactPath,
      'import { CalmLensImage } from "calmlens/react"; console.log(CalmLensImage);',
      false,
    );
    const fullEntryMin = await bundleReactImport(
      esmReactPath,
      'import * as calmlens from "calmlens/react"; console.log(calmlens);',
      true,
    );

    expect(imageOnlyReadable.text).toContain("CalmLensImage");
    expect(imageOnlyMin.text).toContain('"data-cl-widget":"image"');
    for (const bundleText of [imageOnlyMin.text, imageOnlyReadable.text]) {
      expect(bundleText).not.toContain("Comments by CalmLens");
      expect(bundleText).not.toContain("CalmLensComments");
      expect(bundleText).not.toContain("CalmLensSpreadsheetViewer");
      expect(bundleText).not.toContain("viewer-sheet");
      expect(bundleText).not.toContain("CalmLensUploader");
      expect(bundleText).not.toContain("litHtmlVersions");
    }

    expect(fullEntryMin.text).toContain("Comments by CalmLens");
    expect(fullEntryMin.text).toContain("viewer-sheet");
    expect(imageOnlyMin.size).toBeLessThan(fullEntryMin.size / 4);
  });
});
