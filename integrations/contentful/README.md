# CalmLens for Contentful

Moderates published Contentful entries and assets with [CalmLens](https://calmlens.com). It is a small service that receives Contentful's webhook when entries and assets are published and uses the Content Management API to take down what your policy doesn't allow. See the [Contentful guide](https://calmlens.com/docs/integrations/contentful) for setup.

- **Entries and assets**: when one is published, the text of its fields in every locale (including Rich Text) and an asset's image or video go to CalmLens. One with anything your policy doesn't allow is unpublished, keeping its content as a draft, and gets the private tag `calmlensHeld`, so editors can filter for held content.
- **Later decisions**: a published entry or asset CalmLens later blocks is unpublished and tagged; a held one is published again, and loses the tag, once CalmLens allows everything in it.

```bash
npx @calmlens/contentful   # serves on $PORT (8787)
```

In the Contentful web app:

1. Under Settings → Webhooks, add a webhook to `https://<where the service runs>/contentful/webhook` for the Entry and Asset **Publish** events, filtered to your environment.
2. In the webhook settings, turn on request verification and copy the signing secret into `CONTENTFUL_SIGNING_SECRET`.
3. Create a content management token for a user who can publish, for `CONTENTFUL_MANAGEMENT_TOKEN`.

| Variable                                  | Meaning                                                                    |
| ----------------------------------------- | -------------------------------------------------------------------------- |
| `CONTENTFUL_SPACE_ID`                     | The space.                                                                 |
| `CONTENTFUL_ENVIRONMENT_ID`               | The environment; `master` by default.                                      |
| `CONTENTFUL_MANAGEMENT_TOKEN`             | A Content Management API token that can publish and unpublish.             |
| `CONTENTFUL_SIGNING_SECRET`               | The space's webhook signing secret.                                        |
| `CALMLENS_API_KEY`, `CALMLENS_PROJECT_ID` | Your CalmLens project's API key and ID.                                    |
| `CALMLENS_WEBHOOK_SECRET`                 | The signing secret of the CalmLens webhook connector, for later decisions. |
| `CALMLENS_AGE_RESTRICTED`                 | `hold` (default) or `show` age-restricted content.                         |
| `CALMLENS_ON_ERROR`                       | `hold` (default) or `show` content when CalmLens can't be reached.         |
| `CALMLENS_MODERATE_FILES`                 | `false` to moderate text only.                                             |
| `CALMLENS_FIELDS`                         | Comma-separated field IDs to read; by default every field is read.         |

Point a CalmLens webhook connector at `https://<where the service runs>/calmlens/webhook` so reviewers' decisions are applied. The package also exports `createHandler`, a fetch handler for platforms with their own server.

## Development

```bash
bun install
bun run check   # TypeScript and Biome
bun test
bun run build
```

The tests run against an in-memory Content Management API (`tests/FakeContentful.ts`) and the in-memory CalmLens API from `calmlens/testing`.

## Releases

The package is released with the JavaScript SDK and takes its version (`scripts/version-sdks.mjs`). [release-cms.yml](../../.github/workflows/release-cms.yml) attaches its npm package to the `cms/v<version>` GitHub release.
