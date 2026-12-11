import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { releaseSources, writeReleaseFiles } from "./maven-release-files.mjs";

const signedProject = (version, artifact) => {
  const project = mkdtempSync(join(tmpdir(), "maven-release-"));
  for (const [name, source] of releaseSources(version, artifact)) {
    mkdirSync(join(project, source, ".."), { recursive: true });
    writeFileSync(join(project, source), `bytes of ${name}`);
  }
  return project;
};

test("a release has every Maven file signed, each with its SHA-1 and MD5", () => {
  const project = signedProject("1.2.3");
  const out = join(project, "out");
  try {
    const written = writeReleaseFiles(project, "1.2.3", out);
    assert.deepEqual(written.toSorted(), readdirSync(out).toSorted());
    for (const name of ["", "-sources", "-javadoc"]
      .map((kind) => `calmlens-sdk-1.2.3${kind}.jar`)
      .concat("calmlens-sdk-1.2.3.pom")) {
      for (const file of [name, `${name}.asc`]) {
        const bytes = readFileSync(join(out, file));
        assert.equal(
          readFileSync(join(out, `${file}.sha1`), "utf8"),
          createHash("sha1").update(bytes).digest("hex"),
        );
        assert.equal(
          readFileSync(join(out, `${file}.md5`), "utf8"),
          createHash("md5").update(bytes).digest("hex"),
        );
      }
    }
    // The pom is the project's own pom.xml, whose bytes its signature covers.
    assert.equal(
      readFileSync(join(out, "calmlens-sdk-1.2.3.pom"), "utf8"),
      "bytes of calmlens-sdk-1.2.3.pom",
    );
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("a release missing a signature writes nothing", () => {
  const project = signedProject("1.2.3");
  const out = join(project, "out");
  try {
    rmSync(join(project, "target/calmlens-sdk-1.2.3-javadoc.jar.asc"));
    assert.throws(() => writeReleaseFiles(project, "1.2.3", out), /javadoc\.jar\.asc/);
    assert.deepEqual(readdirSync(project).includes("out"), false);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("the Android library's release is its signed Gradle publication, with an aar", () => {
  const project = signedProject("1.2.3", "calmlens-android");
  const out = join(project, "out");
  try {
    const written = writeReleaseFiles(project, "1.2.3", out, "calmlens-android");
    assert.deepEqual(written.toSorted(), readdirSync(out).toSorted());
    for (const name of [".aar", "-sources.jar", "-javadoc.jar", ".pom"].map(
      (kind) => `calmlens-android-1.2.3${kind}`,
    ))
      for (const file of [name, `${name}.asc`])
        assert.equal(readFileSync(join(out, file), "utf8"), `bytes of ${file}`);
    assert.equal(written.length, 24);
    assert.throws(() => releaseSources("1.2.3", "calmlens-ios"), /Unknown artifact/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});
