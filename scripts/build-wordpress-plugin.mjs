// Builds the installable CalmLens Comments plugin zip from integrations/wordpress/: a `calmlens-comments/`
// folder with the plugin's runtime files, the licence and, when composer.json requires packages,
// their vendor directory (installed without dev dependencies). Tests, tooling and dev
// dependencies are left out. The plugin header, its version constant and readme.txt's stable tag
// must name the same version (version-sdks.mjs keeps them on the PHP SDK's version), and a release
// tag, when passed, must be `wordpress/v<that version>`.
//
//   node scripts/build-wordpress-plugin.mjs <output directory> [wordpress/v<version>]
//
// Prints the zip's path and, on GitHub Actions, writes `version` and `zip` to the step's outputs.

import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SLUG = "calmlens-comments";
export const TAG_PREFIX = "wordpress/v";
/** What the installed plugin needs, relative to integrations/wordpress/. */
export const RUNTIME_FILES = [
  "calmlens-comments.php",
  "uninstall.php",
  "readme.txt",
  "includes",
  "templates",
  "assets",
];
/** Where the plugin names its version: [file, pattern whose first group is the version]. */
export const VERSION_FIELDS = [
  ["calmlens-comments.php", /^ \* Version:\s+(\S+)$/m],
  ["calmlens-comments.php", /^define\('CALMLENS_COMMENTS_VERSION', '([^']+)'\);$/m],
  ["readme.txt", /^Stable tag:\s+(\S+)$/m],
];

/** The plugin's version. Throws when a field is missing or the fields disagree. */
export function pluginVersion(pluginDirectory) {
  const versions = VERSION_FIELDS.map(([file, pattern]) => {
    const version = pattern.exec(readFileSync(join(pluginDirectory, file), "utf8"))?.[1];
    if (!version || !/^\d+\.\d+\.\d+$/.test(version))
      throw new Error(`integrations/wordpress/${file} does not name a release version`);
    return version;
  });
  if (new Set(versions).size !== 1)
    throw new Error(`The plugin header, constant and readme.txt disagree: ${versions.join(", ")}`);
  return versions[0];
}

/** Packages (not PHP or extensions) the plugin requires at runtime. */
const runtimePackages = (pluginDirectory) =>
  Object.keys(
    JSON.parse(readFileSync(join(pluginDirectory, "composer.json"), "utf8")).require ?? {},
  ).filter((name) => name.includes("/"));

/** Builds `<outputDirectory>/calmlens-comments-<version>.zip` and returns its path and version. */
export function buildPlugin(root, outputDirectory, tag) {
  const pluginDirectory = join(root, "integrations", "wordpress");
  const version = pluginVersion(pluginDirectory);
  if (tag !== undefined && tag !== `${TAG_PREFIX}${version}`)
    throw new Error(`Tag ${tag} doesn't name the plugin's version ${version}`);
  const staging = mkdtempSync(join(tmpdir(), "calmlens-wordpress-"));
  try {
    const plugin = join(staging, SLUG);
    mkdirSync(plugin);
    for (const file of RUNTIME_FILES)
      cpSync(join(pluginDirectory, file), join(plugin, file), { recursive: true });
    cpSync(join(root, "LICENSE"), join(plugin, "LICENSE"));
    if (runtimePackages(pluginDirectory).length) {
      for (const file of ["composer.json", "composer.lock"])
        if (existsSync(join(pluginDirectory, file)))
          cpSync(join(pluginDirectory, file), join(plugin, file));
      execFileSync(
        "composer",
        [
          "install",
          "--no-dev",
          "--optimize-autoloader",
          "--no-interaction",
          "--prefer-dist",
          "--no-scripts",
        ],
        { cwd: plugin, stdio: "inherit" },
      );
      for (const file of ["composer.json", "composer.lock"])
        rmSync(join(plugin, file), { force: true });
    }
    mkdirSync(outputDirectory, { recursive: true });
    const zip = resolve(outputDirectory, `${SLUG}-${version}.zip`);
    rmSync(zip, { force: true });
    execFileSync("zip", ["-qrX", zip, SLUG], { cwd: staging, stdio: "inherit" });
    return { zip, version };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [output, tag] = process.argv.slice(2);
  if (!output) throw new Error("Pass the output directory.");
  const { zip, version } = buildPlugin(
    resolve(fileURLToPath(import.meta.url), "../.."),
    resolve(output),
    tag,
  );
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nzip=${zip}\n`);
  process.stdout.write(`${zip}\n`);
}
