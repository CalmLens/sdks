// Builds the CalmLens Drupal module zip from integrations/drupal/: a `calmlens/` folder with the module's runtime
// files, its composer.json (Composer installs the CalmLens PHP SDK it requires) and the licence.
// Tests, tooling and vendor packages are left out. calmlens.info.yml names the version
// (version-sdks.mjs keeps it on the PHP SDK's version), and a release tag, when passed, must be
// `drupal/v<that version>`.
//
//   node scripts/build-drupal-module.mjs <output directory> [drupal/v<version>]
//
// Prints the zip's path and, on GitHub Actions, writes `version` and `zip` to the step's outputs.

import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const MODULE = "calmlens";
export const TAG_PREFIX = "drupal/v";

/** What the installed module needs, relative to integrations/drupal/: its YAML files, config and classes. */
export const runtimeFiles = (moduleDirectory) => [
  ...readdirSync(moduleDirectory).filter((file) => /^calmlens\.[a-z_.]+\.yml$/.test(file)),
  "config",
  "src",
  "composer.json",
  "README.md",
];

/** The module's version, from calmlens.info.yml. */
export function moduleVersion(moduleDirectory) {
  const info = readFileSync(join(moduleDirectory, `${MODULE}.info.yml`), "utf8");
  const version = /^version: '([^']+)'$/m.exec(info)?.[1];
  if (!version || !/^\d+\.\d+\.\d+$/.test(version))
    throw new Error("integrations/drupal/calmlens.info.yml does not name a release version");
  return version;
}

/** Builds `<outputDirectory>/calmlens-drupal-<version>.zip` and returns its path and version. */
export function buildModule(root, outputDirectory, tag) {
  const moduleDirectory = join(root, "integrations", "drupal");
  const version = moduleVersion(moduleDirectory);
  if (tag !== undefined && tag !== `${TAG_PREFIX}${version}`)
    throw new Error(`Tag ${tag} doesn't name the module's version ${version}`);
  const staging = mkdtempSync(join(tmpdir(), "calmlens-drupal-"));
  try {
    const module = join(staging, MODULE);
    mkdirSync(module);
    for (const file of runtimeFiles(moduleDirectory))
      cpSync(join(moduleDirectory, file), join(module, file), { recursive: true });
    cpSync(join(moduleDirectory, "LICENSE"), join(module, "LICENSE"));
    mkdirSync(outputDirectory, { recursive: true });
    const zip = resolve(outputDirectory, `calmlens-drupal-${version}.zip`);
    rmSync(zip, { force: true });
    execFileSync("zip", ["-qrX", zip, MODULE], { cwd: staging, stdio: "inherit" });
    return { zip, version };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [output, tag] = process.argv.slice(2);
  if (!output) throw new Error("Pass the output directory.");
  const { zip, version } = buildModule(
    resolve(fileURLToPath(import.meta.url), "../.."),
    resolve(output),
    tag,
  );
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nzip=${zip}\n`);
  process.stdout.write(`${zip}\n`);
}
