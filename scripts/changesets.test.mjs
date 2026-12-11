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
import { languages, versionedFiles } from "./version-sdks.mjs";

test("Changesets versions all seven SDKs and generates native changelogs and a release plan", () => {
  const original = fileURLToPath(new URL("../", import.meta.url));
  const root = mkdtempSync(join(tmpdir(), "calmlens-changesets-roundtrip-"));
  try {
    cpSync(join(original, "package.json"), join(root, "package.json"));
    cpSync(join(original, "bun.lock"), join(root, "bun.lock"));
    cpSync(join(original, "biome.json"), join(root, "biome.json"));
    // Only the configuration: pending changesets would change the versions this test expects.
    mkdirSync(join(root, ".changeset"));
    for (const file of ["config.json", "release.json"]) {
      cpSync(join(original, ".changeset", file), join(root, ".changeset", file));
    }
    cpSync(join(original, "scripts"), join(root, "scripts"), { recursive: true });
    symlinkSync(join(original, "node_modules"), join(root, "node_modules"));
    for (const lang of languages) {
      mkdirSync(join(root, lang), { recursive: true });
      cpSync(join(original, lang, "package.json"), join(root, lang, "package.json"));
    }
    for (const file of versionedFiles) {
      mkdirSync(join(root, file, ".."), { recursive: true });
      cpSync(join(original, file), join(root, file));
    }
    writeFileSync(
      join(root, ".changeset/roundtrip.md"),
      '---\n"@calmlens/sdk": patch\n"@calmlens/sdk-python": patch\n"@calmlens/sdk-ruby": patch\n"@calmlens/sdk-rust": patch\n"@calmlens/sdk-java": patch\n"@calmlens/sdk-go": patch\n"@calmlens/sdk-php": patch\n"@calmlens/sdk-swift": patch\n---\n\nExercise native release adapters.\n\nA second paragraph.\n',
    );
    execFileSync("git", ["init", "-b", "main"], { cwd: root, stdio: "ignore" });
    execFileSync("bun", ["run", "release:version"], { cwd: root, stdio: "inherit" });
    execFileSync("bun", ["run", "release:check"], { cwd: root, stdio: "inherit" });
    const { releases } = JSON.parse(readFileSync(join(root, ".changeset/release.json")));
    assert.deepEqual(
      releases.map(({ sdk }) => sdk),
      languages,
    );
    // The React Native package takes the Java SDK's version and keeps no changelog of its own.
    const changelogs = releases.filter(({ sdk }) => sdk !== "react-native");
    // The generated changelogs already match the formatter, so the SDK checks accept them.
    execFileSync(
      "bun",
      [
        "x",
        "--no-install",
        "biome",
        "format",
        ...changelogs.map(({ sdk }) => `${sdk}/CHANGELOG.md`),
      ],
      { cwd: root, stdio: "inherit" },
    );
    // The SDKs are one fixed group: each moves to the highest current version, bumped once.
    const [major, minor, patch] = releases
      .map(({ sdk }) =>
        JSON.parse(readFileSync(join(original, sdk, "package.json")))
          .version.split(".")
          .map(Number),
      )
      .reduce((a, b) => ((a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) >= 0 ? a : b));
    for (const { version } of releases) assert.equal(version, `${major}.${minor}.${patch + 1}`);
    for (const { sdk } of changelogs) {
      assert.match(
        readFileSync(join(root, sdk, "CHANGELOG.md"), "utf8"),
        /Exercise native release adapters/,
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
