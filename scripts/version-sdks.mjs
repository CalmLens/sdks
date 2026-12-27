import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertSurfaces } from "./check-surface.mjs";

export const languages = [
  "javascript",
  "python",
  "ruby",
  "rust",
  "java",
  "go",
  "php",
  "swift",
  "react-native",
];
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const manifests = {
  php: ["php/src/Version.php", /^(\s*public const VERSION = ')[^']+(';)/m],
  python: ["python/pyproject.toml", /^(version\s*=\s*")[^"]+("\s*)$/m],
  ruby: ["ruby/lib/calmlens/version.rb", /^(\s*VERSION\s*=\s*['"])[^'"]+(['"])/m],
  rust: ["rust/Cargo.toml", /^(version\s*=\s*")[^"]+("\s*)$/m],
  java: ["java/pom.xml", /(<artifactId>calmlens-sdk<\/artifactId><version>)[^<]+(<\/version>)/],
  go: ["go/version.go", /^(const Version = ")[^"]+(")/m],
  swift: ["swift/Sources/CalmLens/Version.swift", /^(public let calmLensVersion = ")[^"]+(")/m],
};
const cargoLock = /(\[\[package\]\]\nname = "calmlens"\nversion = ")[^"]+(")/;
/**
 * Other files that name each SDK's release. Each one with a message must already agree with the
 * SDK version before versioning, and `--check` reports the message when it does not.
 */
export const companions = {
  // The CMS/media integrations (integrations/{strapi,ghost,sanity,contentful,cloudinary}) are released with the
  // JavaScript SDK, as npm package tarballs on a `cms/v<version>` GitHub release (release-cms.yml).
  javascript: [
    ...["strapi", "ghost", "sanity", "contentful", "cloudinary"].map((name) => [
      `integrations/${name}/package.json`,
      /^( {2}"version": ")[^"]+(")/m,
      `The ${name} integration's version disagrees with the JavaScript SDK version`,
    ]),
    // The NodeBB plugin (integrations/nodebb/) is released with the JavaScript SDK (release-forum-plugins.yml).
    [
      "integrations/nodebb/package.json",
      /^( {2}"version": ")[^"]+(")/m,
      "The NodeBB plugin's version disagrees with the JavaScript SDK version",
    ],
    [
      "integrations/nodebb/library.js",
      /^(const VERSION = ")[^"]+(";)/m,
      "The NodeBB plugin's version constant disagrees with the JavaScript SDK version",
    ],
  ],
  // The WordPress plugin (integrations/wordpress/) is released with the PHP SDK, as a zip on its own
  // `wordpress/v<version>` GitHub release (release-wordpress.yml).
  php: [
    // The XenForo add-on (integrations/xenforo/) is released with the PHP SDK (release-forum-plugins.yml).
    [
      "integrations/xenforo/addon/addon.json",
      /^( {4}"version_string": ")[^"]+(")/m,
      "The XenForo add-on's version disagrees with the PHP SDK version",
    ],
    [
      "integrations/xenforo/addon/addon.json",
      /^( {4}"version_id": )\d+(,)/m,
      "The XenForo add-on's version ID disagrees with the PHP SDK version",
      xenforoVersionId,
    ],
    [
      "integrations/xenforo/addon/Forum.php",
      /^( {4}public const VERSION = ')[^']+(';)/m,
      "The XenForo add-on's version constant disagrees with the PHP SDK version",
    ],
    // The phpBB extension (integrations/phpbb/) is released with the PHP SDK (release-forum-plugins.yml).
    [
      "integrations/phpbb/extension/composer.json",
      /^( {2}"version": ")[^"]+(")/m,
      "The phpBB extension's version disagrees with the PHP SDK version",
    ],
    [
      "integrations/phpbb/extension/forum.php",
      /^( {4}public const VERSION = ')[^']+(';)/m,
      "The phpBB extension's version constant disagrees with the PHP SDK version",
    ],
    // The Flarum extension (integrations/flarum/) is released with the PHP SDK (release-forum-plugins.yml).
    [
      "integrations/flarum/extension/composer.json",
      /^( {2}"version": ")[^"]+(")/m,
      "The Flarum extension's version disagrees with the PHP SDK version",
    ],
    [
      "integrations/flarum/extension/src/Forum.php",
      /^( {4}public const VERSION = ')[^']+(';)/m,
      "The Flarum extension's version constant disagrees with the PHP SDK version",
    ],
    [
      "integrations/wordpress/calmlens.php",
      /^( \* Version:\s+)\S+()$/m,
      "The WordPress plugin's header disagrees with the PHP SDK version",
    ],
    [
      "integrations/wordpress/calmlens.php",
      /^(define\('CALMLENS_COMMENTS_VERSION', ')[^']+('\);)$/m,
      "The WordPress plugin's version constant disagrees with the PHP SDK version",
    ],
    [
      "integrations/wordpress/readme.txt",
      /^(Stable tag:\s+)\S+()$/m,
      "The WordPress plugin's readme.txt stable tag disagrees with the PHP SDK version",
    ],
    // The Drupal module (integrations/drupal/) is released with the PHP SDK, as a zip on its own
    // `drupal/v<version>` GitHub release (release-drupal.yml).
    [
      "integrations/drupal/calmlens.info.yml",
      /^(version: ')[^']+(')$/m,
      "The Drupal module's version disagrees with the PHP SDK version",
    ],
  ],
  rust: [
    ["rust/Cargo.lock", cargoLock, "Rust lockfile version disagrees with manifest"],
    [
      "examples/media-library-rust/Cargo.lock",
      cargoLock,
      "Rust lockfile version disagrees with manifest",
    ],
  ],
  ruby: [
    [
      "examples/comment-thread-ruby/Gemfile.lock",
      /^(\s+calmlens \()[^)]+(\))$/gm,
      "Ruby lockfile version disagrees with gem",
    ],
    // The Discourse plugin (integrations/discourse/) is released with the Ruby SDK and pins the gem
    // of the same release (release-forum-plugins.yml).
    [
      "integrations/discourse/plugin.rb",
      /^(# version: )\S+()$/m,
      "The Discourse plugin's version disagrees with the Ruby SDK version",
    ],
    [
      "integrations/discourse/plugin.rb",
      /^(gem "calmlens", ")[^"]+(")$/m,
      "The Discourse plugin's calmlens gem pin disagrees with the Ruby SDK version",
    ],
  ],
  java: [
    [
      "java/README.md",
      /(<artifactId>calmlens-sdk<\/artifactId>\n\s*<version>)[^<]+(<\/version>)/,
      "The Java README's install snippet disagrees with the SDK version",
    ],
    [
      "java/README.md",
      /(implementation\("com\.calmlens:calmlens-sdk:)[^"]+("\))/,
      "The Java README's Gradle snippet disagrees with the SDK version",
    ],
    [
      "examples/marketplace-listing-java/pom.xml",
      /(<calmlens\.sdk\.version>)[^<]+(<\/calmlens\.sdk\.version>)/,
      "The Java example's default dependency disagrees with the SDK version",
    ],
    [
      "examples/native-app-android/app/build.gradle.kts",
      /(implementation\("com\.calmlens:calmlens-android:)[^"]+("\))/,
      "The Android example's dependency disagrees with the SDK version",
    ],
    // The React Native package isn't a workspace (it would bring Expo into every install): it takes
    // the Java SDK's version, since its Android views are com.calmlens:calmlens-android of that release.
    [
      "react-native/package.json",
      /^( {2}"version": ")[^"]+(")/m,
      "The React Native package's version disagrees with the Android SDK it uses",
    ],
    // The Flutter package shows the same views.
    [
      "flutter/pubspec.yaml",
      /^(version: )\S+()$/m,
      "The Flutter package's version disagrees with the Android SDK it uses",
    ],
  ],
};
/** Every file the version synchronization reads or rewrites, besides each SDK's package.json. */
export const versionedFiles = [
  ...Object.values(manifests).map(([file]) => file),
  ...Object.values(companions)
    .flat()
    .map(([file]) => file),
];
/**
 * Writes the version into the field the pattern's two groups surround; `format`, when given, turns
 * it into the field's own form, such as XenForo's numeric version ID.
 */
export function replaceVersion(source, pattern, version, format = (value) => value) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Invalid stable version: ${version}`);
  if (!pattern.test(source)) throw new Error("Missing SDK version field");
  return source.replace(pattern, (_, before, after) => `${before}${format(version)}${after}`);
}

/** XenForo's version ID for a stable release: `aabbccde`, with 7 for stable and 0 for its patch level. */
export function xenforoVersionId(version) {
  const [major, minor, patch] = version.split(".").map(Number);
  return String(major * 1000000 + minor * 10000 + patch * 100 + 70);
}
export function syncVersions(directory, check = false) {
  for (const [language, [file, pattern]] of Object.entries(manifests)) {
    const { version } = JSON.parse(readFileSync(resolve(directory, language, "package.json")));
    const path = resolve(directory, file);
    const source = readFileSync(path, "utf8");
    const updated = replaceVersion(source, pattern, version);
    if (check && updated !== source)
      throw new Error(`${file} disagrees with Changesets version ${version}`);
    if (!check) writeFileSync(path, updated);
    for (const [companion, companionPattern, disagreement, format] of companions[language] ?? []) {
      if (check && !disagreement) continue;
      const companionPath = resolve(directory, companion);
      const contents = readFileSync(companionPath, "utf8");
      const next = replaceVersion(contents, companionPattern, version, format);
      if (check && contents !== next) throw new Error(disagreement);
      if (!check) writeFileSync(companionPath, next);
    }
  }
  // JavaScript's package.json, which Changesets versions, is its only manifest: just its
  // companions follow it.
  const { version: javascript } = JSON.parse(
    readFileSync(resolve(directory, "javascript", "package.json")),
  );
  for (const [companion, pattern, disagreement] of companions.javascript) {
    const path = resolve(directory, companion);
    const contents = readFileSync(path, "utf8");
    const next = replaceVersion(contents, pattern, javascript);
    if (check && contents !== next) throw new Error(disagreement);
    if (!check) writeFileSync(path, next);
  }
}
const versions = () =>
  Object.fromEntries(
    languages.map((language) => [
      language,
      JSON.parse(readFileSync(resolve(root, language, "package.json"))).version,
    ]),
  );
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes("--check");
  if (check) {
    syncVersions(root, true);
    assertSurfaces(root);
  } else {
    syncVersions(root, true);
    const before = versions();
    execFileSync("bun", ["x", "--no-install", "changeset", "version"], {
      cwd: root,
      stdio: "inherit",
    });
    syncVersions(root);
    // Refuse a Version SDKs PR whose bump is too small for the public surface changes.
    assertSurfaces(root);
    // Changesets writes its changelogs in a layout the repository's formatter rejects.
    const changelogs = languages
      .map((language) => resolve(root, language, "CHANGELOG.md"))
      .filter((changelog) => existsSync(changelog));
    if (changelogs.length)
      execFileSync("bun", ["x", "--no-install", "biome", "format", "--write", ...changelogs], {
        cwd: root,
        stdio: "inherit",
      });
    const releases = Object.entries(versions())
      .filter(([language, version]) => before[language] !== version)
      .map(([sdk, version]) => ({ sdk, version }));
    if (releases.length)
      writeFileSync(
        resolve(root, ".changeset/release.json"),
        `${JSON.stringify({ releases }, null, 2)}\n`,
      );
    execFileSync("bun", ["install", "--lockfile-only", "--ignore-scripts"], {
      cwd: root,
      stdio: "inherit",
    });
  }
}
