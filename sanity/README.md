# CalmLens for Sanity

Moderates published Sanity documents with [CalmLens](https://calmlens.com). It has two parts: a small service that receives a Sanity webhook when documents are published, and a Studio plugin that shows editors which documents CalmLens is holding. The CalmLens API key stays in the service; the Studio never has it. See the [Sanity guide](https://calmlens.com/docs/integrations/sanity) for setup.

- **Documents**: when a document is published, its text (strings and Portable Text) and images go to CalmLens. A document with anything your policy doesn't allow is unpublished in one transaction: its content stays as the draft (or an editor's newer draft is kept), and a private `calmlens.hold.<document ID>` record notes the hold.
- **Later decisions**: a published document CalmLens later blocks is unpublished; a held draft is published again, and the hold cleared, once CalmLens allows everything in it.
- **Studio**: `calmLens()` adds a "Held by CalmLens" badge to held documents.

## Service

```bash
npx @calmlens/sanity   # serves on $PORT (8787)
```

In Sanity Manage, under API → Webhooks, create a webhook:

- URL: `https://<where the service runs>/sanity/webhook`, method POST.
- Trigger on create and update; leave drafts and versions off.
- Filter: the document types to moderate, such as `_type in ["post", "comment"]`.
- Projection: `{_id}`.
- Secret: a random string, also set as `SANITY_WEBHOOK_SECRET`.

| Variable                                  | Meaning                                                                       |
| ----------------------------------------- | ----------------------------------------------------------------------------- |
| `SANITY_PROJECT_ID`, `SANITY_DATASET`     | The project and dataset.                                                      |
| `SANITY_TOKEN`                            | An API token with Editor rights, to unpublish and publish documents.          |
| `SANITY_WEBHOOK_SECRET`                   | The Sanity webhook's secret.                                                  |
| `CALMLENS_API_KEY`, `CALMLENS_PROJECT_ID` | Your CalmLens project's API key and ID.                                       |
| `CALMLENS_WEBHOOK_SECRET`                 | The signing secret of the CalmLens webhook connector, for later decisions.    |
| `CALMLENS_AGE_RESTRICTED`                 | `hold` (default) or `show` age-restricted content.                            |
| `CALMLENS_ON_ERROR`                       | `hold` (default) or `show` content when CalmLens can't be reached.            |
| `CALMLENS_MODERATE_IMAGES`                | `false` to moderate text only.                                                |
| `CALMLENS_FIELDS`                         | Comma-separated top-level fields to read; by default every field is read.     |

Point a CalmLens webhook connector at `https://<where the service runs>/calmlens/webhook` so reviewers' decisions are applied. The package also exports `createHandler`, a fetch handler for platforms with their own server.

## Studio plugin

```ts
// sanity.config.ts
import { calmLens } from "@calmlens/sanity/studio";

export default defineConfig({
  // …
  plugins: [calmLens()],
});
```

## Development

```bash
bun install
bun run check   # TypeScript and Biome
bun test
bun run build
```

The tests run against an in-memory Content Lake (`tests/FakeSanity.ts`) and the in-memory CalmLens API from `calmlens/testing`.

## Releases

The package is released with the JavaScript SDK and takes its version (`scripts/version-sdks.mjs`). [release-cms.yml](../.github/workflows/release-cms.yml) attaches its npm package to the `cms/v<version>` GitHub release.
