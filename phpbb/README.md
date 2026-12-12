# CalmLens for phpBB

A phpBB 3.3 extension (`calmlens/moderation`) that checks new topics, replies and edits, and their
image attachments, against a CalmLens project's moderation policy. Posts the policy blocks are saved
unapproved into the moderation queue; later CalmLens decisions arrive by webhook and approve or hold
the post; moderators' approvals and disapprovals of held posts are recorded in CalmLens. The guide is
at https://calmlens.com/docs/integrations/phpbb.

The extension (`extension/`) is phpBB glue over the logic the PHP forum add-ons share
([`forum-php`](../forum-php)), which is tested there with an in-memory forum.

## Development

```sh
composer install
composer check   # php -l of the extension and tests
composer test    # PHPUnit: the extension's helpers and its files agreeing with each other
```

## Packages beside phpBB's own

phpBB 3.3 ships Guzzle 6 and version 1 of the PSR HTTP message interfaces, older than the SDK needs.
The release build (`node scripts/build-forum-plugin.mjs phpbb <directory>`) installs the extension's
packages and moves every namespace but `CalmLens` under `CalmLensVendor\` with PHP-Scoper
(`scoper.inc.php`), so both sets load side by side. The extension sends requests with the bundled
Guzzle 7 (`forum::http_client`). The build uses PHP-Scoper from this folder's `composer install`.

## Releases

The extension is released with the PHP SDK and takes its version: `scripts/version-sdks.mjs` keeps
`extension/composer.json`'s version and `forum::VERSION` on it. `release-forum-plugins.yml` tags
`phpbb/v<version>` and attaches `calmlens-phpbb-<version>.zip`, which holds `calmlens/moderation/`
ready to extract into a board's `ext/` folder.
