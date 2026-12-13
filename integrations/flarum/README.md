# CalmLens for Flarum

A Flarum 2.0 extension (`calmlens/flarum-moderation`) that checks new discussions, replies and
edited posts against a CalmLens project's moderation policy. Posts the policy blocks are saved
unapproved with a `calmlens` flag, so they wait in Flarum's approval queue (the approval and flags
extensions); later CalmLens decisions arrive by webhook and approve or hold the post; moderators'
approvals, and hiding or deleting held posts, are recorded in CalmLens. The guide is at
https://calmlens.com/docs/integrations/flarum.

The extension (`extension/`) is Flarum glue over the logic the PHP forum add-ons share
([`forum-php`](../forum-php)), which is tested there with an in-memory forum. Its admin settings
page is `extension/js` (Flarum's webpack config).

## Development

```sh
composer install                        # the bundled packages and the development tools
composer check                          # php -l of the extension and tests
composer test                           # PHPUnit: the extension's helpers and its files agreeing
(cd extension/js && npm ci && npm run build)  # the admin bundle, js/dist/admin.js
```

## Packages beside Flarum's own

Flarum 2.0 requires version 1 of the PSR HTTP message interfaces; the SDK needs version 2. The
release build (`node scripts/build-forum-plugin.mjs flarum <directory>`) installs the SDK and its
packages into the extension's `vendor/` and moves every namespace but `CalmLens` under
`CalmLensVendor\` with PHP-Scoper (`scoper.inc.php`). The released `composer.json` requires only
Flarum and loads that `vendor/autoload.php` through `autoload.files`. The extension sends requests
with the bundled Guzzle (`Forum::httpClient`).

## Releases

The extension is released with the PHP SDK and takes its version: `scripts/version-sdks.mjs` keeps
`extension/composer.json`'s version and `Forum::VERSION` on it. `release-forum-plugins.yml` tags
`flarum/v<version>` and attaches `calmlens-flarum-<version>.zip`, a Composer package a forum installs
from an artifact repository.
