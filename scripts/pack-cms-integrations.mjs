// Packs the CMS/media integrations (integrations/{strapi,ghost,sanity,contentful,cloudinary}) as npm package tarballs for
// their `cms/v<version>` GitHub release. Each is released with the JavaScript SDK and takes its
// version (version-sdks.mjs keeps them on it); a release tag, when passed, must be
// `cms/v<that version>`. Each package is installed from its own lockfile, linked against this
// checkout's JavaScript SDK, built and packed.
//
//   node scripts/pack-cms-integrations.mjs <output directory> [cms/v<version>]
//
// Prints the tarballs' paths and, on GitHub Actions, writes `version` to the step's outputs.

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const INTEGRATIONS = ["strapi", "ghost", "sanity", "contentful", "cloudinary"];
export const TAG_PREFIX = "cms/v";

const versionOf = (directory) =>
  JSON.parse(readFileSync(join(directory, "package.json"), "utf8")).version;

/** The integrations' version, which must be the JavaScript SDK's. */
export function cmsVersion(root) {
  const version = versionOf(join(root, "javascript"));
  for (const name of INTEGRATIONS)
    if (versionOf(join(root, "integrations", name)) !== version)
      throw new Error(
        `integrations/${name}/package.json disagrees with the JavaScript SDK version ${version}`,
      );
  return version;
}

/** The files `npm pack` puts in an integration's tarball. */
export function packedFiles(directory) {
  const [{ files }] = JSON.parse(
    execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
      cwd: directory,
      encoding: "utf8",
    }),
  );
  return files.map((file) => file.path);
}

/** Replaces an integration's installed `calmlens` package with this checkout's JavaScript SDK. */
export function linkLocalSdk(root, directory) {
  const sdkLink = join(directory, "node_modules", "calmlens");
  rmSync(sdkLink, { recursive: true, force: true });
  symlinkSync(join(root, "javascript"), sdkLink, "dir");
}

/** Installs, builds and packs each integration into `outputDirectory`; returns the tarballs. */
export function packIntegrations(root, outputDirectory, tag) {
  const version = cmsVersion(root);
  if (tag !== undefined && tag !== `${TAG_PREFIX}${version}`)
    throw new Error(`Tag ${tag} doesn't name the integrations' version ${version}`);
  mkdirSync(outputDirectory, { recursive: true });
  execFileSync("bun", ["install", "--frozen-lockfile", "--ignore-scripts"], {
    cwd: root,
    stdio: "inherit",
  });
  execFileSync("bun", ["run", "--cwd", "javascript", "build"], {
    cwd: root,
    stdio: "inherit",
  });
  const tarballs = INTEGRATIONS.map((name) => {
    const cwd = join(root, "integrations", name);
    execFileSync("bun", ["install", "--frozen-lockfile"], { cwd, stdio: "inherit" });
    linkLocalSdk(root, cwd);
    execFileSync("bun", ["run", "build"], { cwd, stdio: "inherit" });
    const [{ filename }] = JSON.parse(
      execFileSync(
        "npm",
        ["pack", "--json", "--ignore-scripts", "--pack-destination", outputDirectory],
        { cwd, encoding: "utf8" },
      ),
    );
    return resolve(outputDirectory, filename);
  });
  return { version, tarballs };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [output, tag] = process.argv.slice(2);
  if (!output) throw new Error("Pass the output directory.");
  const { version, tarballs } = packIntegrations(
    resolve(fileURLToPath(import.meta.url), "../.."),
    resolve(output),
    tag,
  );
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
  process.stdout.write(`${tarballs.join("\n")}\n`);
}
