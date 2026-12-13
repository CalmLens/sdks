# CalmLens for XenForo

A XenForo 2.3 add-on (`CalmLens/Moderation`) that checks new threads, replies and edits, and their
image attachments, against a CalmLens project's moderation policy. Posts the policy blocks are saved
into XenForo's approval queue; later CalmLens decisions arrive by webhook and approve or hold the
post; moderators' approvals and deletions of held posts are recorded in CalmLens. The guide is at
https://calmlens.com/docs/integrations/xenforo.

The add-on is thin XenForo glue (`addon/`) over the logic the PHP forum add-ons share
([`forum-php`](../forum-php)): checking posts, storing their parts, applying decisions and recording
reviews, tested there with an in-memory forum.

## Development

```sh
composer install
composer check   # php -l of the add-on and tests
composer test    # PHPUnit: the add-on's data files and helpers
```

XenForo itself isn't open source, so these tests don't load it: they check that the add-on's
`_data` files register every option, route, job and class extension its code uses. Install a
built zip on a XenForo 2.3 board to try it end to end.

## Releases

The add-on is released with the PHP SDK and takes its version: `scripts/version-sdks.mjs` keeps
`addon.json`'s `version_string` and `version_id` and `Forum::VERSION` on it.
`release-forum-plugins.yml` tags `xenforo/v<version>` and attaches `calmlens-xenforo-<version>.zip`,
which `node scripts/build-forum-plugin.mjs xenforo <directory>` builds: the add-on in
`upload/src/addons/CalmLens/Moderation/` with its Composer packages (the SDK and forum-php) in
`vendor/`, ready to upload and install from the admin control panel.
