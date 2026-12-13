import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildModule, moduleVersion } from "./build-drupal-module.mjs";

const source = fileURLToPath(new URL("../", import.meta.url));

/** A copy of the repository's module, without its vendor directory. */
const copy = () => {
  const root = mkdtempSync(join(tmpdir(), "calmlens-drupal-test-"));
  mkdirSync(join(root, "integrations"));
  cpSync(join(source, "integrations", "drupal"), join(root, "integrations", "drupal"), {
    recursive: true,
    filter: (path) => !/[/\\](vendor|\.phpunit\.cache)$/.test(path),
  });
  return root;
};

test("the zip holds the module's runtime files in a calmlens folder and no development files", () => {
  const root = copy();
  try {
    const version = moduleVersion(join(root, "integrations", "drupal"));
    const { zip } = buildModule(root, join(root, "out"), `drupal/v${version}`);
    assert.equal(zip, join(root, "out", `calmlens-drupal-${version}.zip`));
    const files = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).trim().split("\n");
    for (const file of [
      "calmlens/calmlens.info.yml",
      "calmlens/calmlens.services.yml",
      "calmlens/calmlens.routing.yml",
      "calmlens/config/install/calmlens.settings.yml",
      "calmlens/src/Hook/CalmLensHooks.php",
      "calmlens/composer.json",
      "calmlens/LICENSE",
    ])
      assert.ok(files.includes(file), file);
    assert.deepEqual(
      files.filter((file) => /\/(tests|vendor)\/|composer\.lock|phpunit|phpstan/.test(file)),
      [],
    );
    assert.ok(files.every((file) => file.startsWith("calmlens/")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a tag naming another version, or an info file without one, stops the build", () => {
  const root = copy();
  try {
    assert.throws(() => buildModule(root, join(root, "out"), "drupal/v9.9.9"), /doesn't name/);
    const info = join(root, "integrations", "drupal", "calmlens.info.yml");
    writeFileSync(info, readFileSync(info, "utf8").replace(/^version: .*$/m, ""));
    assert.throws(() => buildModule(root, join(root, "out")), /does not name/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
