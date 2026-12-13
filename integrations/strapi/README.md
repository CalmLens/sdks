# CalmLens for Strapi

A Strapi 5 plugin that moderates content with [CalmLens](https://calmlens.com) before it's published, applies reviewers' later decisions, and an upload provider that stores Media Library files in CalmLens. See the [Strapi guide](https://calmlens.com/docs/integrations/strapi) for setup.

- **Content types with Draft & Publish**: publishing sends the draft's text to CalmLens. Content your policy doesn't allow isn't published, and the editor sees why. A Content API request that creates or updates straight to published saves the entry as a draft when CalmLens holds it.
- **Content types without Draft & Publish** (such as comments posted through the Content API): content your policy doesn't allow is refused and not saved.
- **Later decisions**: when a reviewer blocks published content, the plugin unpublishes it; when a reviewer allows content the plugin held, it publishes it. A decision only applies while the entry still has the text CalmLens decided.
- **Media Library**: the `upload-provider` stores each upload in CalmLens, waits for its decision and refuses media your policy doesn't allow. The CDN serves the rest, and stops serving anything CalmLens blocks later.

## Development

```bash
bun install
bun run check   # TypeScript and Biome
bun test
bun run build   # dist/, as published
```

The plugin's logic runs without Strapi: `tests/FakeStrapi.ts` stands in for Strapi's document service and its middlewares, and the tests run the real CalmLens client against the in-memory API from `calmlens/testing`.

## Releases

The plugin is released with the JavaScript SDK and takes its version (`scripts/version-sdks.mjs`). [release-cms.yml](../../.github/workflows/release-cms.yml) attaches its npm package to the `cms/v<version>` GitHub release.
