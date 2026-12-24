# CalmLens Comments for WordPress

A WordPress plugin that shows [CalmLens Comments](https://calmlens.com) in place of WordPress's comment area, signs WordPress users in to it, takes comment counts from it and imports existing comments. [readme.txt](readme.txt) is its WordPress.org description.

## Development

```bash
composer install
composer check   # PHP lint and PHPStan against the WordPress stubs
composer test    # PHPUnit
```

The plugin's logic (`ClientToken`, `CommentCounts`, `Importer`, `ImportLine`, `Api`) runs without WordPress, and the tests cover it there. The classes that hook into WordPress (`Plugin`, `Reviews`, `ReviewRequests`, `Admin`, `Cli`, `WordPressComments`) are checked by PHPStan, and `tests/FakeWordPress.php` and `tests/FakeWooCommerce.php` stand in for the WordPress functions behind which posts show a thread and are imported.

`tests/fixtures/client-token.json` holds tokens the TypeScript `signClientToken` signed for fixed inputs; the PHP signer must match them byte for byte. `tests/fixtures/client-token.ts` writes it from the CalmLens repository.

## Releases

The plugin is released with the PHP SDK and takes its version: `scripts/version-sdks.mjs` keeps the plugin header, `CALMLENS_COMMENTS_VERSION` and readme.txt's stable tag on it. When a release plan includes PHP, [release-wordpress.yml](../../.github/workflows/release-wordpress.yml) tags `wordpress/v<version>` and attaches `calmlens-comments-<version>.zip` to that GitHub release. Build the same zip locally with:

```bash
node scripts/build-wordpress-plugin.mjs dist
```

## WordPress.org

[.wordpress-org](.wordpress-org) holds the directory listing's icon, banners and screenshots. They go in the `assets` folder of the plugin's WordPress.org SVN repository, never in the zip; `screenshot-N.png` goes with line N of readme.txt's Screenshots section.

Before submitting or updating, install the built zip on a clean WordPress and run [Plugin Check](https://wordpress.org/plugins/plugin-check/) on it:

```bash
wp plugin check calmlens-comments
```

The first submission is the zip, uploaded at https://wordpress.org/plugins/developers/add/ by the WordPress.org account named in readme.txt's `Contributors`. Once it is approved, publish each version with SVN from this directory, with `<zip>` as the built zip's absolute path:

```bash
svn checkout https://plugins.svn.wordpress.org/calmlens-comments /tmp/calmlens-comments-svn
unzip -q <zip> -d /tmp/calmlens-comments-build
rsync -a --delete /tmp/calmlens-comments-build/calmlens-comments/ /tmp/calmlens-comments-svn/trunk/
rsync -a --delete .wordpress-org/ /tmp/calmlens-comments-svn/assets/
cd /tmp/calmlens-comments-svn
svn add --force trunk assets
svn status   # `svn delete` any file marked "!"
svn copy trunk tags/<version>
svn commit -m "Release <version>"
```
