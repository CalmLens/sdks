import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildPlugin, pluginVersion } from "./build-wordpress-plugin.mjs";

const source = fileURLToPath(new URL("../", import.meta.url));

/** A copy of the repository's plugin and licence, without its vendor directory. */
const copy = () => {
  const root = mkdtempSync(join(tmpdir(), "calmlens-wordpress-test-"));
  mkdirSync(join(root, "integrations"));
  cpSync(join(source, "integrations", "wordpress"), join(root, "integrations", "wordpress"), {
    recursive: true,
    filter: (path) => !/[/\\](vendor|\.phpunit\.cache)$/.test(path),
  });
  cpSync(join(source, "LICENSE"), join(root, "LICENSE"));
  return root;
};

test("the zip holds the plugin's runtime files in its own folder and no development files", () => {
  const root = copy();
  try {
    const version = pluginVersion(join(root, "integrations", "wordpress"));
    const { zip } = buildPlugin(root, join(root, "out"), `wordpress/v${version}`);
    assert.equal(zip, join(root, "out", `calmlens-comments-${version}.zip`));
    const files = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).trim().split("\n");
    for (const file of [
      "calmlens-comments/calmlens-comments.php",
      "calmlens-comments/uninstall.php",
      "calmlens-comments/readme.txt",
      "calmlens-comments/LICENSE",
      "calmlens-comments/includes/ClientToken.php",
      "calmlens-comments/templates/comments.php",
      "calmlens-comments/assets/admin.js",
    ])
      assert.ok(files.includes(file), file);
    assert.deepEqual(
      files.filter((file) => /\/(tests|vendor)\/|composer\.|phpunit|phpstan|README\.md|\.wordpress-org/.test(file)),
      [],
    );
    assert.ok(files.every((file) => file.startsWith("calmlens-comments/")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a tag or readme.txt naming another version stops the build", () => {
  const root = copy();
  try {
    const version = pluginVersion(join(root, "integrations", "wordpress"));
    assert.throws(() => buildPlugin(root, join(root, "out"), "wordpress/v9.9.9"), /doesn't name/);
    const readme = join(root, "integrations", "wordpress", "readme.txt");
    writeFileSync(
      readme,
      readFileSync(readme, "utf8").replace(`Stable tag: ${version}`, "Stable tag: 9.9.9"),
    );
    assert.throws(() => buildPlugin(root, join(root, "out")), /disagree/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
