// Builds the installable zip of a forum plugin (discourse/, …) for its GitHub release: the plugin's
// runtime files in the folder the forum software installs it from, with the licence and, for PHP
// add-ons, the shared forum logic (forum-php/src) and their Composer packages (installed without
// dev dependencies). Tests, tooling and dev dependencies are left out. Each plugin is released with
// the SDK it is built on and takes its version (version-sdks.mjs keeps every field that names it on
// that SDK's version); a release tag, when passed, must be `<plugin>/v<that version>`.
//
//   node scripts/build-forum-plugin.mjs <plugin> <output directory> [<plugin>/v<version>]
//
// Prints the zip's path and, on GitHub Actions, writes `version` and `zip` to the step's outputs.

import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Each plugin: the SDK it is released with, the folder its files go in inside the zip, the zip's
 * name, its runtime files (relative to its directory) and where it names its version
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
};

/** The plugin's version. Throws when a field is missing or the fields disagree. */
export function pluginVersion(root, plugin) {
  const { versionFields } = PLUGINS[plugin];
  const versions = versionFields.map(([file, pattern]) => {
    const version = pattern.exec(readFileSync(join(root, plugin, file), "utf8"))?.[1];
    if (!version || !/^\d+\.\d+\.\d+$/.test(version))
      throw new Error(`${plugin}/${file} does not name a release version`);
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
  const staging = mkdtempSync(join(tmpdir(), `calmlens-${plugin}-`));
  try {
    const target = join(staging, spec.folder);
    mkdirSync(target, { recursive: true });
    for (const file of spec.files)
      cpSync(join(root, plugin, file), join(target, file), { recursive: true });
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
