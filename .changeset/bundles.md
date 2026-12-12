---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

Bundles: CalmLens can moderate several pieces of content together and give them one decision, such as a post's text, images and video. `assets.createBundle` creates a bundle, uploads each of its parts and completes it, then returns the completed bundle. You can also do each step yourself:

1. Create an open bundle: `assets.create` with `type: "bundle"`.
2. Upload each part with `parentId` set to the bundle's ID.
3. Call `assets.completeBundle`.

To let a browser or app upload a part, sign an upload token with the bundle as its `parentId`.

Assets have a `bundle` field: the bundle's `status` (`open`, `completed` or `expired`) and when it expires, or null for other assets. The asset type `bundle` and the `bundle-expired` failure reason are new, and so are the `bundle/*` error codes.

Mocks match. They create bundles and add parts as the API does. They refuse what the API refuses, including:

- a completed bundle (`bundle/closed`) or an empty one (`bundle/empty`)
- a part with its own `externalId`, `overwrite`, `folderId` or `visibility`
- a 21st part
- a bundle inside a bundle

A completed bundle stays `processing` until the mock decides it, as with other queued uploads.
