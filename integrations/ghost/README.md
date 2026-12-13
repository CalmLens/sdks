# CalmLens for Ghost

Ghost has no plugin system, so this is a small service that works with Ghost through a custom integration: Ghost's webhooks tell it when posts and pages are published, and its Admin API key lets it take them down. See the [Ghost guide](https://calmlens.com/docs/integrations/ghost) for setup.

- **Posts and pages**: when one is published or edited while published, its title, excerpt, body and images go to CalmLens. One with anything your policy doesn't allow goes back to draft with the internal tag `#calmlens-held`.
- **Later decisions**: a published post CalmLens later blocks goes back to draft; a held post is published again, and loses the tag, once CalmLens allows everything in it.
- **CalmLens Comments**: `theme/partials/calmlens-comments.hbs` shows CalmLens Comments in place of Ghost's comments, and the service signs Ghost members in to them.

```bash
npx @calmlens/ghost setup https://calmlens-ghost.example.com   # creates the Ghost webhooks
npx @calmlens/ghost                                             # serves on $PORT (8787)
```

| Variable                                  | Meaning                                                                    |
| ----------------------------------------- | -------------------------------------------------------------------------- |
| `GHOST_ADMIN_URL`                         | Your Ghost admin URL, such as `https://example.ghost.io`.                  |
| `GHOST_ADMIN_API_KEY`                     | The custom integration's Admin API key.                                    |
| `GHOST_WEBHOOK_SECRET`                    | A random secret the Ghost webhooks are signed with.                        |
| `GHOST_SITE_URL`                          | The site's public URL, when it differs from the admin URL.                 |
| `CALMLENS_API_KEY`, `CALMLENS_PROJECT_ID` | Your CalmLens project's API key and ID.                                    |
| `CALMLENS_WEBHOOK_SECRET`                 | The signing secret of the CalmLens webhook connector, for later decisions. |
| `CALMLENS_COMMENTS_ENABLED`               | Set to `true` to sign members into comments.                               |
| `CALMLENS_AGE_RESTRICTED`                 | `hold` (default) or `show` age-restricted content.                         |
| `CALMLENS_ON_ERROR`                       | `hold` (default) or `show` content when CalmLens can't be reached.         |
| `CALMLENS_MODERATE_IMAGES`                | `false` to moderate text only.                                             |

The package also exports `createHandler`, a fetch handler for platforms with their own server, such as Cloudflare Workers.

## Development

```bash
bun install
bun run check   # TypeScript and Biome
bun test
bun run build
```

The tests run against an in-memory Ghost Admin API (`tests/FakeGhost.ts`) and the in-memory CalmLens API from `calmlens/testing`.

## Releases

The package is released with the JavaScript SDK and takes its version (`scripts/version-sdks.mjs`). [release-cms.yml](../../.github/workflows/release-cms.yml) attaches its npm package to the `cms/v<version>` GitHub release.
