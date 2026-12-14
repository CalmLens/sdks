import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
// @ts-expect-error -- plain .mjs build script without type declarations
import { findPackageProblems, getInternalPackageNames } from "../scripts/verify-package.mjs";

const temporaryDirectories: string[] = [];

const createPackage = (files: Record<string, string>, manifest: Record<string, unknown> = {}) => {
  const directory = mkdtempSync(join(tmpdir(), "calmlens-verify-package-"));
  temporaryDirectories.push(directory);
  writeFileSync(
    join(directory, "package.json"),
    JSON.stringify({ name: "@calmlens/sdk", files: ["esm/", "cjs/"], ...manifest }),
  );
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content);
  }
  return directory;
};

const check = (
  directory: string,
  entryRuntimePackages: Record<string, string[]> = {},
  { checkDeclaredExports = false } = {},
) =>
  findPackageProblems(directory, {
    internalPackageNames: new Set(["shared", "shared-backend"]),
    ...(checkDeclaredExports ? {} : { entryRuntimePackages }),
  });

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("verify-package", () => {
  test("accepts relative, builtin, declared and self imports", () => {
    const directory = createPackage(
      {
        "esm/index.js": [
          'import { Api } from "api-def";',
          'import { helper } from "./helper";',
          'import { createHash } from "node:crypto";',
          'import path from "path";',
          'export * from "@calmlens/sdk/testing";',
        ].join("\n"),
        "esm/helper.js": "export const helper = 1;",
        "esm/index.d.ts": 'export type { Api } from "api-def";',
      },
      { dependencies: { "api-def": "0.17.0" } },
    );
    expect(check(directory)).toEqual([]);
  });

  test("rejects internal workspace packages in ESM, CJS and type declarations", () => {
    const directory = createPackage({
      "esm/a.js": 'import { x } from "shared/AssetPayload";',
      "cjs/a.js": 'const x = require("shared/AssetPayload");',
      "esm/a.d.ts": 'import type { Y } from "shared-backend/Thing";',
    });
    const problems = check(directory);
    expect(problems).toHaveLength(3);
    for (const problem of problems) {
      expect(problem).toContain("internal workspace package");
    }
  });

  test("rejects undeclared dependencies, including type-only ones", () => {
    const directory = createPackage({
      "esm/a.js": 'import { ErrorCode } from "sendable-error";',
      "esm/a.d.ts": 'import * as zod from "zod";',
    });
    expect(check(directory)).toEqual([
      'esm/a.d.ts: imports "zod" but "zod" is not in dependencies or peerDependencies',
      'esm/a.js: imports "sendable-error" but "sendable-error" is not in dependencies or peerDependencies',
    ]);
  });

  test("rejects packages a self-contained entry point loads at runtime, through any chunk", () => {
    const directory = createPackage(
      {
        "esm/app.js": 'import { claims } from "./claims.js";\nimport "node:crypto";',
        "esm/claims.js": 'import * as z from "zod";\nexport const claims = z.object({});',
        "esm/app.d.ts": 'import type * as z from "zod";',
        "esm/testing.js": 'import * as z from "zod";',
      },
      { dependencies: { zod: "4.0.0" } },
    );
    expect(check(directory, { "esm/app.js": [] })).toEqual([
      'esm/app.js loads "zod" at runtime (from esm/claims.js); it must load no other package',
    ]);
  });

  test("enforces allowed peer runtime packages and rejects zod or hls.js in browser UI entries", () => {
    const directory = createPackage(
      {
        "esm/ui.js": 'import { helper } from "./chunk.js";\nexport { helper };',
        "esm/chunk.js": 'import * as z from "zod";\nexport const helper = z.string();',
        "esm/elements.js": 'import Hls from "hls.js";\nexport { Hls };',
        "esm/react.js": 'import { useState } from "react";\nexport { useState };',
        "esm/vue.js":
          'import { ref } from "vue";\nimport { bad } from "./bad.js";\nexport { ref, bad };',
        "esm/bad.js": 'import * as z from "zod";\nexport const bad = z.string();',
        "esm/svelte/index.js": 'export { default as Widget } from "./Widget.svelte";',
        "esm/svelte/Widget.svelte":
          '<script>import { onMount } from "svelte";\nimport { helper } from "../ui.js";</script>',
      },
      {
        dependencies: { zod: "4.0.0" },
        peerDependencies: { "hls.js": "^1.6.0", react: ">=19", svelte: ">=5", vue: ">=3.3" },
      },
    );
    expect(
      check(directory, {
        "esm/ui.js": [],
        "esm/elements.js": [],
        "esm/react.js": ["react"],
        "esm/vue.js": ["vue"],
        "esm/svelte/index.js": ["svelte"],
      }),
    ).toEqual([
      'esm/ui.js loads "zod" at runtime (from esm/chunk.js); it must load no other package',
      'esm/elements.js loads "hls.js" at runtime (from esm/elements.js); it must load no other package',
      'esm/vue.js loads "zod" at runtime (from esm/bad.js); it may load only vue',
      'esm/svelte/index.js loads "zod" at runtime (from esm/chunk.js); it may load only svelte',
    ]);
  });

  test("rejects exported runtime entry points omitted from ENTRY_RUNTIME_PACKAGES", () => {
    const directory = createPackage(
      { "esm/new-entry.js": "export const x = 1;", "esm/styles.css": "body {}" },
      { exports: { "./new-entry": "./esm/new-entry.js", "./styles.css": "./esm/styles.css" } },
    );
    expect(check(directory, {}, { checkDeclaredExports: true })).toEqual([
      'package.json exports "./esm/new-entry.js", whose allowed runtime packages must be declared in ENTRY_RUNTIME_PACKAGES',
    ]);
  });

  test("rejects relative imports of files that were not packed", () => {
    const directory = createPackage({ "cjs/a.js": 'require("./missing");' });
    expect(check(directory)).toEqual(['cjs/a.js: "./missing" does not exist in the package']);
  });

  test("rejects exports the build did not produce", () => {
    const directory = createPackage(
      { "esm/server.js": "export const a = 1;" },
      {
        exports: {
          "./server": { import: "./esm/server.js", require: "./cjs/server.js" },
          "./package.json": "./package.json",
        },
      },
    );
    expect(check(directory)).toEqual([
      'package.json exports "./cjs/server.js", which the build did not produce',
    ]);
  });

  test("ignores files outside the published `files` list and prose in strings", () => {
    const directory = createPackage({
      "src/a.ts": 'import { x } from "shared/AssetPayload";',
      "esm/a.js": 'const d = { description: "fetch the asset from", placeholder: "x" };',
    });
    expect(check(directory)).toEqual([]);
  });

  test("accepts matching relative imports and ignores non-runtime prose", () => {
    const directory = createPackage(
      {
        "esm/ui.js": 'export const label = "test";',
        "esm/react.js": 'import { useState } from "react";\nexport { useState };',
      },
      { peerDependencies: { react: ">=19" } },
    );
    expect(check(directory, { "esm/ui.js": [], "esm/react.js": ["react"] })).toEqual([]);
  });

  test("treats every private workspace package as internal", () => {
    const root = mkdtempSync(join(tmpdir(), "calmlens-workspace-"));
    temporaryDirectories.push(root);
    writeFileSync(join(root, "package.json"), JSON.stringify({ workspaces: ["packages/*"] }));
    for (const [name, isPrivate] of [
      ["shared", true],
      ["shared-backend", true],
      ["@calmlens/sdk", false],
      ["uzeful", false],
    ] as const) {
      const directory = join(root, "packages", name.replaceAll("/", "-"));
      mkdirSync(directory, { recursive: true });
      writeFileSync(join(directory, "package.json"), JSON.stringify({ name, private: isPrivate }));
    }
    const sdk = join(root, "packages", "@calmlens-sdk");
    const internal = getInternalPackageNames(sdk);
    expect(internal.has("shared")).toBe(true);
    expect(internal.has("shared-backend")).toBe(true);
    expect(internal.has("@calmlens/sdk")).toBe(false);
    expect(internal.has("uzeful")).toBe(false);
  });
});
