import assert from "node:assert/strict";
import {
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  cmsVersion,
  INTEGRATIONS,
  linkLocalSdk,
  packedFiles,
  packIntegrations,
} from "./pack-cms-integrations.mjs";

const source = fileURLToPath(new URL("../", import.meta.url));

/** A root with the JavaScript SDK's and each integration's package.json. */
const manifests = () => {
  const root = mkdtempSync(join(tmpdir(), "calmlens-cms-test-"));
  mkdirSync(join(root, "javascript"));
  cpSync(join(source, "javascript", "package.json"), join(root, "javascript", "package.json"));
  mkdirSync(join(root, "integrations"));
  for (const name of INTEGRATIONS) {
    mkdirSync(join(root, "integrations", name));
    cpSync(
      join(source, "integrations", name, "package.json"),
      join(root, "integrations", name, "package.json"),
    );
  }
  return root;
};

test("an integration on another version than the JavaScript SDK, or another tag, stops the release", () => {
  const root = manifests();
  try {
    const version = cmsVersion(root);
    assert.throws(() => packIntegrations(root, join(root, "out"), "cms/v9.9.9"), /doesn't name/);
    writeFileSync(
      join(root, "integrations/sanity/package.json"),
      JSON.stringify({ name: "@calmlens/sanity", version: `${version}0` }),
    );
    assert.throws(() => cmsVersion(root), /integrations\/sanity\/package\.json disagrees/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("linkLocalSdk replaces an integration's installed calmlens package with the local SDK", () => {
  const root = manifests();
  try {
    const stale = join(root, "integrations", "ghost", "node_modules", "calmlens");
    mkdirSync(stale, { recursive: true });
    writeFileSync(join(stale, "stale.txt"), "old");
    linkLocalSdk(root, join(root, "integrations", "ghost"));
    assert.ok(lstatSync(stale).isSymbolicLink());
    assert.equal(readlinkSync(stale), join(root, "javascript"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

for (const name of INTEGRATIONS)
  test(`${name}'s package holds only its build, bin, theme files and documents`, () => {
    const files = packedFiles(join(source, "integrations", name));
    assert.ok(files.includes("package.json"));
    assert.ok(files.includes("README.md"));
    assert.deepEqual(
      files.filter(
        (file) =>
          !/^(dist|bin|theme)\//.test(file) &&
          !["package.json", "README.md", "LICENSE"].includes(file),
      ),
      [],
    );
  });
