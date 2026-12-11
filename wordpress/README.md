# CalmLens Comments for WordPress

A WordPress plugin that shows [CalmLens Comments](https://calmlens.com) in place of WordPress's comment area, signs WordPress users in to it, takes comment counts from it and imports existing comments. [readme.txt](readme.txt) is its WordPress.org description.

## Development

```bash
composer install
composer check   # PHP lint and PHPStan against the WordPress stubs
composer test    # PHPUnit
```

The plugin's logic (`CommenterToken`, `CommentCounts`, `Importer`, `ImportLine`, `Api`) runs without WordPress, and the tests cover it there. The classes that hook into WordPress (`Plugin`, `Admin`, `Cli`, `WordPressComments`) are checked by PHPStan, and `tests/FakeWordPress.php` stands in for the WordPress functions behind which posts show a thread and are imported.

`tests/fixtures/commenter-token.json` holds tokens the JS SDK's `signCommenterToken` signed for fixed inputs; the PHP signer must match them byte for byte. `tests/fixtures/commenter-token.ts` writes it from the CalmLens repository.

## Releases

The plugin is released with the PHP SDK and takes its version: `scripts/version-sdks.mjs` keeps the plugin header, `CALMLENS_COMMENTS_VERSION` and readme.txt's stable tag on it. When a release plan includes PHP, [release-wordpress.yml](../.github/workflows/release-wordpress.yml) tags `wordpress/v<version>` and attaches `calmlens-comments-<version>.zip` to that GitHub release. Build the same zip locally with:

```bash
node scripts/build-wordpress-plugin.mjs dist
```
