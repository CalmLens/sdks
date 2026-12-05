import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { releaseSources, writeReleaseFiles } from "./maven-release-files.mjs";

const signedProject = (version) => {
  const project = mkdtempSync(join(tmpdir(), "maven-release-"));
  mkdirSync(join(project, "target"));
  for (const [name, source] of releaseSources(version))
    writeFileSync(join(project, source), `bytes of ${name}`);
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
