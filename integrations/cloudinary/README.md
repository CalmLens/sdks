# CalmLens for Cloudinary

Checks uploaded Cloudinary assets against your [CalmLens](https://calmlens.com) moderation policy and applies reviewers' later decisions. See the [Cloudinary guide](https://calmlens.com/docs/integrations/cloudinary) for setup.

- **Uploaded assets**: when Cloudinary sends an `upload` notification webhook, the service sends the asset URL to CalmLens. Assets your policy doesn't allow (or that are still processing) are marked `moderation_status: "rejected"`, tagged `calmlens_held`, and invalidated on the CDN. Allowed assets are marked `approved` if they were uploaded with `moderation: "manual"` or previously held.
- **Later decisions**: when a reviewer blocks an allowed asset in CalmLens, it's marked `rejected` and tagged `calmlens_held`; when a reviewer allows a held asset, it's marked `approved` and untagged. Decisions only apply while the Cloudinary asset is still at the version CalmLens checked.
- **Access restriction**: set `CALMLENS_RESTRICT_ACCESS=true` if you also want held assets switched to token-based `access_control` (and restored to `anonymous` on approval).

```bash
npx @calmlens/cloudinary   # serves on $PORT (8787)
```

In your Cloudinary Console under **Settings → Webhook Notifications**, add a notification URL pointing to `https://<where the service runs>/cloudinary/webhook`.

| Variable                                  | Meaning                                                                                  |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| `CLOUDINARY_URL`                          | `cloudinary://<API key>:<API secret>@<cloud name>` (replaces the three variables below). |
| `CLOUDINARY_CLOUD_NAME`                   | Your Cloudinary product environment cloud name.                                          |
| `CLOUDINARY_API_KEY`                      | Your Cloudinary API key.                                                                 |
| `CLOUDINARY_API_SECRET`                   | Your Cloudinary API secret.                                                              |
| `CLOUDINARY_WEBHOOK_SECRET`               | Optional dedicated notification signing secret; defaults to `CLOUDINARY_API_SECRET`.     |
| `CALMLENS_API_KEY`, `CALMLENS_PROJECT_ID` | Your CalmLens project's API key and ID.                                                  |
| `CALMLENS_WEBHOOK_SECRET`                 | The signing secret of the CalmLens webhook connector, for later decisions.               |
| `CALMLENS_AGE_RESTRICTED`                 | `hold` (default) or `show` age-restricted content.                                       |
| `CALMLENS_ON_ERROR`                       | `hold` (default) or `show` content when CalmLens can't be reached.                       |
| `CALMLENS_RESOURCE_TYPES`                 | Comma-separated resource types to moderate (`image,video` by default; `raw` optional).   |
| `CALMLENS_HELD_TAG`                       | Tag added to held assets (`calmlens_held` by default).                                   |
| `CALMLENS_RESTRICT_ACCESS`                | `true` to also set token-based `access_control` on hold and `anonymous` on release.      |

Point a CalmLens webhook connector at `https://<where the service runs>/calmlens/webhook` so reviewers' decisions are applied. The package also exports `createHandler`, a fetch handler for platforms with their own server.

## Development

```bash
bun install
bun run check   # TypeScript and Biome
bun test
bun run build   # dist/, as published
```

## Releases

The integration is released with the JavaScript SDK and takes its version (`scripts/version-sdks.mjs`). [release-cms.yml](../../.github/workflows/release-cms.yml) attaches its npm package to the `cms/v<version>` GitHub release.
