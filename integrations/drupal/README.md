# CalmLens for Drupal

A Drupal 11 module that moderates comments, content and media with [CalmLens](https://calmlens.com) and shows CalmLens Comments as a comment field display. See the [Drupal guide](https://calmlens.com/docs/integrations/drupal) for setup.

- **Comments**: a comment being published is sent to CalmLens first. One your policy doesn't allow waits in Drupal's unapproved comments queue.
- **Content types you choose**: publishing a node sends its title and text fields. Held content is saved unpublished, or, under a content moderation workflow, in the held state (`draft` by default) while the published revision stays as it was.
- **Media types you choose**: the media file is sent to CalmLens, and the media item is published once CalmLens allows it.
- **Later decisions**: a webhook at `/calmlens/webhook` applies reviewers' decisions and media decisions that arrive after the upload: content CalmLens blocks is unpublished (or moved to an unpublished state such as `archived`), and held content it allows is published. A decision only applies while the content still has the text or file CalmLens decided.
- **CalmLens Comments**: choose the CalmLens Comments display for a comment field to show its thread, with Drupal users signed in.

## Development

```bash
composer install
composer check   # PHP lint and PHPStan against Drupal core
composer test    # PHPUnit
```

`Moderation\Moderator` holds the logic and runs without Drupal; the tests run it against the PHP SDK's `MockServerClient`. `Moderation\EntityItem` adapts comments, nodes and media to it, and its tests use mocks of Drupal's entity and workflow interfaces.

## Releases

The module is released with the PHP SDK and takes its version (`scripts/version-sdks.mjs`). [release-drupal.yml](../../.github/workflows/release-drupal.yml) attaches `calmlens-drupal-<version>.zip` to the `drupal/v<version>` GitHub release.
