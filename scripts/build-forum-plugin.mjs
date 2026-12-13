// Builds the installable zip of a forum plugin (integrations/discourse/, …) for its GitHub release: the plugin's
// runtime files in the folder the forum software installs it from, with the licence and, for PHP
// add-ons, the shared forum logic (integrations/forum-php/src) and their Composer packages (installed without
// dev dependencies). Tests, tooling and dev dependencies are left out. A plugin installed from npm
// (NodeBB's) is released as its `npm pack` tarball instead. Each plugin is released with
// the SDK it is built on and takes its version (version-sdks.mjs keeps every field that names it on
// that SDK's version); a release tag, when passed, must be `<plugin>/v<that version>`.
//
//   node scripts/build-forum-plugin.mjs <plugin> <output directory> [<plugin>/v<version>]
//
// Prints the zip's (or tarball's) path and, on GitHub Actions, writes `version` and `zip` to the step's outputs.

import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Each plugin: the SDK it is released with, the folder its files go in inside the zip, the zip's
 * name, its runtime files (relative to its `source` folder, or its directory), what else to install
 * beside them (`prepare`) and where it names its version
 * ([file, pattern whose first group is the version]).
 */
export const PLUGINS = {
  discourse: {
    sdk: "ruby",
    name: "discourse-calmlens",
    folder: "discourse-calmlens",
    files: ["plugin.rb", "app", "config", "lib", "README.md"],
    versionFields: [
      ["plugin.rb", /^# version: (\S+)$/m],
      ["plugin.rb", /^gem "calmlens", "([^"]+)"$/m],
    ],
  },
  xenforo: {
    sdk: "php",
    name: "calmlens-xenforo",
    // XenForo's add-on archive layout, which its admin control panel installs from.
    folder: "upload/src/addons/CalmLens/Moderation",
    source: "addon",
    files: ["addon.json", "Setup.php", "Forum.php", "_data", "Job", "Pub", "XF"],
    versionFields: [
      ["addon/addon.json", /"version_string": "([^"]+)"/],
      ["addon/Forum.php", /public const VERSION = '([^']+)';/],
    ],
    prepare: (root, target) => installComposerPackages(root, "xenforo", target),
  },
  phpbb: {
    sdk: "php",
    name: "calmlens-phpbb",
    // phpBB loads extensions from ext/<vendor>/<name>.
    folder: "calmlens/moderation",
    source: "extension",
    files: [
      "composer.json",
      "ext.php",
      "forum.php",
      "acp",
      "adm",
      "config",
      "controller",
      "event",
      "language",
      "migrations",
    ],
    versionFields: [
      ["extension/composer.json", /"version": "([^"]+)"/],
      ["extension/forum.php", /public const VERSION = '([^']+)';/],
    ],
    prepare: (root, target) => installScopedComposerPackages(root, "phpbb", target),
  },
  nodebb: {
    sdk: "javascript",
    name: "nodebb-plugin-calmlens",
    // An npm package, installed with `npm install`: released as its `npm pack` tarball.
    pack: true,
    versionFields: [
      ["package.json", /"version": "([^"]+)"/],
      ["library.js", /const VERSION = "([^"]+)";/],
    ],
  },
  flarum: {
    sdk: "php",
    name: "calmlens-flarum",
    // A Composer package: the folder holds its composer.json, so the zip installs from an artifact
    // repository.
    folder: "calmlens-flarum-moderation",
    source: "extension",
    files: ["composer.json", "extend.php", "src", "migrations", "locale"],
    versionFields: [
      ["extension/composer.json", /"version": "([^"]+)"/],
      ["extension/src/Forum.php", /public const VERSION = '([^']+)';/],
    ],
    prepare: (root, target) => {
      buildFlarumAdmin(root, target);
      installScopedComposerPackages(root, "flarum", target);
    },
  },
};

const pluginDir = (root, plugin) => join(root, "integrations", plugin);

/** Packs an npm package plugin into `<outputDirectory>/<name>-<version>.tgz` and returns its path. */
function packPlugin(root, plugin, outputDirectory, version) {
  const spec = PLUGINS[plugin];
  mkdirSync(outputDirectory, { recursive: true });
  const tarball = resolve(outputDirectory, `${spec.name}-${version}.tgz`);
  rmSync(tarball, { force: true });
  execFileSync(
    "npm",
    ["pack", "--ignore-scripts", "--pack-destination", resolve(outputDirectory)],
    { cwd: pluginDir(root, plugin), stdio: ["ignore", "ignore", "inherit"] },
  );
  return tarball;
}

/** Builds the Flarum extension's admin settings bundle into `<target>/js/dist`. */
function buildFlarumAdmin(root, target) {
  const js = join(pluginDir(root, "flarum"), "extension", "js");
  const npm = (args) => execFileSync("npm", args, { cwd: js, stdio: "inherit" });
  npm(["ci", "--no-audit", "--no-fund"]);
  npm(["run", "build"]);
  cpSync(join(js, "dist", "admin.js"), join(target, "js", "dist", "admin.js"));
}

/**
 * Writes a Composer project in `work` that installs a PHP add-on's runtime packages: the CalmLens
 * SDK and the shared forum logic (integrations/forum-php) from this repository, staged with only
 * their package files, and what they need from Packagist. Returns the project's directory.
 */
