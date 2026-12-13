import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildPlugin, PLUGINS, pluginVersion } from "./build-forum-plugin.mjs";

const source = fileURLToPath(new URL("../", import.meta.url));

/**
 * A copy of the repository's plugins, the shared forum logic, the PHP SDK's package and the licence,
 * without installs.
 */
const copy = () => {
  const root = mkdtempSync(join(tmpdir(), "calmlens-forum-plugin-test-"));
  mkdirSync(join(root, "integrations"));
  for (const directory of [
    ...[...Object.keys(PLUGINS), "forum-php"].map((name) => `integrations/${name}`),
    "php/src",
    "composer.json",
  ])
    cpSync(join(source, directory), join(root, directory), {
      recursive: true,
      filter: (path) => !/[/\\](vendor|node_modules|\.phpunit\.cache|\.bundle)$/.test(path),
    });
  cpSync(join(source, "LICENSE"), join(root, "LICENSE"));
  return root;
};

/** The paths in a zip. */
const entries = (zip) =>
  execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).trim().split("\n");

/** Development files no plugin zip may hold. */
const development = /\/(tests?|spec)\/|Gemfile|Rakefile|phpunit|phpstan|\.rubocop|\.streerc/;

test("the Discourse zip holds the plugin in its own folder without development files", () => {
  const root = copy();
  try {
    const version = pluginVersion(root, "discourse");
    const { zip } = buildPlugin(root, "discourse", join(root, "out"), `discourse/v${version}`);
    assert.equal(zip, join(root, "out", `discourse-calmlens-${version}.zip`));
    const files = entries(zip);
    for (const file of [
      "discourse-calmlens/plugin.rb",
      "discourse-calmlens/LICENSE",
      "discourse-calmlens/config/settings.yml",
      "discourse-calmlens/lib/discourse_calmlens/moderator.rb",
      "discourse-calmlens/app/controllers/discourse_calm_lens/webhooks_controller.rb",
    ])
      assert.ok(files.includes(file), file);
    assert.deepEqual(
      files.filter((file) => development.test(file)),
      [],
    );
    assert.ok(files.every((file) => file.startsWith("discourse-calmlens/")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the XenForo zip holds the add-on where XenForo installs it, with its runtime packages only", () => {
  const root = copy();
  try {
    const version = pluginVersion(root, "xenforo");
    const { zip } = buildPlugin(root, "xenforo", join(root, "out"), `xenforo/v${version}`);
    const files = entries(zip);
    const addOn = "upload/src/addons/CalmLens/Moderation";
    for (const file of [
      "addon.json",
      "Forum.php",
      "_data/options.xml",
      "XF/Service/Thread/Replier.php",
      "vendor/autoload.php",
      "vendor/calmlens/forum-moderation/src/Workflow.php",
      "vendor/calmlens/sdk/php/src/ServerClient.php",
    ])
      assert.ok(files.includes(`${addOn}/${file}`), file);
    assert.deepEqual(
      files.filter(
        (file) => development.test(file) || /vendor\/(phpunit|guzzlehttp\/guzzle)\//.test(file),
      ),
      [],
    );
    assert.ok(files.every((file) => file.startsWith("upload/")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the phpBB zip holds the extension with its packages moved under CalmLensVendor", () => {
  const root = copy();
  try {
    // The build runs PHP-Scoper from the extension's development install.
    symlinkSync(
      join(source, "integrations", "phpbb", "vendor"),
      join(root, "integrations", "phpbb", "vendor"),
    );
    const version = pluginVersion(root, "phpbb");
    const { zip } = buildPlugin(root, "phpbb", join(root, "out"), `phpbb/v${version}`);
    const files = entries(zip);
    for (const file of [
      "composer.json",
      "ext.php",
      "config/services.yml",
      "migrations/install.php",
      "vendor/autoload.php",
      "vendor/calmlens/forum-moderation/src/Workflow.php",
      "vendor/calmlens/sdk/php/src/ServerClient.php",
    ])
      assert.ok(files.includes(`calmlens/moderation/${file}`), file);
    assert.ok(
      files.every((file) => file === "calmlens/" || file.startsWith("calmlens/moderation/")),
    );
    assert.deepEqual(
      files.filter((file) => development.test(file) || /vendor\/(phpunit|humbug)\//.test(file)),
      [],
    );
    const read = (file) =>
      execFileSync("unzip", ["-p", zip, `calmlens/moderation/vendor/${file}`], {
        encoding: "utf8",
      });
    assert.match(
      read("guzzlehttp/guzzle/src/Client.php"),
      /^namespace CalmLensVendor\\GuzzleHttp;$/m,
    );
    const session = read("calmlens/sdk/php/src/Internal/Session.php");
    assert.match(session, /^namespace CalmLens\\Internal;$/m);
    assert.match(session, /^use CalmLensVendor\\Psr\\Http\\Message\\/m);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the Flarum zip is a Composer package with its admin bundle and scoped packages", () => {
  const root = copy();
  try {
    symlinkSync(
      join(source, "integrations", "flarum", "vendor"),
      join(root, "integrations", "flarum", "vendor"),
    );
    const version = pluginVersion(root, "flarum");
    const { zip } = buildPlugin(root, "flarum", join(root, "out"), `flarum/v${version}`);
    const files = entries(zip);
    const top = "calmlens-flarum-moderation/";
    for (const file of [
      "composer.json",
      "extend.php",
      "src/Forum.php",
      "js/dist/admin.js",
      "vendor/autoload.php",
      "vendor/calmlens/forum-moderation/src/Workflow.php",
    ])
      assert.ok(files.includes(`${top}${file}`), file);
    assert.deepEqual(
      files.filter((file) => /\/(node_modules|phpunit|humbug)\//.test(file)),
      [],
    );
    const read = (file) =>
      execFileSync("unzip", ["-p", zip, `${top}${file}`], { encoding: "utf8" });
    const manifest = JSON.parse(read("composer.json"));
    assert.equal(manifest.version, version);
    assert.deepEqual(manifest.autoload.files, ["vendor/autoload.php"]);
    assert.equal(manifest.require["calmlens/sdk"], undefined);
    assert.match(
      read("vendor/guzzlehttp/guzzle/src/Client.php"),
      /^namespace CalmLensVendor\\GuzzleHttp;$/m,
    );
    assert.match(read("js/dist/admin.js"), /calmlens\.api_key/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the NodeBB tarball holds the plugin's runtime files and none of its tests", () => {
  const root = copy();
  try {
    const version = pluginVersion(root, "nodebb");
    const { zip } = buildPlugin(root, "nodebb", join(root, "out"), `nodebb/v${version}`);
    assert.equal(zip, join(root, "out", `nodebb-plugin-calmlens-${version}.tgz`));
    const files = execFileSync("tar", ["-tzf", zip], { encoding: "utf8" }).trim().split("\n");
    for (const file of [
      "package.json",
      "plugin.json",
      "library.js",
      "lib/workflow.js",
      "public/lib/admin.js",
      "templates/admin/plugins/calmlens.tpl",
      "LICENSE",
    ])
      assert.ok(files.includes(`package/${file}`), file);
    assert.deepEqual(
      files.filter((file) => /^package\/(tests|node_modules)\//.test(file)),
      [],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a tag or a version field naming another version stops the build", () => {
  const root = copy();
  try {
    const version = pluginVersion(root, "discourse");
    assert.throws(
      () => buildPlugin(root, "discourse", join(root, "out"), "discourse/v9.9.9"),
      /doesn't name/,
    );
    const plugin = join(root, "integrations", "discourse", "plugin.rb");
    writeFileSync(
      plugin,
      readFileSync(plugin, "utf8").replace(
        `gem "calmlens", "${version}"`,
        'gem "calmlens", "9.9.9"',
      ),
    );
    assert.throws(() => buildPlugin(root, "discourse", join(root, "out")), /disagree/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
