// Gathers a Java SDK release's files for https://maven.calmlens.com, which copies them from the
// release tag's GitHub release (release-java-sdk.yml). After `mvn -P release verify` has built and
// signed the jars, it copies the jar, sources jar, javadoc jar and pom with their `.asc`
// signatures into one folder under their Maven names, and writes a `.sha1` and `.md5` for each.
// The Android library (calmlens-android) releases from the same tag: Gradle publishes its aar,
// sources jar, javadoc jar and pom to the build's `release` folder, where the workflow signs them.
//
//   node scripts/maven-release-files.mjs java 0.44.0 "$RUNNER_TEMP/maven"
//   node scripts/maven-release-files.mjs java/android 0.44.0 "$RUNNER_TEMP/maven" calmlens-android
//
// Prints each file it wrote. Fails when any signed file is missing, so a release is never partial.

import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ARTIFACTS = ["calmlens-sdk", "calmlens-android"];

/** Where each Maven file of a release comes from, relative to the artifact's project. */
export const releaseSources = (version, artifact = "calmlens-sdk") => {
  if (!ARTIFACTS.includes(artifact)) throw new Error(`Unknown artifact ${artifact}`);
  const base = `${artifact}-${version}`;
  if (artifact === "calmlens-android") {
    // Gradle's publication, in the Maven layout, with each signature beside its file.
    const folder = `calmlens-android/build/release/com/calmlens/calmlens-android/${version}`;
    return [`${base}.aar`, `${base}-sources.jar`, `${base}-javadoc.jar`, `${base}.pom`].flatMap(
      (name) => [
        [name, `${folder}/${name}`],
        [`${name}.asc`, `${folder}/${name}.asc`],
      ],
    );
  }
  return [
    [`${base}.jar`, `target/${base}.jar`],
    [`${base}-sources.jar`, `target/${base}-sources.jar`],
    [`${base}-javadoc.jar`, `target/${base}-javadoc.jar`],
    // The signature covers pom.xml's bytes, which the release publishes unchanged.
    [`${base}.pom`, "pom.xml"],
  ].flatMap(([name, source]) => [
    [name, source],
    // maven-gpg-plugin writes the pom's signature under its Maven name.
    [`${name}.asc`, name.endsWith(".pom") ? `target/${base}.pom.asc` : `${source}.asc`],
  ]);
};

/** Copies a release's signed files into `out` with their checksums, and lists every file written. */
export function writeReleaseFiles(project, version, out, artifact = "calmlens-sdk") {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Invalid version ${version}`);
  const sources = releaseSources(version, artifact);
  const missing = sources.filter(([, source]) => !existsSync(join(project, source)));
  if (missing.length)
    throw new Error(`Missing release files: ${missing.map(([, source]) => source).join(", ")}`);
  mkdirSync(out, { recursive: true });
  return sources.flatMap(([name, source]) => {
    copyFileSync(join(project, source), join(out, name));
    const bytes = readFileSync(join(out, name));
    for (const algorithm of ["sha1", "md5"])
      writeFileSync(
        join(out, `${name}.${algorithm}`),
        createHash(algorithm).update(bytes).digest("hex"),
      );
    return [name, `${name}.sha1`, `${name}.md5`];
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [project, version, out, artifact] = process.argv.slice(2);
  if (!project || !version || !out) throw new Error("Pass the Maven project, version and folder.");
  for (const name of writeReleaseFiles(project, version, out, artifact))
    process.stdout.write(`${name}\n`);
}
