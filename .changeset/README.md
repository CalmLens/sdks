# SDK releases

Run `bun run changeset` for a user-visible SDK change, select the affected SDKs and
choose patch, minor or major. Before 1.0 any change may be a patch; from 1.0 follow semantic
versioning, a breaking change major and a new feature minor. `bun run release:check` and the Version SDKs PR refuse a bump smaller than
the public surface change since each SDK's previous release (`scripts/check-surface.mjs`).
JavaScript is `@calmlens/sdk`; native SDKs use
`@calmlens/sdk-<language>` as Changesets identifiers, not registry install names.

The release workflow maintains a Version SDKs PR. Review its versions, native manifests
and changelogs, then merge it. No publishing happens from that PR branch.

This public repo tags and publishes every SDK itself. Go is tagged and validated here
(release-go-sdk.yml). The JavaScript SDK is tagged `javascript/v<version>` once its release
commit's SDK Tests and SDK examples runs have passed, and release-npm.yml publishes one packed
build to npm with provenance as both `@calmlens/sdk` and `calmlens`, skipping a name that
already has the version. The `calmlens` CLI is tagged `cli-v<version>`, and release-cli.yml
publishes its standalone executables and Homebrew formula. Python, Ruby, Rust and Java
are tagged `<language>-sdk/v<version>` once the same checks have passed, and
release-python-sdk.yml, release-ruby-sdk.yml, release-rust-sdk.yml and release-java-sdk.yml
publish that tag's code to PyPI, RubyGems, crates.io and the CalmLens Maven repository
(`https://maven.calmlens.com`) from main's workflow, skipping a version the registry already has.
PyPI, RubyGems and crates.io trust those workflow files and their `pypi`, `rubygems` and
`crates-io` environments. Java's signing key is a secret of the `maven-central` environment;
the repository copies the signed files from the tag's GitHub release, so it needs no token. A failed publish remains visible in Actions;
correct code with a new changeset/version rather than moving a published tag.

Do not hand-edit the proxy package.json versions or release.json. The version command
updates the native manifests, Rust lockfile and example dependency together.

PHP uses `@calmlens/sdk-php` and synchronizes `php/src/Version.php`. Packagist
installs `calmlens/sdk` from this repository: the root `composer.json` describes the
package, `.gitattributes` keeps its archives to `php/src`, and `release-php.yml` tags
each release `v<version>`, which Packagist's GitHub hook picks up. Swift uses
`@calmlens/sdk-swift` and synchronizes `swift/Sources/CalmLens/Version.swift`; Swift Package
Manager installs it from the root `Package.swift` at the same `v<version>` tags, which
`release-php.yml` also makes for a release that lists Swift. `@calmlens/react-native` takes the
Java SDK's version, since it shows the views of `com.calmlens:calmlens-android` (it isn't a
workspace, so changesets for it name `@calmlens/sdk-java`), and
`release-java-sdk.yml` publishes it to npm with provenance after the Android library.
The Flutter package (`flutter/pubspec.yaml`) takes the same version, and changesets for it name
`@calmlens/sdk-java` too. `release-java-sdk.yml` starts `release-flutter.yml` on the release's tag, which
publishes it to pub.dev as `calmlens`.

pub.dev only takes automated releases of a package it has, so publish the first version by hand, from a
`java-sdk/v<version>` tag whose Android library is released: run `node scripts/prepare-flutter-package.mjs`,
then `flutter pub publish` in `flutter/`. Then, on the package's Admin tab on pub.dev, enable publishing
from GitHub Actions for `CalmLens/sdks` with the tag pattern `java-sdk/v{{version}}`, turn on
`workflow_dispatch` events, turn off `push` events and require the `pub-dev` environment. Create that
environment in this repository's settings, open only to `java-sdk/v*` tags.