function composerProject(root, plugin, work, vendorDir = "vendor") {
  const manifest = JSON.parse(readFileSync(join(pluginDir(root, plugin), "composer.json"), "utf8"));
  const sdk = join(work, "sdk");
  for (const file of ["composer.json", "LICENSE", "php/src"])
    cpSync(join(root, file), join(sdk, file), { recursive: true });
  const forum = join(work, "forum-php");
  for (const file of ["composer.json", "src"])
    cpSync(join(pluginDir(root, "forum-php"), file), join(forum, file), { recursive: true });
  const { "require-dev": _dev, "autoload-dev": _autoload, scripts: _scripts, ...rest } = manifest;
  const app = join(work, "app");
  mkdirSync(app);
  const path = (url, name) => ({
    type: "path",
    url,
    options: { symlink: false, versions: { [name]: "0.0.0-dev" } },
  });
  writeFileSync(
    join(app, "composer.json"),
    JSON.stringify({
      ...rest,
      repositories: [path(forum, "calmlens/forum-moderation"), path(sdk, "calmlens/sdk")],
      config: { ...manifest.config, "vendor-dir": vendorDir },
    }),
  );
  return app;
}

const composer = (args, cwd) => execFileSync("composer", args, { cwd, stdio: "inherit" });

/** Installs a PHP add-on's runtime packages, without dev dependencies, into `<target>/vendor`. */
export function installComposerPackages(root, plugin, target) {
  const work = mkdtempSync(join(tmpdir(), `calmlens-${plugin}-composer-`));
  try {
    const app = composerProject(root, plugin, work, join(target, "vendor"));
    composer(
      ["install", "--no-dev", "--no-interaction", "--no-progress", "--optimize-autoloader"],
      app,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Installs a PHP add-on's runtime packages into `<target>/vendor` with PHP-Scoper's prefix from
 * `<plugin>/scoper.inc.php` on every namespace but CalmLens's, for a forum that ships older
 * versions of the same packages. Needs the plugin's development install (its PHP-Scoper).
 */
export function installScopedComposerPackages(root, plugin, target) {
  const work = mkdtempSync(join(tmpdir(), `calmlens-${plugin}-scoped-`));
  try {
    const app = composerProject(root, plugin, work);
    composer(["install", "--no-dev", "--no-interaction", "--no-progress"], app);
    const scoped = join(work, "scoped");
    execFileSync(
      join(pluginDir(root, plugin), "vendor", "bin", "php-scoper"),
      [
        "add-prefix",
        `--working-dir=${app}`,
        `--config=${join(pluginDir(root, plugin), "scoper.inc.php")}`,
        `--output-dir=${scoped}`,
        "--force",
        "--no-interaction",
        "--quiet",
      ],
      { stdio: "inherit" },
    );
    composer(["dump-autoload", "--no-dev", "--classmap-authoritative", "--no-interaction"], scoped);
    cpSync(join(scoped, "vendor"), join(target, "vendor"), { recursive: true });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** The plugin's version. Throws when a field is missing or the fields disagree. */
export function pluginVersion(root, plugin) {
  const { versionFields } = PLUGINS[plugin];
  const versions = versionFields.map(([file, pattern]) => {
    const version = pattern.exec(readFileSync(join(pluginDir(root, plugin), file), "utf8"))?.[1];
    if (!version || !/^\d+\.\d+\.\d+$/.test(version))
      throw new Error(`integrations/${plugin}/${file} does not name a release version`);
    return version;
  });
  if (new Set(versions).size !== 1)
    throw new Error(`${plugin}'s version fields disagree: ${versions.join(", ")}`);
  return versions[0];
}

/** Builds `<outputDirectory>/<name>-<version>.zip` and returns its path and version. */
export function buildPlugin(root, plugin, outputDirectory, tag) {
  const spec = PLUGINS[plugin];
  if (!spec) throw new Error(`Unknown plugin ${plugin}: ${Object.keys(PLUGINS).join(", ")}`);
  const version = pluginVersion(root, plugin);
  if (tag !== undefined && tag !== `${plugin}/v${version}`)
    throw new Error(`Tag ${tag} doesn't name ${plugin}'s version ${version}`);
  if (spec.pack) return { zip: packPlugin(root, plugin, outputDirectory, version), version };
  const staging = mkdtempSync(join(tmpdir(), `calmlens-${plugin}-`));
  try {
    const target = join(staging, spec.folder);
    mkdirSync(target, { recursive: true });
    for (const file of spec.files)
      cpSync(join(pluginDir(root, plugin), spec.source ?? "", file), join(target, file), {
        recursive: true,
      });
    cpSync(join(root, "LICENSE"), join(target, "LICENSE"));
    spec.prepare?.(root, target);
    mkdirSync(outputDirectory, { recursive: true });
    const zip = resolve(outputDirectory, `${spec.name}-${version}.zip`);
    rmSync(zip, { force: true });
    const top = spec.folder.split("/")[0];
    execFileSync("zip", ["-qrX", zip, top], { cwd: staging, stdio: "inherit" });
    return { zip, version };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [plugin, output, tag] = process.argv.slice(2);
  if (!plugin || !output) throw new Error("Pass the plugin and the output directory.");
  const { zip, version } = buildPlugin(
    resolve(fileURLToPath(import.meta.url), "../.."),
    plugin,
    resolve(output),
    tag,
  );
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nzip=${zip}\n`);
  process.stdout.write(`${zip}\n`);
}
