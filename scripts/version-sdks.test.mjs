import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { companions, manifests, replaceVersion, syncVersions } from "./version-sdks.mjs";

test("version synchronization updates every native SDK without changing dependency versions", () => {
  const root = mkdtempSync(join(tmpdir(), "calmlens-version-test-"));
  const source = fileURLToPath(new URL("../", import.meta.url));
  try {
    for (const [language, [file]] of Object.entries(manifests)) {
      mkdirSync(join(root, file, ".."), { recursive: true });
      cpSync(join(source, file), join(root, file));
      writeFileSync(join(root, language, "package.json"), JSON.stringify({ version: "1.2.3" }));
    }
    cpSync(join(source, "rust/Cargo.lock"), join(root, "rust/Cargo.lock"));
    cpSync(join(source, companions.java[0][0]), join(root, companions.java[0][0]));
    mkdirSync(join(root, "examples/comment-thread-ruby"), { recursive: true });
    cpSync(
      join(source, "examples/comment-thread-ruby/Gemfile.lock"),
      join(root, "examples/comment-thread-ruby/Gemfile.lock"),
    );
    mkdirSync(join(root, "examples/native-app-android/app"), { recursive: true });
    cpSync(
      join(source, "examples/native-app-android/app/build.gradle.kts"),
      join(root, "examples/native-app-android/app/build.gradle.kts"),
    );
    for (const file of [
      "integrations/wordpress/calmlens.php",
      "integrations/wordpress/readme.txt",
      "integrations/xenforo/addon/addon.json",
      "integrations/xenforo/addon/Forum.php",
      "integrations/phpbb/extension/composer.json",
      "integrations/phpbb/extension/forum.php",
      "integrations/flarum/extension/composer.json",
      "integrations/flarum/extension/src/Forum.php",
      "integrations/discourse/plugin.rb",
      "integrations/nodebb/package.json",
      "integrations/nodebb/library.js",
      "integrations/drupal/calmlens.info.yml",
      ...["strapi", "ghost", "sanity", "contentful", "cloudinary"].map(
        (name) => `integrations/${name}/package.json`,
      ),
    ]) {
      mkdirSync(join(root, file, ".."), { recursive: true });
      cpSync(join(source, file), join(root, file));
    }
    mkdirSync(join(root, "react-native"), { recursive: true });
    cpSync(join(source, "react-native/package.json"), join(root, "react-native/package.json"));
    mkdirSync(join(root, "flutter"), { recursive: true });
    cpSync(join(source, "flutter/pubspec.yaml"), join(root, "flutter/pubspec.yaml"));
    mkdirSync(join(root, "examples/marketplace-listing-java"), { recursive: true });
    cpSync(
      join(source, "examples/marketplace-listing-java/pom.xml"),
      join(root, "examples/marketplace-listing-java/pom.xml"),
    );
    mkdirSync(join(root, "javascript"), { recursive: true });
    writeFileSync(join(root, "javascript/package.json"), JSON.stringify({ version: "2.3.4" }));
    assert.throws(() => syncVersions(root, true), /disagrees/);
    mkdirSync(join(root, "examples/media-library-rust"), { recursive: true });
    cpSync(
      join(source, "examples/media-library-rust/Cargo.lock"),
      join(root, "examples/media-library-rust/Cargo.lock"),
    );
    syncVersions(root);
    for (const [, [file, pattern]] of Object.entries(manifests)) {
      const result = readFileSync(join(root, file), "utf8");
      assert.equal(result.match(pattern)?.[0].includes("1.2.3"), true, file);
    }
    assert.match(
      readFileSync(join(root, "rust/Cargo.lock"), "utf8"),
      /name = "calmlens"\nversion = "1.2.3"/,
    );
    const gemLock = readFileSync(join(root, "examples/comment-thread-ruby/Gemfile.lock"), "utf8");
    assert.equal(gemLock.match(/^\s+calmlens \(1\.2\.3\)$/gm)?.length, 2);
    assert.doesNotMatch(gemLock, /calmlens \(0\./);
    assert.match(
      readFileSync(join(root, companions.java[0][0]), "utf8"),
      /<artifactId>calmlens-sdk<\/artifactId>\n {4}<version>1\.2\.3<\/version>/,
    );
    assert.match(
      readFileSync(join(root, companions.java[1][0]), "utf8"),
      /implementation\("com\.calmlens:calmlens-sdk:1\.2\.3"\)/,
    );
    assert.match(
      readFileSync(join(root, "examples/native-app-android/app/build.gradle.kts"), "utf8"),
      /implementation\("com\.calmlens:calmlens-android:1\.2\.3"\)/,
    );
    const plugin = readFileSync(join(root, "integrations/wordpress/calmlens.php"), "utf8");
    assert.match(plugin, /^ \* Version: +1\.2\.3$/m);
    assert.match(plugin, /^define\('CALMLENS_COMMENTS_VERSION', '1\.2\.3'\);$/m);
    assert.match(
      readFileSync(join(root, "integrations/wordpress/readme.txt"), "utf8"),
      /^Stable tag: 1\.2\.3$/m,
    );
    const xenforo = JSON.parse(
      readFileSync(join(root, "integrations/xenforo/addon/addon.json"), "utf8"),
    );
    assert.equal(xenforo.version_string, "1.2.3");
    assert.equal(xenforo.version_id, 1020370);
    assert.match(
      readFileSync(join(root, "integrations/xenforo/addon/Forum.php"), "utf8"),
      /public const VERSION = '1\.2\.3';/,
    );
    assert.equal(
      JSON.parse(readFileSync(join(root, "integrations/phpbb/extension/composer.json"), "utf8"))
        .version,
      "1.2.3",
    );
    assert.match(
      readFileSync(join(root, "integrations/phpbb/extension/forum.php"), "utf8"),
      /public const VERSION = '1\.2\.3';/,
    );
    assert.equal(
      JSON.parse(readFileSync(join(root, "integrations/flarum/extension/composer.json"), "utf8"))
        .version,
      "1.2.3",
    );
    assert.match(
      readFileSync(join(root, "integrations/flarum/extension/src/Forum.php"), "utf8"),
      /public const VERSION = '1\.2\.3';/,
    );
    const discourse = readFileSync(join(root, "integrations/discourse/plugin.rb"), "utf8");
    assert.match(discourse, /^# version: 1\.2\.3$/m);
    assert.match(discourse, /^gem "calmlens", "1\.2\.3"$/m);
    const reactNative = JSON.parse(readFileSync(join(root, "react-native/package.json"), "utf8"));
    assert.equal(reactNative.version, "1.2.3");
    assert.equal(reactNative.peerDependencies.expo, ">=57");
    const example = readFileSync(join(root, "examples/marketplace-listing-java/pom.xml"), "utf8");
    assert.match(example, /<calmlens\.sdk\.version>1\.2\.3<\/calmlens\.sdk\.version>/);
    assert.match(
      readFileSync(join(root, "java/pom.xml"), "utf8"),
      /<artifactId>gson<\/artifactId><version>2\.11\.0<\/version>/,
    );
    assert.match(
      readFileSync(join(root, "integrations/nodebb/library.js"), "utf8"),
      /^const VERSION = "2\.3\.4";$/m,
    );
    for (const name of ["strapi", "ghost", "sanity", "contentful", "cloudinary", "nodebb"])
      assert.equal(
        JSON.parse(readFileSync(join(root, "integrations", name, "package.json"), "utf8")).version,
        "2.3.4",
        name,
      );
    assert.match(
      readFileSync(join(root, "integrations/drupal/calmlens.info.yml"), "utf8"),
      /^version: '1\.2\.3'$/m,
    );
    syncVersions(root, true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("refuses missing manifest fields and non-stable release versions", () => {
  assert.throws(() => replaceVersion("", manifests.go[1], "1.0.0"), /Missing/);
  assert.throws(
    () => replaceVersion('const Version = "1.0.0"', manifests.go[1], "1.0.1-beta"),
    /Invalid/,
  );
});
