# @calmlens/sdk-ruby

## 0.81.0

### Minor Changes

- ea6538c: Policy rules and category actions take `review`, which also sends matching content to the human review queue, whatever the action does with it meanwhile. A category's result has `review` when it did, and such a review's reason is `policy`.

## 0.80.3

No changes in this release.

## 0.80.2

No changes in this release.

## 0.80.1

No changes in this release.

## 0.80.0

No changes in this release.

## 0.79.2

No changes in this release.

## 0.79.1

No changes in this release.

## 0.79.0

### Minor Changes

- 0363f08: Lenses take `renderOnUpload`, which renders each image through the lens as soon as it is uploaded and allowed, so the CDN has it ready. The `calmlens` CLI's configuration file takes it too.

## 0.78.0

### Minor Changes

- cf95a72: Uploads take `context.description`, which says what the content is, who made it and where it appears, with or without earlier posts in `context.items`.
- 3e4aa93: Uploads take `processingOptions.detectRepeats`, which counts an upload towards the project's repeated content signal. Uploads no longer count unless they set it, so saving the same page again never marks its author. Posts in CalmLens Discussions still count.
- 90b60d8: Sign client tokens with `update`, `delete` and `read.includeUnavailable`, and the web media picker lets their holder rename files, change alt text, delete files, and see ones still being checked. It also adds files when the token has `upload`, and crops images with its `crop` option.

## 0.77.0

### Minor Changes

- 3ee87df: Metadata fields can have the type `select`, which takes only the values you list in `allowedValues`. Set the list when you create a field, or replace it with an update; `calmlens apply` and the offline mocks follow it too.
- 6156722: Sign client tokens with `skipHumanCheck` in your automated tests, and uploads with the token and posts by the author it signs in skip the project's human check, which stays on for everyone else. Never set it on tokens for real visitors.

## 0.76.0

### Minor Changes

- 00f8ee0: Shared pages replace share links: `sharedPages` takes over from `shareLinks`, which is removed. A page shows up to 12 sections of folders or chosen assets (`sections`), collects files from visitors (`collect`), or both. It can have a readable address (`slug`), a cover image (`coverAssetId`) and a list of who may open it (`allowedEmails`), with `allowAccessRequests` letting anyone else ask. Custom domains take `sharedPages` to serve the project's pages on your own domain.

## 0.75.0

### Minor Changes

- d0863bf: The server SDKs send a large file's parts several at once, each with a checksum, and a retry with the same idempotency key sends only the parts that are missing. Send your own SHA-256 checksum with an upload, or with a whole multipart file, to have the content checked when it arrives, and use the parallel parts option to send parts yourself in any order. `upload.expiresAt` says when an unfinished upload closes. Upload tokens can now set the asset's name, visibility, processing options, moderation policy, metadata and tags, and limit the file's size and types.

  Moderate an upload with a policy of your choice by passing `policyId`, which overrides the uploader's and the project's policy, and read it from the asset's `policyId`.
- da5ce36: Upload with `returnExisting` to get the asset an `externalId` already has instead of an error, and move an asset to a folder by its path with `folder`.

## 0.74.0

No changes in this release.

## 0.73.0

No changes in this release.

## 0.72.0

### Minor Changes

- 3dd14e8: Asset URLs, signed or not, take a named lens with the `hls` and `dash` resources, for a video's adaptive stream as that lens shows it. The first play of each video and lens prepares the stream, billed once as stream encoding, where streaming is on.

## 0.71.0

No changes in this release.

## 0.70.0

No changes in this release.

## 0.69.0

No changes in this release.

## 0.68.0

No changes in this release.

## 0.67.0

No changes in this release.

## 0.66.0

### Minor Changes

- ba26c07: Private threads: conversations that only the authors you list can read and post in.
  - `threads.create` takes `visibility: "private"` and `members`, and `threads.update` replaces the members.
  - `threads.delete` deletes a thread with its posts and their uploads.
  - Posts in a private thread can carry audio, such as voice messages.
  - Author tokens can say that the reader's age is confirmed, which lets confirmed adults send and open age-restricted messages in private threads.

## 0.65.0

No changes in this release.

## 0.64.0

### Minor Changes

- 0c717b7: `ai-safety` (AI Safety) is a new moderation category, for text that tries to take control of an AI that reads it, with qualifiers for hidden instructions, visible ones and content that only discusses these attacks. You can leave it out of a policy's settings, which allows it. The offline mocks and test inputs know it too.
- 0c717b7: `dating-app` (Dating) is a new built-in policy preset, for dating apps whose members are all adults. The offline mocks know it too. The new `personal-information-unstated-contact` qualifier marks contact details that don't say whose they are, which Dating limits.
- 3729049: Share links take `excludeAiSafetyFlagged`, which leaves files flagged for the `ai-safety` category off the page. Turn it on when an AI will read the page. The offline mocks keep the setting too.

## 0.63.0

### Minor Changes

- 7880f53: Record a decision on a post with `posts.decide`, as `assets.decide` does for an asset, and say why with a `reason` such as `fake` or `off-topic`. A removed post has the reason, categories and note in `removal`. `posts.update` no longer takes `status`: call `posts.decide` to take a post down or bring it back.

  Policies can hide strong swear words with profanity's `mask` setting. `content.maskedText`, `maskedBody` and `maskedTitle` are the text to show other people, beside the original. The comments and reviews widgets show the hidden words only to the author.
- a6ef9eb: Uploads and uploaders can require a number of faces with `faceDetection.require`, such as exactly one in a profile picture. The face detection result says whether an image meets it (`requirement`, `unmetReason`), an image that doesn't isn't delivered and sends `asset.requirement-not-met`, and the upload widgets ask for a different picture. The offline mocks apply the rule too.
- fb62d97: Image transforms take `aspectRatio`, `padFill` and a gravity point's `zoom`, and text overlays take `maxWidth`. Videos and audio take `playback`, `captions`, `audioBitrate` and `normalizeAudio`, and the `mp3` and `m4a` formats. The offline mocks read `aspectRatio`, `pages` and overlay text as text when they look like numbers.
- 89f25c8: Image transforms take `hue`, `vibrance`, `vignette`, `pixelate`, `autoTone`, `angle`, `blurFaces`, `pixelateFaces`, `colorize`, `outline`, `replaceColor`, `makeTransparent` and `gradientFade`, and overlays take a `blend` mode.
- 2359d43: Image overlays take a `width` in pixels, instead of `scale`.
- 6af6afd: Share links, in preview: list, create, retrieve, update and delete pages that show a folder or a set of files to anyone with the link, with an expiry, a password and downloads you control. The mock clients keep share links in memory.
- 0d2eae4: Overlays take `start` and `end`, the seconds of a delivered video or animated GIF between which they show.

## 0.62.1

### Patch Changes

- 43116cc: Publishes the Reviews widget and review support from 0.62.0 to every package registry.

## 0.62.0

### Minor Changes

- 5b1ac25: Add the CalmLens Reviews widget across web (`<calmlens-reviews>`, React, Vue, Svelte, and `calmlens/ui`), SwiftUI (`CalmLensReviews`), Android Jetpack Compose (`CalmLensReviews`), and React Native (`@calmlens/react-native`), along with review rating summaries, headlines, star ratings, verified purchase client-token claims (`author.verified`), and `post/already-reviewed` error handling across all server SDKs.

## 0.61.1

### Patch Changes

- c466fd9: Offline mocks now report unknown processing options on uploads and uploader settings with the same guidance as the API.

## 0.61.0

### Minor Changes

- 09a508d: Browser uploads now require a listed origin or an explicit opt-in to uploads from any web origin. Enable native apps separately for clients without an Origin header. Server-side processing overrides inherit unspecified uploader settings, including individual features.

  For a single decision hold, replace JavaScript `waitTimeout: 10` with `waitTimeoutMs: 10000` and Go `WaitTimeout: 10` with `WaitTimeout: 10 * time.Second`. Java, Rust and Swift also accept duration values. In the JavaScript app client, use `assets.retrieve({ assetId })` for one check or `assets.waitForDecision({ assetId })` to poll.

## 0.60.2

No changes in this release.

## 0.60.1

No changes in this release.

## 0.60.0

No changes in this release.

## 0.59.0

No changes in this release.

## 0.58.0

No changes in this release.

## 0.57.0

No changes in this release.

## 0.56.0

No changes in this release.

## 0.55.0

No changes in this release.

## 0.54.0

No changes in this release.

## 0.53.2

No changes in this release.

## 0.53.1

No changes in this release.

## 0.53.0

No changes in this release.

## 0.52.1

No changes in this release.

## 0.52.0

No changes in this release.

## 0.51.0

### Minor Changes

- 16f84e1: Rename bundle parts to sub-assets. Pass `subAssets` to `createBundle` (`SubAssets` in Go, `sub_assets` in Python, Ruby and Rust) and use the corresponding `BundleSubAsset` types. Update error handling from `bundle/too-many-parts` to `bundle/too-many-sub-assets` and from `bundle/part-field-not-allowed` to `bundle/sub-asset-field-not-allowed`. Multipart uploads still use parts.
- 7e000b8: Consolidate hosted Comments and Commenters into Discussions (`threads` and `posts` resources) and project `authors` (`authorTokens.sign`, `authors.export`, `authors.updateProfile`, `authors.endSessions`, `authors.deleteAvatar`, `projects.importDiscussions`, `postCount`/`post_count` on threads, and `author/restricted` for restricted authors). The `<calmlens-comments>` widget and `calmlens comments import` CLI command keep their names.
- 6c1b4fd: Change `SiteTheme` (`CalmLensTheme` in Swift) to set separate `light` and `dark` colour palettes together, each with `primary` and `surface`, and remove `background`. On updates, providing a `light` or `dark` palette replaces that palette whole. Widgets keep a transparent background on the host page and use `surface` for popovers, menus, fields and cards (defaulting to white in light mode and dark grey in dark mode) with softer borders.

## 0.50.0

### Minor Changes

- afa2e68: Find a person's authors with the new `externalId` and `email` filters on `authors.list` and a site's author list, and turn a reader's reply emails on or off from your server with `authors.updateProfile` (`replyEmails`). The new `comment.published` and `comment.deleted` event types, and the `comment-count` and `reply-emails` facts, are in each SDK's event types. Mocks match.
- dd8061a: Bundles: CalmLens can moderate several pieces of content together and give them one decision, such as a post's text, images and video. `assets.createBundle` creates a bundle, uploads each of its parts and completes it, then returns the completed bundle. You can also do each step yourself:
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
- afa2e68: Breaking: signing a commenter token refuses `expiresInSeconds` over 3600 instead of signing it for an hour, and refuses a `user.email` that isn't an email address, as the API would when the token is used.

  A comment import line's `author.id` is optional: an author with only an `email` imports as the reader who signs in with that address by email code. Mocks accept it and refuse an author with neither.

  Mocks answer a signed URL signed by a key without `assets:share` for a private asset with `signed-url/signer-cannot-share` (403), as the CDN now does. Java's `ErrorCodes` adds `TURNSTILE_FAILED`, `TURNSTILE_UNAVAILABLE` and `COMMENTER_ERASED`.
- d6e979b: New event types for the hosted Discord bot: `connection.connected` when a server is connected, `connection.disconnected` when the bot stops moderating it (with a `reason`), and `connection.action-taken` for each message the bot removes, with their fact keys (`connection-id`, `platform`, `connection-name`, `actions`, `channel-id`, `message-url` and `timed-out-until`, alongside `reason`, `thread-id` and `author-id`). Go has `ConnectionFacts` and `ConnectionActionTakenFacts` to decode them.
- 309193f: Breaking: deleting an asset that is already in the trash now fails with `asset/not-found` instead of deleting it for good, and a batch `delete` that includes one is refused the same way. To delete an asset for good, from the trash or not, pass `permanent` to `assets.delete` (`Permanent` in Go's new `DeleteAssetOptions`) or use the batch operation `delete-permanently`; both need the `assets:trash` permission too. Go's `Assets.Delete` takes `DeleteAssetOptions` instead of `AssetIDOptions`.

  The batch operation `auto-tag` turns on automatic tagging for existing assets and describes them in place, keeping their IDs and decisions. Asset lists filter on `autoTaggingStatus`, including `autoTaggingStatus==null`.

  Mocks match: they delete for good only with `permanent` or `delete-permanently`, run `auto-tag` at once, filter on `autoTaggingStatus`, and refuse an asset update with a field the API doesn't take (`validation/invalid-request`), as the API now does.
- 1654c6b: Move from sites to projects. Configure origins, native apps, comments and themes through the project's platform settings. Pass a project ID to comments and media picker widgets. Server clients use their configured project for commenter tokens, picker tokens and comment imports. Remove site IDs from uploaders, asset operations and custom domains. Use an optional thread namespace to separate discussions that share a key.

## 0.49.0

### Minor Changes

- 2c0706f: Breaking: `assets.delete` returns `{ asset }`, the asset in the trash with its `trashedAt`, or no asset once it is deleted for good, instead of nothing. Update code that relies on it returning nothing.

  Assets have `autoTaggingStatus`: `pending`, `done`, `skipped` or `failed` when the asset asks for automatic tagging, otherwise null.

  Every mock takes a `completeProcessing` option (`complete_processing` in Python, Ruby and Rust, `CompleteProcessing` in Go), which finishes queued uploads before it answers the next request. Uploads that ask for automatic tagging get fake tags and alt text once they are allowed. Mock sites accept `http://localhost:*` and `http://127.0.0.1:*` for any local port, and web-view app origins such as `capacitor://localhost`.
- 6cd1c4b: `authors.endSessions` (preview) signs a reader of hosted Comments out everywhere, such as when they sign out of your site or their account is suspended: every comments session they hold ends at once, and they can sign in again. An author who isn't a reader has no sessions, so nothing changes. Every mock answers it too.

  Signing an upload token takes an `authorId`, your ID for the person uploading: the browser upload made with the token gets that author, so moderation counts it towards their strikes, and the browser can't name another author. The mocks give such an upload the token's author.

  New event types for hosted Comments: `comment.posted`, `comment.removed`, `comment.restored`, `comment.featured`, `comment-thread.closed`, `comment-thread.reopened` and `comment-site.import-completed`, with their fact keys (`thread-id`, `thread-key`, `comment-id`, `parent-id`, `removed-by`, `imported`, `skipped` and `failed`).
- e7fd6ee: Breaking: signing an asset URL with a `lens` now binds the grant to that lens, so the URL serves only that lens's `rendered` and `preview` images, with its overlays, and nothing else of the asset. A lens with any other resource is refused with `sdk/invalid-argument` before signing. The error code `signed-url/original-not-granted` is renamed `signed-url/not-granted`, and is answered for any resource a grant doesn't serve: update code that checks for it. The mocks check grants the same way.

  `assets.rollback` makes an earlier version of an asset current again: it takes back the external ID, and the versions uploaded after it become separate assets. A version that can't be made current is refused with `asset/version-not-restorable`. Every mock answers it too.

  Project settings have `unsignedTransforms`, the widths and heights a CDN URL may use without a signature.

  `CalmLensAsset` calls `onError` when its image fails to load though the CDN reports the asset as available. `calmlens media import` keeps failed items and sends them again on the next run, stops at once on an invalid key or missing permission, and imports a URL's original file rather than a transformed copy.
- d6a08f5: Every server SDK has `sites.createPickerToken` (`create_picker_token` in Python, Ruby and Rust, `Sites.CreatePickerToken` in Go): a short-lived, read-only token for the media picker on one of the site's pages, for up to an hour and optionally limited to a folder or to file types. The mocks create tokens with the same checks.

  `CalmLensMediaPicker` lists a site's allowed assets and folders from CalmLens. Breaking: each picked asset's `url` is its rendered URL and `createdAt` is in milliseconds, and the picker shows `picker/rate-limited` when it lists too often.
- a43ffdb: Project settings read and change `authorRules` and `authorSignals` (preview): the author rule, which gives authors a status automatically when they collect enough strikes, and the bot and spam signals, which give an author a strike or watch them when they post faster than a person plausibly could or repeat the same content. Reading settings returns both with their defaults; a patch changes only the members it sends, and `null` returns either to its default. Every mock answers them the same way.
- 1d150f7: Breaking: an asset in the project's trash acts as deleted. `assets.retrieve` returns `asset/not-found` for it unless you pass `includeTrashed: true` (`include_trashed` in Python, Ruby and Rust, `IncludeTrashed` in Go), which returns it with its `trashedAt`. Retrieving with `includeTrashed`, listing the trash (`trashed: true`), restoring and deleting an asset from the trash for good now need the `assets:trash` permission: grant it to API keys that work with the trash. Rolling back to a version in the trash is `asset/not-found` rather than `asset/version-not-restorable` with reason `trashed`.

  Every mock checks `assets:trash` for those operations when its API key has grants, and treats a trashed asset as not found everywhere else.

### Patch Changes

- b6848e8: Comment readers are authors (preview). An author now has an optional `profile` (the reader's site, display name, picture, email and reply-email setting), `authors.export` returns an author's data with a reader's comments and likes, and `authors.deleteAvatar` removes a reader's picture. Deleting a reader's author erases them. The commenters resource and the `commenterId` comment filter are replaced by authors and `authorId`. New `author.profile-changed` and `author.deleted` event types. The comments widget follows the site's sign-in when it changes a reader's name or picture, without signing them in again, and a reader who signs out or deletes their account stays signed out until they press Sign in.

## 0.48.2

No changes in this release.

## 0.48.1

No changes in this release.

## 0.48.0

### Minor Changes

- 8fee0fb: - Every server SDK has an `authors` resource: list a project's authors with their strikes and status, retrieve one by the `authorId` your uploads name, watch, suspend, ban or reinstate them with `update` (send `revision` to refuse the update if the author changed since you read it), and delete an author's record.
  - The in-memory mocks keep authors too: an upload naming an `authorId` records its author, its blocked or purged uploads count as strikes, and a status change records an `author.status-changed` event.
- 4d900a5: - Every server SDK has `sites`, `commentThreads`, `comments` and `commenters` resources for CalmLens Comments: manage a project's sites with their origins and comments settings, import comments from another comment system, close or reopen threads, feature, take down or restore comments, and export or erase a commenter.
  - `commenterTokens.sign` signs a commenter token locally, signing your signed-in user in to the comments widget, and each SDK's testing module can sign one at a fixed time to compare exact tokens.
  - The in-memory mocks keep sites, threads, comments and commenters too, with imported comments, moderator removals and commenter erasure working as in CalmLens.
- cc458e7: - Upload presets are now uploaders, and each belongs to a site: the `uploadPresets` resource is `uploaders`, and `uploadPresetId` is `uploaderId` on assets, upload options and upload tokens. Sites hold the origins uploads are accepted from. API key grants use `uploaders:read` and `uploaders:write`.

## 0.47.5

No changes in this release.

## 0.47.4

No changes in this release.

## 0.47.3

### Patch Changes

- 957e4e1: - `MockModerationInput#asset` is now wrapped as a `CalmLens::Asset` (instead of a raw `Hash`), so `moderate:` callbacks can read snake_case attributes (`input.asset.type`, `input.asset.author_id`) as well as camelCase string keys (`input.asset['type']`, `input.asset['authorId']`).

## 0.47.2

No changes in this release.

## 0.47.1

### Patch Changes

- f10ea38: - Methods report their real signatures again through `Method#parameters` and `arity`, on the client, its resources, `Webhooks` and `MockServerClient`. A call that doesn't fit a method's signature, such as `ensure_lenses([...])` instead of `ensure_lenses(lenses: [...])` or a missing ID, raises Ruby's own `ArgumentError` before anything is sent; an option the method doesn't take still raises `CalmLens::InvalidArgumentError`.
  - `on_request` names `cdn.get_asset_info` requests `cdn.getAssetInfo` and `events.retrieve_asset` requests `events.retrieveAsset`.

## 0.47.0

### Minor Changes

- c6b4c83: - CDN requests report each attempt to the attempt hook, as `cdn.serve`, in every SDK: Go `OnAttempt` and `Logger`, Python `on_attempt`, Ruby `on_request:` (which now names the operation), Java `requestListener` and PHP `onAttempt`. PHP's attempt path hides only a signed URL's grant.
  - Ruby methods called with arguments Ruby would refuse, such as `ensure_lenses` with positional options, raise `CalmLens::InvalidArgumentError` (`sdk/invalid-argument`) before sending anything, instead of a plain `ArgumentError`.
  - Every mock reads the links in a text asset as CalmLens's link detection does, unless the decision supplies them or the upload turns link detection off.
  - Java's `EventsPage.getNextCursor()` documents that it is never null, even on the last page.

## 0.46.0

### Minor Changes

- c9cfa07: - Every SDK checks `appInfo` the same way before sending anything: a name without spaces, slashes or parentheses, a version without spaces or parentheses and a URL without parentheses, in printable ASCII. Anything else, such as a Ruby `app_info` given as a String, fails with `sdk/invalid-config`.
  - Mock preset uploads wait for their decision, as CalmLens does, unless queued: Go `PresetUpload.Queue`, Rust `MockPresetUpload::queue()`, Java `BrowserUpload.withQueue(true)` and PHP `'queue' => true`, like Python's and Ruby's `wait=False`.
  - Go response models print their fields with `%v`, `%+v` and `%s` (a `String` method) instead of the JSON bytes they keep.
  - Ruby, Python and Java mocks record request headers by lowercase name, such as `headers['idempotency-key']`.

## 0.45.0

### Minor Changes

- 70ab393: The clients leave CalmLens's rules to the API and CDN, so a newer API's limits and options work with this SDK version. Uploads of any MIME type and size, image and multipart part sizes, a first part numbered above 1, empty text, batches (asset count, operation), `waitTimeout`, transform options, a lens or transform on a resource that takes none, a CDN resource the SDK doesn't list, viewer regions, and signed URL and upload token lifetimes are sent, and the client raises the API's or CDN's error, such as `upload/too-large`, `upload/unsupported-type`, `validation/invalid-request` or `transform-options/invalid`. Signing a URL or upload token never refuses a long lifetime: the CDN refuses a URL that lasts over 24 hours, and the API a token that lasts over an hour, with `details.maxExpiresInSeconds`. The clients still refuse, before sending, what they can't build into a request: client and request options, idempotency keys, empty or `.`/`..` IDs, naming both or neither of an asset ID and external ID, an upload without a MIME type, base64 parts that don't decode, transform strings that would change the URL's path, and lifetimes that aren't a whole number of seconds.
- 1dec70c: Every request to the API and the CDN carries an `X-CalmLens-Client` header naming the SDK and its version, such as `calmlens-js/0.45.0`, including from browsers, where the SDK can't set `User-Agent`. A request's own headers can't replace it.
- 14418bc: The mock's reviewer decision hook (`decide`) settles a review waiting in the queue as CalmLens's review queue does. A decision the asset already has, or one it can't take yet, only records the review, as a `decided` history entry with `applied` false and no `asset.<status>` event. Either way, `asset.review-completed` follows, with a user `actor` and `applied-to-asset` saying whether the decision changed, so code that handles review completions can be tested offline.
- 9e3513e: The mock's API answers now carry a `Server-Timing` header, as the API's do, with the time the in-memory API took as the server's total, so attempt hooks and API errors report server timing and client overhead offline as they do for live requests, and timing code can be tested against the mock. A simulated network failure or timeout still has none.
- 6289e90: The mock refuses invalid input as the CalmLens API does: a `validation/invalid-request` error whose message names the field and what is wrong with it, such as `pageSize: Too big: expected number to be <=100`, with the API's own field paths, issue codes and messages in its issues. Tests can assert the messages users will see from the live API.
- 9e3513e: When an upload is split into parts, the attempt hook and logs now report each later part as `assets.uploadPart`, the name the mock's request failures take for them, and the read of an upload whose final part's response was lost as `assets.retrieve`. They were reported under the calling method, such as `assets.classify`.

### Patch Changes

- 9e3513e: A mock decision's `flag` refuses a qualifier its category doesn't have with the same `sdk/invalid-argument` details as a test input's: `category`, `qualifier`, `reason` `unknown-qualifier` and the `allowed` qualifiers. A test input signal such as `harassment.insult` names a scenario; flag the qualifiers it declares, such as `harassment-abuse`.

## 0.44.0

### Minor Changes

- 81548e5: Every time an attempt hook reports now uses one unit. Python's `RequestAttempt` and Ruby's `on_request` event have `delay_ms` and `duration_ms` in milliseconds, like `client_overhead_ms` and `server_timing.total_ms` (previously `delay` and `duration` in seconds). PHP's `onAttempt` array has `durationMs` (previously `duration`). Java reports every time as a `java.time.Duration`, like `RequestEvent.getDuration()`: `ServerTiming.getTotal()` and `getPhases()` (previously `getTotalMs()` and milliseconds), and `getClientOverhead()` on `RequestEvent` and `CalmLensException` (previously `getClientOverheadMs()`).

### Patch Changes

- 81548e5: An idempotency key the API would refuse now fails before the request is sent, with the API's own code, `idempotency/invalid-key`: keys take 1 to 255 printable ASCII characters once spaces and tabs at either end are trimmed. Keys with other characters, such as accented letters or emoji, previously failed with a different code in each SDK, or with a raw `TypeError` in JavaScript.
- 81548e5: The mock's default API key, which has no grants, may now share every asset, so the mock CDN serves the URLs it signs with `cdn.signAssetUrl` without setting up grants first, as the Go mock already did. A key with grants still needs `assets:share` for the asset's folder, otherwise its signed URLs are refused with `signed-url/invalid`.

## 0.43.0

### Minor Changes

- a33a2c8: `classification.moderation` now says who made the decision in force and why. `decidedBy` is `automated` or `reviewer` (`null` while there is no decision), and `flaggedCategories` lists the categories behind the decision in force: the reviewer's when a reviewer's decision is in force, else the automated decision's. What automated moderation decided moves into `automated` (`null` until it decides): `decision` (previously `automatedStatus`), `source`, `policy`, `rule`, `explanationComplete`, `categories` and its own `flaggedCategories`. `review` is the reviewer's decision in force, the latest that changed the asset's decision (`decision`, `categories`, `note`, `at`, `actor`, `reviewId`, `appealId`), or `null`. The old top-level `automatedStatus`, `source`, `policy`, `rule`, `explanationComplete` and `categories` are gone. `pendingReview`, `regions`, `raw`, `timeline` and `history` are unchanged. Mocks and testing helpers report reviewer decisions the same way.

## 0.42.0

### Minor Changes

- e8e43ab: Every error code constant is named after its code, resource first, as `ASSET_NOT_FOUND` is for `asset/not-found`. The codes the API sends are unchanged; the constants for 39 codes have new names, and the old names are gone. For example, `DUPLICATE_EXTERNAL_ID` is now `ASSET_DUPLICATE_EXTERNAL_ID` (`asset/duplicate-external-id`), `IDEMPOTENT_REQUEST_IN_PROGRESS` is `IDEMPOTENCY_REQUEST_IN_PROGRESS`, `INVALID_REMOTE_URL` is `REMOTE_URL_INVALID`, `INVALID_REQUEST` is `VALIDATION_INVALID_REQUEST` and `PERMISSION_DENIED` is `AUTH_PERMISSION_DENIED`. Each SDK names them in its own style: Go `CodeAssetDuplicateExternalID`, Rust `ErrorCode::AssetDuplicateExternalId`, and `ASSET_DUPLICATE_EXTERNAL_ID` in JavaScript, Python, Ruby, Java and PHP.

  The full list, old name then new: `INVALID_VIEWER_CLAIMS` → `VIEWER_CLAIMS_INVALID`, `AGE_CONFIRMATION_REQUIRED` → `VIEWER_AGE_CONFIRMATION_REQUIRED`, `INVALID_VIEWER_REGION` → `VIEWER_REGION_INVALID`, `REGIONAL_EVIDENCE_REQUIRED` → `ASSET_REGIONAL_EVIDENCE_REQUIRED`, `INVALID_REQUEST` → `VALIDATION_INVALID_REQUEST`, `INVALID_TYPE` → `VALIDATION_INVALID_TYPE`, `TOO_SMALL` → `VALIDATION_TOO_SMALL`, `TOO_BIG` → `VALIDATION_TOO_BIG`, `INVALID_FORMAT` → `VALIDATION_INVALID_FORMAT`, `INVALID_VALUE` → `VALIDATION_INVALID_VALUE`, `UNKNOWN_FIELD` → `VALIDATION_UNKNOWN_FIELD`, `UNSUPPORTED_CONTENT_TYPE` → `REQUEST_UNSUPPORTED_CONTENT_TYPE`, `INVALID_FILTER` → `FILTER_INVALID`, `UNSUPPORTED_ORDERING_FIELD` → `ORDERING_UNSUPPORTED_FIELD`, `ROUTE_NOT_FOUND` → `REQUEST_ROUTE_NOT_FOUND`, `INTERNAL_ERROR` → `SERVER_INTERNAL_ERROR`, `UNAUTHENTICATED` → `AUTH_UNAUTHENTICATED`, `TOKEN_EXPIRED` → `SESSION_TOKEN_EXPIRED`, `INVALID_TOKEN` → `SESSION_TOKEN_INVALID`, `INVALID_TRANSFORM` → `TRANSFORM_INVALID`, `INVALID_TRANSFORM_OPTIONS` → `TRANSFORM_OPTIONS_INVALID`, `INVALID_CURSOR` → `CURSOR_INVALID`, `MISSING_API_KEY` → `API_KEY_MISSING`, `INVALID_API_KEY` → `API_KEY_INVALID`, `PERMISSION_DENIED` → `AUTH_PERMISSION_DENIED`, `INVALID_IMAGE` → `IMAGE_INVALID`, `FREE_UPLOADS_EXHAUSTED` → `USAGE_FREE_UPLOADS_EXHAUSTED`, `WEBSITE_BILLING_REQUIRED` → `PAYMENT_BILLING_REQUIRED`, `UPLOADS_PAUSED` → `USAGE_UPLOADS_PAUSED`, `UNSUPPORTED_UPLOAD_TYPE` → `UPLOAD_UNSUPPORTED_TYPE`, `INVALID_UPLOAD_PAYLOAD` → `UPLOAD_PAYLOAD_INVALID`, `USE_UPLOAD_PART` → `UPLOAD_USE_UPLOAD_PART`, `INVALID_UPLOAD_PART_NUMBER` → `UPLOAD_PART_INVALID_NUMBER`, `INVALID_IDEMPOTENCY_KEY` → `IDEMPOTENCY_INVALID_KEY`, `IDEMPOTENT_REQUEST_IN_PROGRESS` → `IDEMPOTENCY_REQUEST_IN_PROGRESS`, `NO_RENDERED_VERSION` → `ASSET_NO_RENDERED_VERSION`, `DUPLICATE_EXTERNAL_ID` → `ASSET_DUPLICATE_EXTERNAL_ID`, `DUPLICATE_FOLDER_NAME` → `FOLDER_DUPLICATE_NAME` and `INVALID_REMOTE_URL` → `REMOTE_URL_INVALID`.

  The API's `idempotency/key-reused` error now names what differed from the key's first request in `details.differences`, such as `body.name`, `query.sizeInBytes` or `options.name`.

## 0.41.0

### Minor Changes

- 3e2c77e: `requestReview` accepts a report on an asset whose moderation hasn't finished, including one still uploading or whose processing failed, as the API now does. The first report answers with a new review and records `asset.reported`; further reports before the decision return the same review. The review joins the queue, with `pendingReview` and `asset.review-requested`, once the decision lands. The mocks behave the same way, and `asset/not-reviewable` no longer has a `not-moderated` reason.
- 87bac29: A test input can ask for a human review: `review` with a `reason` of `sampled` or `uncertain` puts the asset in the review queue with that reason, whatever its decision, so you can test an allowed asset that waits for review. A new preset, `pendingReview` (named in each SDK's style), is an allowed input waiting as a sampled review. Go adds `TestInput.Review` (`TestReview`, `TestReviewSampled`, `TestReviewUncertain`), Rust `TestInput::review` (`TestReview`, `TestReviewReason`), Java a `review` component with `withReview` (`TestInput.Review`, `TestInput.ReviewReason`), and Python `SignedTestReview`.

### Patch Changes

- bf906d0: Every test input generator accepts the `clean` signal: text codes and painted test images for clean content, as compact codes and `calmlens trigger clean` already did.

  A raw request keeps a response body that isn't JSON, such as the health check's plain-text `OK`, instead of failing with `sdk/invalid-response`. Go's `RawResponse.Body` is the body's bytes as received, which `Decode` parses as JSON; PHP's `ApiResponse` has the raw `body` and a `json()` method in place of its `json` property; Java's `RawResponse` adds `getBodyText()` and `getBodyBytes()`; JavaScript's `client.request<string>(...)` resolves with the text (`CalmLensRawResult`); Python and Ruby return the text; Rust returns it as a `Value::String`.

  The mocks report link detection on text assets as the API does: an evaluated result with the links the mock decision supplies (`withLinkDetection` and its equivalents), or none, unless the upload turns link detection off.

  A multipart upload with an idempotency key asks which parts CalmLens already has only when it resumes an upload this client started that was interrupted, so a fresh upload no longer waits for that check.

  Java: `EventListParams.setSince` takes an `Instant`, like the SDK's other times.

  The CLI has help for each command: `calmlens <command> --help` or `calmlens help <command>` prints that command's usage and the options it takes.

## 0.40.0

### Minor Changes

- f44b8d6: Signed asset URLs are signed locally with the API key, with no request: Python's `cdn.sign_asset_url` stays synchronous on `AsyncCalmLensServerClient`, and Ruby's `cdn.sign_asset_url` sends nothing. The CDN serves a signed URL while its key is active and may share the asset. The test helpers `calmlens.testing.sign_asset_url` and `CalmLens::MockServerClient.sign_asset_url` sign at a fixed time, for exact test URLs.

  Project settings can be changed field by field with `project_settings.patch`, a JSON merge patch (Python's `PublicProjectSettingsPatch` with `RemoteUrlRulePatch`). Updating a policy sends its settings as a merge patch that changes only the categories and fields it names.

  Listing events takes `since`, a time in milliseconds to read events from instead of a cursor.

  Waiting for a decision has CalmLens hold each request open until the decision is made, up to 30 seconds per request, instead of checking at intervals, so a decision is returned as soon as it is made. `assets.retrieve` takes `wait_for="decision"` and `wait_timeout` (Ruby's `wait_for: 'decision'` and `wait_timeout:`) to ask for that wait.

  An asset's moderation history replaces its manual reviews: each entry says whether the asset was moderated, sent for review, reported, decided or had its content removed, with when, by whom and the details of that step. Deciding an asset takes the reviewer's categories (Python's `ModerationCategory` values), requesting a review takes a reporter ID, and each report sends the new `asset.reported` event.

  An asset's context lists the earlier posts sent that the project doesn't have in `missing_items`, instead of failing the upload, and refuses a reference to a post whose content isn't retained with `context/content-not-retained`, which replaces `context/asset-not-found`.

  Spam is a moderation category.

  Text classified without a name is named after its external ID, or `text` without one.

  An upload's timeout carries the upload's `idempotencyKey` and `externalId` in its details, so you can repeat the write safely or look the asset up.

  Test inputs: an instance's qualifiers are optional, an uncertain instance scores at the policy threshold, generating a compact test code (Python's `generate_compact_test_code`, Ruby's `TestInputs.generate_compact_code`) returns a 23-character code for short fields such as usernames, and a test image can declare the links it shows (`links` in its detections, `TEST_LINKS` and the `link` preset).

  The mocks simulate a browser upload through an upload preset arriving (`receive_preset_upload`), checking upload tokens as CalmLens does, and their signed URLs need a key that may share the asset.

### Patch Changes

- 091f3d0: An asset that failed because its text is over the free upload limit has the failure reason `free-upload-text-limit`, which replaces `free-uploads-exhausted`. Rust's `AssetFailureReason::FreeUploadTextLimit`, Go's `AssetFailureReasonFreeUploadTextLimit`, Java's `AssetFailureReason.FREE_UPLOAD_TEXT_LIMIT` and PHP's `AssetClassification::FAILURE_REASON_FREE_UPLOAD_TEXT_LIMIT` replace the old names.
- 9ade9ce: The `placeholder` resource's documentation now says that a public asset's placeholder is served whatever its decision, that a private asset's needs a signed URL or download permission, and that it answers `asset/not-available` until the asset's preview is made, shortly after upload. The `limited` test input preset's documentation says that the built-in General and Learning and support policies limit it and the Kids and Teen-safe policies block it.

## 0.39.0

### Minor Changes

- 72d0052: Every request attempt now reports the time CalmLens spent on it, read from the `Server-Timing` header (its total, phases and whether it was a cold start), and the rest of the attempt's time, spent outside CalmLens. In Python, `RequestAttempt` and `CalmLensError` have `server_timing` (a `ServerTiming` with `total_ms`, `phases` and `cold`) and `client_overhead_ms`; in Ruby, `on_request:` events have `server_timing:` and `client_overhead_ms:`, and `CalmLens::Error` has `server_timing` (a `CalmLens::ServerTiming`) and `client_overhead_ms`. Attempt log lines show the server time, its largest phases and the client overhead. Both are `None`/`nil` for timeouts, connection failures and mock clients.

## 0.38.3

### Patch Changes

- 2211f24: A test input instance without a `qualifiers` list (`null` in Java) is still `sdk/invalid-argument`, and its details now name the `category`, a `reason` of `missing-qualifiers` and the category's qualifiers in `allowed`, as an unknown qualifier's do. Give an empty list for an instance with no qualifiers. The JavaScript, Python, Ruby and PHP qualifier error constants include the new reason. Rust's `EventType` lists only the event types the API sends.

## 0.38.2

No changes in this release.

## 0.38.1

### Patch Changes

- 360c37d: Plain text content without a type is `text/plain`, as in the API: `type` can be left out of `{ plainText }` / `plain_text` content (not a multipart part) on `assets.create` and `assets.classify`, and the mocks accept a JSON `content` without `type`. PHP now says the type is missing when other content has none. Test input qualifier mistakes now have their own errors: an unknown qualifier for the category (listing the category's qualifiers), a qualifier the input type sets itself, and a repeated qualifier. Each is still `sdk/invalid-argument`, with details naming the `category` and `qualifier` and a `reason` of `unknown-qualifier` (with `allowed`), `input-type-qualifier` or `repeated-qualifier`, as in Go, Rust and Java; JavaScript's details also give the field's `path`. JavaScript exports `TEST_INPUT_QUALIFIER_ERRORS` and `getTestInputQualifiers`, Python `TEST_INPUT_QUALIFIER_ERRORS` and `allowed_test_input_qualifiers`, Ruby `TestInputs::QUALIFIER_ERRORS`, and PHP `TestInputs::QUALIFIER_ERRORS` and `TestInputs::qualifiersFor`.

## 0.38.0

### Minor Changes

- 6090db7: Every write honours an idempotency key: the Python and Ruby mocks now replay a keyed request's first response, marked `Idempotent-Replayed`, for every POST, PUT, PATCH and DELETE, and refuse the same key on a different request with `idempotency/key-reused`, as CalmLens does; before, only uploads, decisions, review requests and hash list entries did. A write with a key is retried like a read. When `ensure_lenses` sends more than 100 new lenses, each request carries its own key, `<key>:chunk-<n>`, so the key can be at most 240 characters.

  Ruby: the unused `CalmLens::CancelledError` and `CalmLens::SdkErrorCodes::CANCELLED` are removed; nothing raised them.

## 0.37.1

### Patch Changes

- 9a87027: The mock moderates audio, video, documents, websites and plain text over 4 MiB in the background, as CalmLens does, even when the upload waits for the decision: classifying one returns it still processing unless a `moderate` callback decides it, the callback receives it as queued, and without one it stays pending until the test completes its processing.
- bdebaac: Repeating an upload sent in parts with the same idempotency key resumes it without sending again the parts CalmLens already has: the client first asks which parts arrived, sending the first part's options without its bytes, then sends only the missing parts, or returns the asset if the upload already completed. Each SDK's mock answers that check as CalmLens does.

## 0.37.0

### Minor Changes

- bdb7eda: Mock decisions can set regional outcomes with `region(region, status, rule, category)` (`Region` in Go), reported in `classification.moderation.regions` as the API reports them. The mock CDN applies them for the viewer's region claim in the jurisdictions the project serves, as the CDN does: a region where the asset is blocked or purged returns `403` with `asset/not-available`, one where it is age-restricted needs `ageConfirmed`, and an asset whose outcome depends on the region needs a region claim (`viewer/region-required`). Display info reports the same availability.

### Patch Changes

- bdb7eda: The mock CDN withholds an asset that is still being moderated (queued or processing) while the project's `blockUnmoderatedAssets` setting is on, as the CDN does: its content returns `403` with `asset/not-available`, and its display info reports it unavailable. With the setting off, it is served before its decision.

## 0.36.0

No changes in this release.

## 0.35.0

No changes in this release.

## 0.34.0

### Minor Changes

- c0e1734: Project settings no longer include `linkCheckingEnabled`, which the API no longer accepts or returns.

## 0.33.0

### Minor Changes

- f913b70: Policy settings, asset classification results, moderation sources, event types and fact keys list only what the API accepts and returns, so a policy update can no longer include a setting the API refuses. Policy `settings` are always complete: an update replaces them, so give every category's settings, starting from the policy you retrieved to change one.

## 0.32.0

### Minor Changes

- 8758b46: Breaking: assets no longer have a `description`. `Asset` drops the field, and uploads, `text.classify` and `assets.update` no longer take it (Java's `setDescription` and `clearDescription`, Rust's `description` and `clear_description` and Go's `Description` fields are gone). Keyword search now finds text by its own words: `matchedFields` reports `content.extractedText` instead of `description`, and each mock's search matches the text an asset keeps until its content is removed.

### Patch Changes

- 74e08cf: Asset URLs default to the `rendered` resource: `getAssetUrl` and `signAssetUrl` (and each SDK's equivalents) return a URL ending in `/rendered` when no resource is given, so it loads as it is, and sign it for `rendered`. A lens or transform given without a resource applies to the rendered file instead of being refused.
- 3845a35: Uploads follow the API's document limits: PDFs can be up to 2,000 MiB and other documents (Word, spreadsheets, presentations, OpenDocument and RTF) up to 50 MiB, whether they are sent in one request or in parts. Text and other files can still be up to 5,000 MiB. Each SDK refuses a larger document whose size it knows with `upload/too-large` before sending any of it, with the limit in `limitBytes`, instead of the API refusing it once the upload has begun.
- ca7557b: The mocks match hash list entries as CalmLens does, by distance: a hash up to 31 bits away matches, a block list blocks matches up to 16 bits away and flags looser ones, and the closest come first. `setPerceptualHash` (`set_perceptual_hash` in Python, Ruby and Rust, `SetPerceptualHash` in Go) declares the perceptual hash and quality the mock gives an image with exactly those bytes, so a test can make a resized or recompressed copy a near match of a listed image.
- b154d8c: `assets.search` returns an `AssetSearchResult` you can enumerate: `each`, `map` and the other `Enumerable` methods yield its matches, each with `asset`, `score` and `matched_fields`.

## 0.31.1

### Patch Changes

- 35e8c7e: In `calmlens/testing`, `assets.decide` now settles a review the asset is waiting for, as the API does for a decision made with an API key: `classification.moderation.pendingReview` becomes `nil`. A decision matching the asset's current status settles the waiting review and leaves the decision as it is, and is refused with `asset/decision-unchanged` only when no review is waiting. A context reference that isn't an asset ID is refused with `validation/invalid-request` (`validation/invalid-format` at `context.items.<index>.assetId`), as the API does, instead of `context/asset-not-found`.

## 0.31.0

### Minor Changes

- d1a0c5c: A reply's `context: { items: }` are now the earlier posts' assets, `{ asset_id: }`, instead of their text and author: moderate each post as it arrives and reference the earlier ones by asset ID. CalmLens reads each referenced post's text and author from its asset, and a post whose content has been removed no longer counts. `Asset#context` items have `asset_id` in place of `text` and `author_id`. The SDK sends the references as given, and CalmLens picks the ones it uses, so `CalmLens::ModerationContext` (`select_items`, `USED_ITEMS` and `USED_CHARACTERS`) is removed. A reference to an asset the project doesn't have raises `context/asset-not-found`, naming it in `details['assetId']`. In `calmlens/testing`, the mock reads referenced posts from its own assets in the same way. This is a breaking change.

## 0.30.0

### Minor Changes

- 16d0be8: Events name what they are about in one `resource`: `CalmLens::Event#resource` is a `CalmLens::Event::Resource`, or `nil` for an event about no resource, with `kind` (`asset`, `member` or `api-key`; webhook parsing accepts kinds added later), `id` (an asset ID, a membership ID such as `mem_…` or an API key ID) and `sequence`, which increases with each event about that resource. It replaces `asset_id` and `asset_sequence`, and webhook bodies and `CalmLens.to_webhook_event_payload` carry `resource` in place of `assetId` and `assetSequence`. `CalmLens.newer_asset_event?(event, last_sequence)` is now `CalmLens.newer_event?(event, last_sequence)`: true for an event about no resource, when `last_sequence` is `nil`, or when the event's `resource.sequence` is higher. `client.events.retrieve_asset(event)` retrieves the asset only for a resource of kind `asset`, and returns `nil` otherwise. `Asset#event_sequence` is now `Asset#sequence`, the `resource.sequence` of the asset's latest event. This is a breaking change.

  `CalmLens::MockServerClient` gives its events a `resource` of kind `asset` with the asset's next sequence, or `nil` for `enqueue_event` without an `asset_id`, and every asset it returns its current `sequence`. `enqueue_event` no longer takes an `asset:`.

## 0.29.2

No changes in this release.

## 0.29.1

### Patch Changes

- 791ba12: The attempt hook (`OnAttempt`, `on_attempt`, `on_request`, `RequestListener`) and the logger now name a text classify call's requests `text.classify`, the name the mock's request failures take, instead of `assets.classify`.

## 0.29.0

### Minor Changes

- 9808c6e: `client.assets.retrieve_by_external_id(external_id)` retrieves the project's asset with that external ID, such as the one an `asset/duplicate-external-id` error names in `details['assetId']`.

  `client.assets.request_review(asset_id, note:)` sends an asset to the project's human review queue, for example when one of your users reports it; `note:` is optional. It returns a `CalmLens::AssetReviewRequest`: a new review with the reason `reported` (HTTP 201), or the review already waiting for the asset (HTTP 200), which `last_response.status` tells apart. It raises `asset/not-reviewable`, whose `details['reason']` is `child-asset`, `not-moderated` or `content-unavailable`, and `asset/held`. An asset's `pending_review.reason` can now be `reported`.

  The new `deadline_ms` request option bounds a whole call in milliseconds: every attempt, the waits between retries (`Retry-After` included) and `assets.wait_for_decision`'s checks. Once it passes, the call raises `sdk/timeout` and makes no further attempt, and a retry whose wait would reach it isn't made, so the last error is raised instead. A list call's deadline covers each page.

  `CalmLens::MockServerClient`:
  - implements `assets.retrieve_by_external_id` and `assets.request_review` as the API does. A report queues a pending review, sets the asset's `pending_review` and records `asset.review-requested` with its `review-id` and `note` facts.
  - gives its API key the ID `CalmLens::MockServerClient::API_KEY_ID`, so events' `actor.id` and reviews' `decided_by.id` are set as in production.
  - `fail_next_request(failure, times:)` fails the next `times` requests. `fail_requests(failure, ...)` fails every matching request until `clear_failures`.
  - `serve_url(url, content:, type:)` makes a URL upload of that URL store the content and take its type from the content type, such as an image for `image/png`.
  - matches image uploads against hash list entries by their exact bytes. A match takes its list's action, and a block match blocks the image with the `source` `hash-list`. Images now get a `content.perceptual_hash`, so `hash_lists.add_entry(list_id, asset_id:)` works in the mock.
  - serves a public asset's placeholder whatever its decision, blocked included, as the CDN does.
  - replays `Idempotency-Key` for decisions, hash list entries and review requests, as for uploads, and ignores it on endpoints the API doesn't run idempotently.
- c6f02f4: Events no longer carry a copy of their asset: webhook deliveries, `events.list` and `CalmLens.to_webhook_event_payload` keep `asset_id`, `asset_sequence` and `facts`, and drop `asset`. To read an event's asset as it is now, call `client.events.retrieve_asset(event)`, which returns `nil` for an event that isn't about an asset. Every asset has a new `event_sequence`: the `asset_sequence` of its latest event when it was read, or 0 before its first. An event with a higher `asset_sequence` happened after the state you retrieved. `CalmLens::Event::Asset` and its nested classes are removed. This is a breaking change.

  `CalmLens::MockServerClient` gives every asset it returns its current `event_sequence`, and `enqueue_event` no longer attaches an asset to the event. The mock's `asset/duplicate-external-id` error now carries `details['assetId']`, the asset that already holds the external ID, on upload and on update, as the API's does.

## 0.28.2

No changes in this release.

## 0.28.1

### Patch Changes

- b39caae: Mock decisions can supply the people and faces that person and face detection find in an image: the mock reports them when the upload turns those features on, with each face's age range only when the upload also asks for age estimation, and still finds none without them. A mock URL upload now takes its asset type from the file extension of the URL's path, such as `image` for `.jpg` and `multimedia-document` for `.pdf`, and is a `website` for any other extension or none. A failure queued for `text.classify` or `assets.classify` fails only that operation's request, and in PHP the `moderate` callable's `MockModerationInput->asset` is an `Asset` object, read as properties or array keys.

## 0.28.0

### Minor Changes

- 9fea010: `cdn.signAssetUrl` signs a URL for a `resource` instead of taking `original`: the API returns the URL ending in that resource, and only a URL signed for `original` serves the exact uploaded file; any other, or one without a resource, serves every other resource beneath its grant. Lenses, transforms and viewer claims are still appended by the SDK. The asset component, the viewers and `getAssetInfo` accept a resource URL beneath an asset URL, such as a URL signed for `original`. Go's resource constants are now a `CDNResource` type, and Java's `setResource` takes a `CdnResource` enum.

### Patch Changes

- 3fc65a6: Mock decisions can supply OCR and link findings for an image, as PHP's already could: the mock reports the text regions, QR codes and links when the upload turns those features on, and the OCR text as `content.extractedText` when the upload keeps its content. Ruby responses also support `fetch`, with Hash semantics.
- 9764af2: Test input instances no longer take an `allow` action: an explicit action is `limit`, `age-restrict` or `block`, so a test input can set a stricter outcome but never mark content as allowed. Leave `action` off every instance to have your policy decide.

## 0.27.6

### Patch Changes

- d0c4f80: Support the `asset.media-ready` event and the `hash-list-entry/quality-too-low` error code. Offline CDN mocks now use the CDN's cache lifetimes for public, private and signed delivery.

  Go also recognises `payment/billing-required` as an HTTP 409 error.

## 0.27.5

No changes in this release.

## 0.27.4

### Patch Changes

- 1bc5e45: Add the `website-unavailable` failure reason: a website that refuses its page with an HTTP error, or shows a bot check instead of its content, fails with it rather than `processing-error`. Retry it once the page is reachable.

## 0.27.3

No changes in this release.

## 0.27.2

No changes in this release.

## 0.27.1

No changes in this release.

## 0.27.0

### Patch Changes

- 6d7f433: The mock CDN answers every resource of an asset whose content was removed, its placeholder
  included, with `404` `asset/not-found`, as it answers an unknown asset, as the CDN now does. Its
  display info still reports the asset as unavailable.
- fe4ada1: `assets.explain` is removed, with its `rerun` option, as the API no longer explains or re-runs a
  decided asset's moderation: an asset keeps the one decision it is given. The
  `asset.rerun-requested` event type and the `asset/not-decided`, `asset/policy-changed` and
  `asset/reviewed` error codes are removed too. The mock clients no longer offer the `rerun`
  moderation trigger, and `completeProcessing` finishes only an asset that is processing.
  `classification.moderation.explanationComplete` is unchanged.

## 0.26.1

### Patch Changes

- eb7f1f8: Contains the changes listed under 0.26.0, which this release is the first to publish to the
  package registry.

## 0.26.0

### Minor Changes

- 73d8a70: An asset's moderation decision is read from `classification.moderation.decision`, which
  replaces `classification.moderation.status`, as in the API. It is `allowed`, `limited`,
  `age-restricted`, `blocked` or `purged`, or `null` while the asset has no decision, such as
  right after an upload that doesn't wait for one. `classification.status` reports processing
  progress and failure.
- 251c028: Results are now read-only objects with snake_case readers, such as
  `asset.classification.moderation.decision`, instead of Hashes with camelCase keys. Read a field
  by name with `asset[:external_id]` or `asset['externalId']`, a path with `dig`, the API's JSON
  with `to_h`, and match results with `case asset in {classification: {moderation: {decision:}}}`.
  Fields CalmLens adds later are kept and returned by `[]` and `to_h`. Every result has
  `last_response` with the response's `status`, `headers` and `request_id`. Webhook deliveries
  parse to `CalmLens::Event`, the same class as `events.list` items, in place of
  `CalmLens::WebhookEvent`; read the whole body with `to_h`.

  Methods take the ID they act on as their first argument and their other options as snake_case
  keywords: `client.assets.retrieve(asset_id)`, `client.assets.update(asset_id, name: 'Beach')`.
  camelCase and String option names at the top level are refused like misspelt ones.

  Lists return a page you can enumerate, with `next_page?`, `next_page`, `each_page` and
  `auto_paging_each`, which fetches the following pages with the same options. They replace
  `assets.each`, `assets.each_child`, `assets.each_timeline_segment`, `folders.each`,
  `hash_lists.each`, `hash_lists.each_entry`, `policies.each`, `lenses.each`, `upload_presets.each`,
  `events.each` and `events.each_page`.

  Errors: HTTP 413 raises `CalmLens::PayloadTooLargeError` and 422 raises
  `CalmLens::UnprocessableEntityError`. API errors keep the response `body` as received, and their
  `http_method` and `url`. `CalmLens::TimeoutError` is now a direct subclass of `CalmLens::Error`
  rather than of `ConnectionError`, and `CalmLens::CancelledError` (`sdk/cancelled`) is added.
  Error messages no longer start with `[calmlens]`.

  The client reads `CALMLENS_API_KEY`, `CALMLENS_PROJECT_ID` and `CALMLENS_BASE_URL` when you
  don't pass them, adds `app_info: {name:, version:, url:}` to its user agent, and takes
  `max_retry_delay:` for the longest wait between retries. `request_options:` also takes
  `headers`, `extra_query` and `extra_body`, and `client.request(method, path, ...)` calls an
  endpoint this version has no method for. Set `CALMLENS_LOG=info` or pass `logger:` to log each
  request, and `on_request:` to receive each attempt for metrics.

  The signatures match what the API sends and accepts: category names, regions, policy preset IDs,
  adaptive stream status and reason, opt-out jurisdictions, event fact keys and qualifier names are
  literal unions, and `classification_category` includes `personal-information` and `profanity`.

  Ruby 3.3 or later is now required.

### Patch Changes

- 747237b: Align text classification options across languages: `visibility` is available in every SDK,
  and Python declares upload and text `tags`. Python's asset-ID option types now require `assetId`,
  matching the existing runtime requirement. Ruby declares the existing `link_checking_enabled`
  project setting. Rust's `search_indexing_budget_units` now accepts `f64`, matching the API's
  numeric budget; change integer literals assigned to it to floating-point literals.

## 0.25.0

### Minor Changes

- d836147: Support the `asset.review-completed` event for both confirmed and changed review decisions. Its facts identify the review, decision, reviewer and whether the decision was applied to the asset.

## 0.24.0

### Minor Changes

- 66aa688: Configure retainContent through project settings. Offline mocks retain new uploads by default and resolve upload retention from an explicit upload value, then its preset, then project settings. Existing uploads retain their original choice.

  The processing option is now named `retainContent` in JSON and JavaScript, `retain_content` in Python and Ruby, and `RetainContent` in Go. Use the new name in upload options and configuration.

## 0.23.1

### Patch Changes

- d47bc14: Apply the decision timeout to in-flight asset lookups and their retries. A zero timeout still checks once.

  Python also reports truncated CDN downloads during streaming reads. PHP returns the original upload error when a stream of unknown size cannot be rewound for a retry.

## 0.23.0

### Minor Changes

- `content['hls']` now has `status`, `reason` and `renditions`: it says whether a requested adaptive stream is `preparing` or `ready`, or `unavailable` with a reason (`allowance-used`, `billing-required`, `spend-limit`, `processing-failed` or `content-not-kept`), and lists its renditions once ready. Check `status` rather than whether `hls` is `nil`. The offline mock prepares no stream, so it reports `null`. This replaces the separate HLS status field added in 0.22.0.
- cfb6aef: `MockServerClient` now answers like production in more cases. `fetch_cdn` of a private asset without a grant returns `404` with `asset/not-found` whatever its state, except for its placeholder and info. Each `classification.moderation.categories` result carries `source` and `settings`. API-key uploads naming `upload_preset_id` take the stored preset's folder, visibility and processing options and keep to its limits, with `upload-preset/not-found`, `upload-preset/disabled`, `upload-preset/field-not-allowed`, `upload/unsupported-type` and `upload/too-large`. `fail_next_request` accepts `assets.decide`.

  `MockDecision#pending_review(reason, uncertain_categories = [])` leaves a decision waiting for human review: `mock.decide` clears it and `assets.decide` leaves it.

  A lens's `active` is optional and defaults to `true`. `lenses.update` without it leaves it unchanged, and `ensure_lens` treats an absent `active` as `true` when deciding whether a definition was already saved.

  The `germany` test input preset is now `{'instances' => [], 'regionalActions' => [{'region' => 'DE', 'action' => 'block'}]}`, and the `hate.regional-symbol` signal keeps its hate instance. `ServerClient.new` raises `sdk/invalid-config` for an API key that can't be sent as a header and for an empty project ID, and leaves any other format for the API. A `Transport::Request` no longer shows its headers from `to_s` or `pp`.

- 928edde: Image transform options list only what the CDN accepts, and any other option fails locally with `sdk/invalid-argument`.

### Patch Changes

- c3bee2b: Adds the `sexual-artistic` qualifier, for sexual content that is art not made to arouse.

## 0.22.0

### Minor Changes

- d4f47e9: Events can report the new `configurator` role, and `auth/permission-denied` errors carry `details.role`, the least role that includes the permission in `details.permission`.
- 1c0eef1: An asset's `classification.moderation` names the policy that made the automated decision (`policy`: its `id`, its `revision` then and the `preset` release it used) and says when a human review is waiting (`pendingReview`: `requestedAt`, `reason` and `uncertainCategories`, `null` when none is waiting). A category's allowance or restriction `source` carries the `conditionScore` that triggered its rules, since a rule assessed as a whole can leave its qualifiers out of `raw`. A document or website decided by its parts lists the categories that decided it in `flaggedCategories`. The mocks keep no policies or review queue, so both new fields stay `null` in them.
- 008473f: Manage a project's configuration as data: `upload_presets` lists and iterates upload presets, creates or replaces them by key with `ensure` and removes them with `delete`; `project_settings` reads and replaces the project's settings with `get` and `update`; and `metadata_fields` lists, creates or replaces by ID, and deletes metadata fields. Send the `revision` you read to refuse a change made since. `MockServerClient` serves all of them.
- 11fd85b: `content['hlsStatus']` says whether a requested adaptive stream is `preparing` or `ready`, or `unavailable` with a reason (`allowance-used`, `billing-required`, `spend-limit`, `processing-failed` or `content-not-kept`). The offline mock prepares no stream, so it reports `null`. Adds the `media/duration-limit` error code: audio or video whose file states it is over the duration limit is refused at upload, with `details.durationSeconds` and `details.limitSeconds`.
- 52cfb90: Errors raised by the SDK itself, with no HTTP response, report `error.local?` as `true`. That covers invalid arguments and options, content checked before it is sent (such as `upload/unsupported-type` for an unsupported type), timeouts and connection failures. They carry the code the API would use, with `status` and `request_id` set to `nil`, so branch on `code`.
- 1d9a0d0: Uploads no longer put asset fields in the URL. Text is sent as a JSON body, and files and first multipart parts as a `multipart/form-data` upload form: the name, description, metadata, tags, author, conversation context, external IDs, folder, upload preset and processing options go in its `options` part and the bytes in its `file` part, so none of them appear in proxy, CDN or server logs. The query string holds only `wait`, `contentType`, sizes and part numbers. The offline mock reads uploads the same way and refuses asset fields in a query string with `upload/options-in-query`, as the API does.

### Patch Changes

- Every project recognises its test inputs: the project setting that turned them on is gone, so test codes and test images made with the current signed format are always recognised. Nothing changes in how you generate or detect them.

## 0.21.0

### Minor Changes

- b6cd3f9: `CalmLens::ErrorCodes::ASSET_CHILD_NOT_DELETABLE` (`asset/child-not-deletable`, HTTP 409) is raised when `assets.delete` or an `assets.batch` deletion names an asset extracted from another (one with a `parentId`): delete the asset it was extracted from instead, which deletes it too.

- cdcf714: One URL per asset: every CDN resource is a path beneath it, signed or not.
  - `cdn.get_asset_url` returns the asset URL itself, `{cdn_base_url}/assets/{project_id}/{asset}`, when no `resource:` is given, and a resource URL beneath it otherwise. Name the asset by exactly one of `asset_id:` and `external_id:` (the external ID it was uploaded with, written `ext:` and the URL-encoded ID); `project_id:` defaults to the client's project. `asset_identifier:` is removed, and a lens or transform without a resource raises `sdk/invalid-argument`. Viewer claims leave out their defaults: `region` only when set, which must be an ISO 3166-1 alpha-2 country (`CalmLens::CDN::VIEWER_COUNTRIES`), and `age_confirmed` only when true; any other claim key is refused.
  - `cdn.sign_asset_url(asset_id: | external_id:, project_id:, expires_in:, original:, resource:, lens:, transform:, viewer_claims:)` replaces `assets.create_signed_url`, `CalmLens::CDN::SIGNED_RESOURCES`, `CalmLens::Assets::DEFAULT_SIGNED_URL_SECONDS` and `CalmLens::Assets::MAX_SIGNED_URL_SECONDS`. It signs a private asset's URL for `expires_in` whole seconds, from 1 to `CalmLens::CDN::MAX_SIGNED_URL_EXPIRES_IN` (24 hours; `CalmLens::CDN::DEFAULT_SIGNED_URL_EXPIRES_IN`, 15 minutes, by default), and returns `{'url', 'expiresAt'}`. Every resource is served beneath the signed URL; `original` only when signed with `original: true`. `resource:`, `lens:`, `transform:` and `viewer_claims:` aren't signed: they are appended as `cdn.get_asset_url` appends them.
  - The new `info` resource and `cdn.get_asset_info(url, viewer_claims: nil)` read an asset URL's display info: the asset's `id`, `projectId`, `type`, `externalUrl`, `content` (format, size, duration, page count, rendered file, preview and stream) and `availability` (`available`, `age-restricted` or `unavailable`) for the URL's viewer claims, or those given. It sends no API key; a refusal raises the CDN's code, such as `signed-url/expired`.
  - `cdn.serve` takes the same asset options; its resource defaults to `rendered`. `CalmLens::CDN::RESOURCES` lists every resource beneath an asset URL.
  - `CalmLens::ErrorCodes::SIGNED_URL_ORIGINAL_NOT_GRANTED` (`signed-url/original-not-granted`, HTTP 403) is returned for the original beneath a signed URL that doesn't grant it.
  - `CalmLens::MockServerClient` signs asset URLs beneath its `cdn_base_url` with a readable grant, and its CDN serves them: private assets without the API key until the grant expires, the original only when granted, assets by external ID, and `info`. `MockServerClient#fetch_cdn(url)` fetches a mock CDN URL as a browser would, without the API key.
- 7f82656: Each API failure has one error code, named resource first, and `CalmLens::Error#details` tells its cases apart.
  - Invalid requests fail with `validation/invalid-request`; `details['issues']` lists each problem's `path`, `message` and issue `code`, such as `validation/too-big`. `details['path']` is gone.
  - `upload/too-large` (HTTP 413) replaces `upload/file-too-large`, `upload/multipart-image-too-large` and `upload-preset/too-large`, with `details['limitBytes']` and `details['source']` (`plan` or `preset`). The SDK's own size checks fail with it too.
  - `upload/unsupported-type` (HTTP 415) replaces `upload/invalid-mime-type`, `upload-preset/content-type-not-allowed` and `image/unsupported-format`, with `details['source']` (`calmlens` or `preset`). The SDK's own MIME type check fails with it too.
  - `asset/held` (HTTP 423, `details['hold']` `safety` or `copyright`) replaces `asset/safety-held`, `appeal/safety-held` and `copyright/content-held`; `image/too-large` (`details['limit']`) replaces `image/input-limit` and `upload/image-exceeded-max-dimensions`; `auth/permission-denied` (`details['permission']`) replaces `asset/api-key-missing-permission`.
  - Renamed codes: `api-key/invalid`, `api-key/missing`, `api-key/project-mismatch`, `api-key/not-accepted`, `session-token/expired`, `session-token/invalid`, `cursor/invalid`, `filter/invalid`, `ordering/unsupported-field`, `request/unsupported-content-type`, `request/route-not-found`, `server/internal-error`, `viewer-claims/invalid`, `viewer-region/invalid`, `transform/invalid`, `transform-options/invalid`, `upload-payload/invalid`, `upload-part/invalid-number`, `image/invalid`, `hash-list-entry/not-found`, `hash-list-entry/limit-reached`, `support-ticket/not-found`, `upload/website-rate-limit-reached`, `remote-url/not-allowed`, `remote-url/invalid`, `remote-url/unavailable` and `remote-url/too-many-redirects`. Usage limits fail with `usage/free-uploads-exhausted` and `usage/uploads-paused`.
  - `CalmLens::ErrorCodes` follows: `UPLOAD_TOO_LARGE`, `UNSUPPORTED_UPLOAD_TYPE`, `ASSET_HELD`, `IMAGE_TOO_LARGE`, `INVALID_IMAGE`, `INVALID_REQUEST`, `MISSING_API_KEY`, `FREE_UPLOADS_EXHAUSTED`, `UPLOADS_PAUSED`, `UNSUPPORTED_ORDERING_FIELD`, `WEBSITE_RATE_LIMIT_REACHED` and `REMOTE_URL_TOO_MANY_REDIRECTS` are new names; `FILE_TOO_LARGE`, `MULTIPART_IMAGE_TOO_LARGE`, `INVALID_UPLOAD_MIME_TYPE`, `ASSET_SAFETY_HELD`, `APPEAL_SAFETY_HELD`, `COPYRIGHT_CONTENT_HELD`, `DOWNLOAD_PERMISSION_REQUIRED`, `IMAGE_EXCEEDED_MAX_DIMENSIONS`, `IMAGE_INVALID_INPUT`, `IMAGE_UNSUPPORTED_FORMAT`, `IMAGE_INPUT_LIMIT`, `UPLOAD_LIMIT_EXCEEDED`, `SPEND_LIMIT_REACHED`, `MISSING_TOKEN`, `INVALID_ORDERING_FIELD`, `REMOTE_URL_REDIRECT_LIMIT`, `WEBSITE_RATE_LIMIT_EXCEEDED`, `UPLOAD_PRESET_CONTENT_TYPE_NOT_ALLOWED` and `UPLOAD_PRESET_TOO_LARGE` are gone.
  - `CalmLens::MockServerClient` answers with the same codes and details.
- 7f82656: Events say who caused them, the events feed can be filtered, and batch operations can be followed.
  - Every event has `'actor' => { 'type', 'id' }`: a `user` (a person in the portal, or an assistant acting for one), an `api-key`, `automated` moderation or CalmLens itself (`system`), with `id` nil when it was not recorded. It replaces the `decided-by` fact and the per-type ID facts (`reviewer-user-id`, `invited-by-user-id`, `removed-by-user-id`, `changed-by-user-id`, `transferred-by-user-id`, `created-by-user-id`, `revoked-by-user-id`). `CalmLens::WebhookEvent#actor` returns it for a delivery, and the RBS signatures add the `actor` and `actor_type` types.
  - `events.list`, `events.each_page` and `events.each` take `types:` (an Array of event types, sent as one comma-separated value) and `asset_id:`. A cursor belongs to the filters it was issued with, so pass the same ones with each `cursor:`.
  - `assets.batch` returns `{ 'batchId', 'status' => 'queued', 'assetCount' }`, and the `asset.deleted` and `asset.content-removed` events it causes carry a `batch-id` fact.
  - `assets.delete_content` is now `assets.remove_content`.
  - Renamed and split event types: `asset.progress-updated`, `usage.free-uploads-exhausted`, `usage.uploads-paused` (with `resumes-at` in milliseconds), `connector.disabled`, `project.member-left` (no more `left` fact on `project.member-removed`) and `api-key.deleted` (no more `action` fact on `api-key.revoked`). `project.transferred` has `method` (`handover` or `move`) in place of `handover`.
  - Hash matches name `hashListId` and `hashListEntryId`, and hash list entries name their source asset `assetId`. The failure reasons `free-upload-limit` and `spend-limit` are `free-uploads-exhausted` and `uploads-paused`.
  - `CalmLens::MockServerClient` records `actor` (the mock API key for API calls, `automated` for processing, a `user` for `decide`), `enqueue_event` takes an `actor:` (the mock API key when omitted), the events feed filters by `types:` and `asset_id:`, and batches return a batch ID.
- 8f35ca3: Every list pages and sorts the same way, policies are an organisation resource, and lenses can be managed one by one.
  - List methods take `sort:`, a comma-separated list of fields descending when prefixed with `-` (such as `'-createdAt,id'`), in place of `ordering:`, and every page is `{'items', 'nextCursor', 'hasMore'}` (folders also return `ancestors`). `assets.list` filters by folder through `filter:` (`folderId==fldr_…`) and no longer takes `folder_id:`; `assets.search` takes `page_size:` in place of `limit:`.
  - Every list has an iterator: `folders.each`, `hash_lists.each`, `hash_lists.each_entry`, `policies.each`, `lenses.each` and `assets.each_timeline_segment`, beside `assets.each` and `assets.each_child`. Without a block each returns an Enumerator.
  - Policies are read and changed by ID for the API key's organisation: `policies.list` returns a page, `policies.retrieve_assigned` returns the project's policy, and `policies.reset` and `policies.upgrade` replace `policies.apply_preset`. A policy's `preset['mode']` (`live`, `pinned` or `copy`) replaces `preset['own']` and `automaticUpdates`. Policy settings define every category with its `action`, `allowances` and `restrictions`, and rules no longer have `match`.
  - `client.lenses` manages a project's lenses: `list`, `each`, `create`, `retrieve`, `update` and `delete`. Lenses have no `version`: `ensure_lens` and `ensure_lenses` change a lens to the definition sent, and the CDN serves the new definition.
  - Uploads send `wait` in place of `queue`; `assets.upload_part` takes `wait:` to override the choice saved when the upload started. `upload_tokens.sign` takes `expires_in:` in place of `expires_in_seconds:`.
  - Assets list `tags` and `metadata` as empty lists and `visibility` always; moderation fields are `nil` until moderation decides, `raw['hashMatches']` is always a list, OCR's text regions are `classification['ocr']`, and feature results no longer include `stage`.
  - `CalmLens.get_event_fact(event, key)` and `CalmLens.get_event_facts(event)` read an event's facts.
  - The RBS signatures and `MockServerClient` follow all of these.
- b2fb53c: Long audio and video, rendered media and previews.
  - `assets.list_timeline(asset_id:, cursor:, page_size:)` pages through every segment of an audio or video asset's findings timeline in time order, from `GET /v1/projects/:projectId/assets/:assetId/timeline` in the client's project. Pass each page's `nextCursor` back unchanged; cursors are opaque.
  - `classification.moderation.timeline` is `{ 'segmentCount' }` for an audio or video asset with a findings timeline, and `nil` otherwise. `classification.moderation.raw` no longer includes the timeline.
  - `classification.progress` reports `completedSections` and `totalSections` while long media is analysed in sections, and the `asset.processing-progress` event reports the same. The failure reasons include `media-limit` and `spend-limit`.
  - `content.rendered` describes the asset's displayable file (`kind` `image`, `pdf`, `video` or `audio`, with its `format`, `width`, `height` and, for audio, waveform `peaks`), and `content.preview` describes its still image (`width`, `height`, `thumbhash` and `averageColor`). They replace `content.image`. The file's own `width`, `height`, `durationSeconds`, `pageCount`, `perceptualHash` and `perceptualHashQuality` are on `content`, and `content.fileMetadata` is now `content.metadata`.
  - The CDN's new `preview` resource serves the asset's still image: the image itself, a document's first page or slide, a website's first screen, a video's poster frame or an audio waveform. `cdn.get_asset_url`, `cdn.serve` and `cdn.sign_asset_url` accept it, and it takes lenses and transforms. `original`, `hls`, `embed`, `placeholder` and `info` refuse a lens or transform before sending; the `rendered` resource takes them only when it is an image, and the CDN answers `asset/invalid-transform` otherwise, and `asset/no-rendered-version` for a resource the asset doesn't have.
  - `MockServerClient` serves the timeline endpoint (empty, as the mock analyses no media), fills `content.rendered` and `content.preview` for each asset type, serves the `preview` and `rendered` resources as the CDN does, withholds every resource and the timeline while a safety hold is on, and gives mock assets a `nil` progress and timeline.
  - Audio and video can be up to 2 GiB when sent in parts, whether `assets.create` and `assets.classify` split a large file or you use the multipart part API; one request still takes up to 50 MiB. Before billing is set up, the API keeps every audio and video upload to 50 MiB and answers `upload/file-too-large`.
- 401e477: `CalmLens::MockServerClient` filters assets like the API: only the documented asset fields and the `==`, `!=`, `>`, `>=`, `<`, `<=`, `=in=` and `=out=` operators, with any other field or operator, such as `=like=` or `=gt=`, refused with `validation/invalid-filter` (HTTP 400). `*` wildcards ignore case, a number field needs a number, and a comparison never matches a missing value.
- 4bcaf59: `CalmLens::MockServerClient` filters `tags` like the API: only `=in=`, an asset with any of the tags, and `=out=`, an asset with none of them, including one without tags. Any other operator on `tags`, such as `tags==homepage`, is refused with `validation/invalid-filter` (HTTP 400).
- 7f82656: Moderation outcomes are reported as statuses, reviews no longer carry personal data, and uploads take tags.
  - `classification.status` is `queued`, `processing`, `completed` or `failed`. `queued` replaces `pending`: the asset is waiting for its content, such as a multipart upload still receiving parts, or for its turn. An asset is settled once it is `completed` or `failed`.
  - `assets.wait_for_decision` returns once the asset is settled, and keeps waiting while it is `queued` or `processing`, even when a reviewer has already decided it. A failed asset is returned with its `classification.failureReason`. `CalmLens::Assets::SETTLED_STATUSES` lists the settled statuses, replacing `PENDING_MODERATION_STATUS` and `FINISHED_PROCESSING_STATUSES`.
  - Each review in `classification.moderation.manualReviews` has `decidedBy` (`{ 'type', 'id' }`, with `type` `user` or `api-key` and the user's or API key's ID) and `applied`, which replaces `appliedToAsset`. Reviews no longer include `reviewerName` or `reviewerEmail`.
  - `classification.moderation.automatedStatus` (`allowed`, `limited`, `age-restricted`, `blocked` or `purged`) replaces `automatedAction`, and is absent before a decision.
  - Each regional decision in `classification.moderation.regions` has a `status` (`limited`, `age-restricted`, `blocked` or `purged`) in place of its `action`.
  - `classification.moderation.linkSafety.links` lists the checked links that take the link-safety action, each with its `url`, `finalUrl`, `redirects`, `source`, `verdict` and `evidence`, in place of their indexes.
  - A category's `source` names the deciding allowance or restriction rules as `indexes`, the decisive rule first, in place of a single `index`.
  - Assets no longer include `classification.labels`, `classification.moderation.testCategoryActions`, `classification.moderation.testRegionalActions`, `processingOptions` or the policy-condition answers in `classification.moderation.raw.categories`. `processing_options:` remains an upload option. The RBS signatures drop the `classification_label`, `processing_options` and `processing_features` types and add `review_actor`.
  - `assets.create`, `assets.classify` and `text.classify` take a `tags:` option, an Array of Strings, which the asset keeps in `tags`.
  - Event facts: `asset.region-restricted` reports `status` (`limited`, `age-restricted`, `blocked` or `purged`) in place of `action`, `asset.link-flagged` reports `link-status` (`limited`, `age-restricted` or `blocked`) in place of `link-action`, and `asset.review-requested` reports `automated-status` in place of `automated-outcome`. The asset snapshot's `classification.status` is `queued` where it was `pending`.
  - `CalmLens::MockServerClient` follows: an open multipart upload is `queued`, reviews (through `assets.decide` or `decide`) record `decidedBy` as the mock API key with `applied: true`, decided assets carry `automatedStatus`, created assets keep their `tags`, and assets no longer include `processingOptions`.
- a3c2fb3: Requests that fail with HTTP 500 (`misc/internal-error`) are retried like other transient errors, with the same backoff and idempotency keys; a 501 still isn't. The `asset/no-rendered-version` error code is available for a CDN request for a rendered version an asset doesn't have. The mock client signs viewer claims into signed URLs as the API does, gives an `asset.<status>` event the status it announces, and records an API key's decision with `decided-by` set to `api-key`.
- d840aa4: Adaptive streaming of audio and video (preview), and an embed page for every asset.
  - The CDN's new `hls` resource serves an audio or video asset's adaptive stream, its HLS master playlist at `/hls/index.m3u8` (a signed asset URL covers every playlist and segment beneath `/hls/`), and the new `embed` resource serves an HTML page at `/embed` that shows any asset, as a viewer for its type, for an iframe. `cdn.get_asset_url`, `cdn.serve` and `cdn.sign_asset_url` accept both, and `CalmLens::CDN::RESOURCES` lists every resource. Neither takes a lens or transform; the SDK refuses one with `sdk/invalid-argument`, as it does for the original.
  - `content.hls` describes the stream once one is prepared (its `renditions`, each with `kind`, `width`, `height`, `bandwidth` and `codecs`), and is `nil` for other assets, until then, once the content is removed and while the asset is held. The RBS signatures add `asset_hls` and `asset_hls_rendition`.
  - `processing_options: { features: { streaming: { enabled: } } }` turns streaming on or off for an upload; left out, the project's setting decides.
  - `MockServerClient` prepares no stream, so `content.hls` is `nil` and it answers `asset/no-rendered-version` for the `hls` resource; it serves an embed page for every asset it may deliver.
- f5c796b: Test scenarios can declare person and face detection results: `'detections' => { 'people' => [...], 'faces' => [...] }` lists boxes (`'box' => [left, top, width, height]` as Integers in basis points of the image, 0 to 10000) with an optional Integer `'confidence'` (0 to 100), each face optionally with an `'age'` (`'adult'`, `'minor'` or `{ 'low' => 30, 'high' => 40 }`), or `'unavailable'` to report the feature as not evaluated. A list holds at most 32 entries, and a detection key given twice (for example as a String and a Symbol) raises `sdk/invalid-argument`. `CalmLens::TestInputs::PRESETS` adds `:one_face`, `:no_face`, `:adult_face`, `:minor_face` and `:group`. Assets and event snapshots carry `classification.testInput`, and `CalmLens::MockServerClient` reports the person and face detection an image upload turned on, finding nobody, and never marks an asset as a test input.
- d9b5400: Text codes and test images from `CalmLens::TestInputs.generate_text_code` and `paint_image` now use the current signed format, which CalmLens requires. CalmLens recognises a text code only as the whole submitted text, and a test image only as the whole upload, in projects with "Recognise test inputs" turned on. Codes and images made by earlier versions are no longer recognised.

## 0.20.0

### Minor Changes

- e1b32c3: Structured transform options are checked against the image transform schema before a CDN or signed URL is built: an unknown option (such as the earlier `{ type: "imageTransform", options: { ... } }` shape) or an invalid value (such as `width: 0` or `format: "bmp"`) fails with `sdk/invalid-argument`, naming each option, instead of building a URL the CDN refuses. Selector strings are passed to the CDN unchanged.

  Every SDK refuses an upload whose type CalmLens can't moderate (anything other than an image, audio, video, text, document or web page, such as `application/zip`) with `upload/invalid-mime-type` before sending it, as the API does.

  An option given as `null` (`None` in Python, `nil` in Ruby) is left out of the request, as if omitted, unless the API takes `null` for it, such as `description` to clear it or `folderId` for the project root. Passing `viewer_claims=None` to `create_signed_url` now works. In Java and Rust, `UpdateAsset`'s name is a plain optional string, since a name can't be cleared.

  The mock clients answer more like the API: they refuse `metadata` that isn't a list of `{ id, value }` items and `null` for fields the API refuses it for with the same `validation/...` error, refuse the same upload types, and their CDN refuses a transform it can't read (`asset/invalid-transform`) or whose options are invalid (`asset/invalid-transform-options`).

- 244ef8e: `CalmLens::MockServerClient#fail_next_request` raises `sdk/invalid-argument` when `details:` or `retry_after:` is given with `transport-error`, `timeout` or an exception, which they don't apply to. The mock's `project_id:` is documented as defaulting to `project-1`.

## 0.19.0

### Minor Changes

- e5f6372: Images can be uploaded in parts at any size up to 20 MiB, down to one final part: `upload/multipart-image-too-small` is gone. In every SDK, `assets.create` and `assets.classify` upload content larger than the part size (`partSizeBytes` in JavaScript, Java and PHP, `part_size_bytes` in Python, Rust and Ruby, `PartSizeBytes` in Go; 8 MiB by default, from 5 MiB to 64 MiB) in parts when its size is known and it can be read again: each part has its own idempotency key (`<key>:part-<n>`) and is retried on its own, and calling again with the same `idempotencyKey` resumes the upload. Content in parts can be up to each type's limit, so images up to 20 MiB no longer need manual parts.
- d2278ac: The events list response includes `excludedTypes` in every SDK: the event types the API key lacks the permission to receive (`ExcludedTypes` in Go, `excluded_types` in Rust, `excludedTypes()` in Java). Each SDK's offline mock returns an empty list, because its key holds every permission.

  `CalmLensServerClient` and `CalmLensAppClient` in the JavaScript SDK refuse an option a method doesn't take, such as a misspelt `externalId`, with `sdk/invalid-argument` naming the key before sending anything, as the Ruby, PHP and Python SDKs do. The app client also refuses options its upload preset sets, such as `folderId`.

- df1539e: Breaking: a transform is now one set of image options, applied in one pass. Pass the options themselves, such as `{ width: 1024, format: "png" }`, where you passed `{ type: "imageTransform", options: { ... } }` or a list of steps; lenses take `transform` options in place of a `transforms` list. CDN URLs put a lens and its extra options in one path segment, such as `/rendered/@thumbnail,width=64`, and options in the URL replace the lens's own. Selector strings containing `/` or starting with `@` are refused with `sdk/invalid-argument`.
- 230efd9: The PHP SDK works with Guzzle 7 and Guzzle 8 (with Guzzle PSR-7 2 or 3 and Guzzle Promises 2 or 3), so it installs in Laravel 13 applications.

  The Ruby, PHP and Python SDKs refuse an option a method doesn't take, such as a misspelt `externalId`, with `sdk/invalid-argument` before sending anything; Python checks an options dict against the method's keyword arguments. `text.classify` without text fails with `sdk/invalid-argument` in every SDK, where it gave `upload/invalid-payload`.

  Every SDK refuses one-request content whose size it knows and that is over the upload limit with `upload/file-too-large` before sending it: images over 10 MiB, audio and video over 50 MiB and other files over 5,000 MiB. Every SDK's error codes include `image/invalid-input`, `image/unsupported-format` and `image/input-limit`.

  The JavaScript SDK's main, `/server` and `/app` entry points load no other package at runtime, so `calmlens/app` works from an import map without a bundler.

- 9abfeaa: Paint signed test images in every SDK: a scenario, preset or signal becomes a test image that survives JPEG, WebP and resizing, returned as PNG bytes ready to upload together with its RGBA pixels. Python `calmlens.testing.paint_test_image`; Go `calmlenstest.PaintTestImage`; Rust `calmlens::testing::paint_test_image`; Ruby `CalmLens::TestInputs.paint_image`; Java `TestInputs.paintTestImage`; PHP `CalmLens\Testing\TestInputs::paintTestImage`. Each SDK paints the same pixels as the JavaScript SDK's `paintTestImage` and rejects a scenario too large for a test image with `sdk/invalid-argument`.
- a70206c: Generate signed test inputs in every SDK: text codes for a scenario, preset or category, and audio and video test phrases, from a project's test input key. Python `calmlens.testing.generate_test_text_code` and `generate_media_test_code`; Go `calmlenstest.GenerateTestTextCode` and `GenerateMediaTestCode`; Rust `calmlens::testing::generate_test_text_code` and `generate_media_test_code`; Ruby `CalmLens::TestInputs.generate_text_code` and `generate_media_code`; Java `TestInputs.generateTestTextCode` and `generateMediaTestCode`; PHP `CalmLens\Testing\TestInputs::generateTestTextCode` and `generateMediaTestCode`. Each SDK produces the same codes as the JavaScript SDK's `calmlens/test-inputs` and rejects invalid scenarios with `sdk/invalid-argument`.

### Patch Changes

- 27862d5: `waitForDecision` waits at most 2 seconds between checks, down from 5, so it returns sooner after a decision is made. It still checks again after 0.5 seconds, waits 1.5 times longer each time and stops at the same timeout.

## 0.18.3

### Patch Changes

- 136292e: Assets carry link safety (preview) results in their types: `classification.linkSafety` lists each link CalmLens checked, where it leads and its verdict, and `classification.moderation.linkSafety` gives the action your policy took on those links.

## 0.18.2

No changes in this release.

## 0.18.1

### Patch Changes

- 34a8932: CDN URLs write viewer claims as `region` then `ageConfirmed`, whatever order you pass them in, so every SDK builds the same URL for the same claims. A placeholder's error message now says only what it rejects: a lens or a transform.

## 0.18.0

No changes in this release.

## 0.17.1

### Patch Changes

- edb65a0: Every SDK is released at the same version.

## 0.17.0

### Minor Changes

- 2e04da8: Assets have `classification.failureReason`, which says why processing failed while `classification.status` is `failed` (such as `duration-limit` or `unsupported-format`), and is `null` otherwise. The `asset.failed` event carries the same value in its `failure-reason` fact. The in-memory mocks give a failed asset `processing-error`. The JavaScript SDK exports the `AssetClassificationFailureReason` type.
- 4f80e37: Assets have `content.fileMetadata`, the descriptive metadata embedded in an uploaded image: `capturedAt` (ISO 8601, with a UTC offset only when the file records one), `cameraMake`, `cameraModel`, `lensModel`, `software`, `creator`, `copyright`, `digitalSourceType` (the IPTC code the file declares, such as `digitalCapture`), `containsLocation`, which says whether the uploaded file embedded GPS coordinates, and `location` (`latitude` and `longitude`). It is read-only, separate from your own `metadata`, and `null` when the image declares none, for other asset types, once the content is removed and while the asset is held.

  Uploads take `processingOptions.storeSensitiveMetadata`, which overrides the project's `storeSensitiveMetadata` setting. It is off by default: embedded image metadata (EXIF, XMP and IPTC) is removed before the image is stored, `checksums` and `sizeInBytes` describe the stored file, and `fileMetadata` leaves out `creator` and `location`. When it is on, the image is stored as uploaded and `fileMetadata` includes them.

  The in-memory mocks give assets `fileMetadata: null`. The SDKs export `FileMetadata` and `FileMetadataLocation` types (Go, Java, Rust and Python; JavaScript exports `FileMetadata`), and the typed processing options gain `storeSensitiveMetadata`.

- e460921: Breaking: an asset's picture is one field, `content.image`, with `width`, `height`, `thumbhash`, `averageColor` and `perceptualHash`. It replaces `content.image` (size and perceptual hash) and `content.previewImage`. For images, the width and height are the original upload's. For documents and websites, they are the page image's. The JavaScript SDK exports the `AssetImage` type, which replaces `ImageData` and `PreviewImage`. `CalmLensMedia` sizes itself and shows its placeholder colour from `content.image`.
- 11d0d81: CDN URL builders take a `placeholder` resource: a small blurred PNG of the asset that the CDN serves publicly for every asset, private ones included, whatever its moderation status, for example in place of an age-restricted image. It takes no lens, transform or `ageConfirmed`, and passing one is rejected with `sdk/invalid-argument`, as is an unknown resource.

  The JavaScript SDK exports `getAssetUrl` from `@calmlens/sdk/app` and `@calmlens/sdk`. It builds the same CDN URLs as the server client's `cdn.getAssetUrl` from a project ID, with no API key and no request, so it works in browsers.

- 33e0087: Read `automatedAction`, `source`, `rule`, `flaggedCategories`, `regions` and policy-adjusted `categories` directly from `classification.moderation`. Detection findings move into `moderation.raw`, and `explanationComplete` replaces `policy.evidence`. Allowed automated actions are explicitly `allow`. The `policy` and `decision` wrappers and aggregate moderation scores are removed. Offline mock responses use the same structure. Go preserves the moderation response's complete JSON in `Extra`, reserving `Raw` for detection findings.
- 7fa8620: `Lens` no longer includes `userId`.
- 2b11c12: Breaking: an asset's moderation outcome is now `classification.moderation.status`: `pending`, then `allowed`, `age-restricted`, `blocked` or `purged`. It replaces `classification.moderation.decision` and `classification.moderation.action`, and filters use `classification.moderation.status`. Manual reviews record their `decision` as one of the four decided statuses and no longer have an `action`. Policy actions are `allow`, `age-restrict`, `block` and `purge`; `flag` is removed.

  Webhook and event types `asset.flagged`, `asset.approved` and `asset.rejected` are replaced by `asset.classified` and one event per status: `asset.allowed`, `asset.age-restricted`, `asset.blocked` and `asset.purged`. Event asset snapshots carry `classification.moderation.status`, and the `moderation-action` and `review-action` facts are replaced by `moderation-status` and `decided-by`.

  Waiting for a decision returns once the status is no longer `pending`. Mock clients take the new statuses as outcomes, and `purged` removes the content.

  CDN URL builders take an `ageConfirmed` option that adds `ageConfirmed=true`, so a public age-restricted asset can be served from its public URL where your app has already decided the viewer may see it. Without it, age-restricted assets need a signed URL or an API key.

- dd08099: CalmLens IDs now name the kind of object they identify: a prefix, an underscore and 20 letters and digits, such as `proj_8fK2mQx7Lp4NvB3tRz9Y` for a project, `asset_5Gm2Rk8XqT3wLp9VbN4c` for an asset and `fldr_7Nc4Wq2Lm8Xt5Rk9Bv3P` for a folder. The in-memory mocks mint IDs the same way, and their ID option (`createId`, `create_id` or `CreateID`) now receives the prefix of the object it names (`asset`, `fldr`, `hl`, `hle`, `lens`, `evt` or `rev`). The mocks' `assets.batch` refuses an ID that is not an asset ID with `validation/invalid-format`, as the API does.
- af0bb68: Uploads no longer take `processingOptions.flaggedContentPolicy`: the project's moderation policy decides every asset, with its allowances and restrictions. The typed processing options drop it (Go, Java, Python, Ruby and Rust remove the `FlaggedContentPolicy` type), and `classification.moderation.source` no longer reports `asset-override` (Go drops `DecisionSourceAssetOverride`). JavaScript exports the policy action type as `PolicyAction` instead of `FlaggedContentAction`.
- 64e9180: Asset reviews no longer include `reviewerUserId`, and hash lists and hash list entries no longer include `createdByUserId`.
- 8cc1cae: Add `client.assets.batch(asset_ids:, operation:)`, which deletes up to 500 assets (`'delete'`) or removes their stored content (`'remove-content'`) in one request and returns `{ 'queued' => true }`. It sends `POST /projects/:projectId/assets/batch`. Every asset must exist in the project and the API key needs `assets:delete` for its folder, or the request fails (`asset/not-found`, `auth/permission-denied`) and nothing is queued; once queued, the work runs in the background and records `asset.deleted` or `asset.content-removed` for each asset. The method refuses an empty list, more than 500 IDs, an empty ID or an unknown operation with `sdk/invalid-argument` before sending, and is not retried. The new `auth/permission-denied` error code is available as a constant. `MockServerClient` validates the batch like the API and applies it at once.
- 58840e7: Adds `assets.decide(asset_id: ..., decision: ..., note: ...)`, with `confirm_purge: true` for purges, which records a reviewer's decision with a note and returns the asset. Every list now pages with cursors: `folders.list` takes `cursor`, `page_size` and `ordering` (by `name` or `createdAt`) instead of `page_index`, `sort` and `direction`, and returns `items`, `ancestors`, `nextCursor`, `hasMore`, `pageSize` and `ordering`. `hash_lists.list` takes `cursor` and `page_size` and returns one page. `events.list` and `each_page` take `cursor` and `page_size` instead of `after` and `limit`, and pages return `items` and `nextCursor` instead of `events` and `cursor`. An unreadable events cursor is `validation/invalid-cursor`. The testing client implements `assets.decide` with the API's validation and the new list shapes.
- 105ccc2: Assets can now have the moderation status `limited`, set by the new `limit` policy action, and reviewers can decide `limited`. A `limited` asset is delivered exactly like an `allowed` one, from the same URL; it is marked so your app can reduce its reach, such as keeping it out of recommendations, trending and notifications, ranking it lower or collapsing it. The new `asset.limited` event reports the decision. `CalmLens::MockServerClient` accepts `limited` as a `queued_outcome:`, `analyzed_outcome:` and `decide` decision, and its CDN serves limited assets like allowed ones.
- 958be0d: `CalmLens::MockServerClient` takes an `api_key:` from `MockServerClient.create_api_key(grants)`. Its CDN now answers like the real one, with JSON error bodies: blocked, purged and failed assets, and assets whose content was removed, return `403` with `asset/not-available`, and a private asset, or a public age-restricted one requested without `age_confirmed: true`, returns `403` with `asset/api-key-missing-permission` unless the key has an `assets:download` grant. The default key has no grants, so pass a key with one to read private content. `decide(asset_id, decision)` applies a reviewer's decision and adds the matching `asset.<decision>` event, and `assets.wait_for_decision` takes no real time.
- 7c7f2a7: Breaking: `CalmLens::MockServerClient` takes a `moderate:` callable in place of `queued_outcome:` and `analyzed_outcome:`. It receives a `CalmLens::MockModerationInput` with the stored asset, its content (`bytes`, and `text` for plain-text uploads), the trigger (`upload`, `retry` or `complete`) and whether CalmLens would queue the work, and returns a status or a decision built with `CalmLens::MockDecision.of(status)`, whose `flag(category, score, qualifiers)` and `not_evaluated(category)` fill in the asset's full moderation report, checking every category, qualifier and score. Uploads now add `asset.uploaded`, `asset.classified` and the automated `asset.<status>` or `asset.failed` events. `complete_processing(asset_id, decision = nil)` finishes a pending asset as CalmLens would. `fail_next_request` fails one request at a time, takes `details:` and `retry_after:` for API errors and rejects unknown operations; the mock's `max_retries:` defaults to 0. Recorded requests carry their response `status`, their paths have decoded segments, and `clear_requests` forgets them. `enqueue_event` with an `asset_id:` attaches the asset's snapshot, and `decide` refuses `pending` and `failed`.
- 6232efc: The Ruby client now behaves like the other CalmLens SDKs:
  - Retries wait 0.5 seconds and twice as long each time (up to 8 seconds), half of each wait random. A `Retry-After` in seconds or as an HTTP date replaces the wait, `0` retries at once and one over 60 seconds is returned instead of waited out. `cdn.serve` now retries like a read and returns the last response.
  - A redirect fails with `sdk/http-error` and its 3xx status and is never followed or retried.
  - New `upload_timeout:` and `max_response_bytes:` client and per-call options. A response whose `Content-Length` is over the limit fails with `sdk/response-too-large` before it is read.
  - An empty or non-JSON successful response fails with `sdk/invalid-response`, as does an upload answered without an asset. Deletes return `nil` for an empty response.
  - `Error#details` is the API's details with its `traceId`, or `nil` when there are none; it no longer carries `network`. `retry_after` is whole seconds.
  - `assets.each`, `assets.each_child` and `events.each_page` raise `sdk/invalid-response` (with `details['cursor']`) when a page with more to follow repeats a cursor, instead of looping.
  - Streams of unknown length, such as pipes, are uploaded with chunked transfer encoding; `size_in_bytes:` is no longer required.
  - Identifiers in paths are encoded like `encodeURIComponent`, and the User-Agent is `calmlens-ruby/<version> (ruby/<version>)`.
  - Idempotency keys are checked by the API, which accepts spaces inside a key.
  - Concurrent `ensure_lens` calls for the same definition send it once, whatever the order of its keys.
  - Webhooks: `CalmLens.verify_webhook_request` and `parse_webhook_event(headers:)` read the headers from a Hash (any case, repeated values joined), `Net::HTTPHeader` or a Rack env. Parsing checks the types of the known fields and keeps unknown top-level fields in `WebhookEvent#fields`; `WebhookEvent#to_payload` returns the whole body. `CalmLens.test_webhook_event?` recognises test sends.
  - `MockServerClient` follows the API more closely: validation errors with `details['path']`, scoped list cursors, multipart and idempotency rules in the API's order (a key is read without surrounding whitespace, as HTTP sends it), lifecycle events, reviewer purges with reason `requested`, lens conflict details, folder-scoped grants, CDN cache and protection headers and a ThumbHash placeholder. New `fail_next_request`, `api_key_grants=` and `MockServerClient.sign_upload_token`.
- 3e9c422: Follows the CalmLens API v1 contract:
  - `assets.list` and `assets.each` request `GET /v1/projects/{project_id}/assets`.
  - Sort directions in `ordering` are lowercase: `'asc'` and `'desc'`.
  - API errors no longer carry `traceId` in `details`. `request_id` comes from the `X-Request-Id` header, or from the error body's `requestId`. `details` is the body's object as sent.
  - `CalmLens::ErrorCodes` includes the validation codes and the new route, internal, authentication, search, transform, remote URL, copyright and permission codes.
  - Webhook bodies and `CalmLens.to_webhook_event_payload` use the same flat shape as `events.list` items: `{ id, projectId, type, severity, title, description, assetId, asset, facts, createdAt }`, without a `data` envelope.
  - `CalmLens::WebhookEvent` has the members `id`, `project_id`, `type`, `severity`, `title`, `description`, `asset_id`, `asset`, `facts`, `created_at` and `payload` (the body as received). `data` and `fields` are removed.
  - Listed events no longer include `userId`, `notify`, `updatedAt` or `readAt`; `description`, `assetId` and `asset` are nil when absent.
  - Assets no longer include `userId` or `content.safetyTest`.
  - `folders.list` no longer takes `search_all`, `ids` or `resolve_only`, and returns 50 folders by default.
  - `MockServerClient` follows the same contract: error bodies carry `requestId` and a `details` object, unknown routes answer `misc/route-not-found`, invalid `ordering` entries answer `validation/invalid-value`, and every cursor list defaults to 50 items.
- 454706c: Uploads and text classification take `authorId` and `context`: who wrote the content and the earlier posts of its conversation, oldest first, each with an optional author ID. CalmLens moderates only the content and uses the earlier posts to read who it addresses and whether it quotes, reports, counters or mocks something. The SDKs send only the posts CalmLens uses, the most recent 5 that fit in 2,000 characters, and export the rule that picks them. Assets return `authorId` and the `context` used, which is `null` once the content is removed. The offline mocks store both and drop the context with the content.
- 17cdb9b: CDN methods, signed URL creation and media widgets accept optional `viewerClaims` containing `region` and `ageConfirmed`. These replace the separate region and age options. The CDN defaults to the connecting country and no age confirmation, including authenticated requests. Customers determine the assertions; CalmLens applies content restrictions without independently verifying them.

  Asset retrieval returns stored moderation results without a request-specific `delivery` object or region parameter. Pass viewer context on the CDN request instead. Raw HTTP supports a JSON query parameter or `X-CalmLens-Viewer-Claims` header. Age-restricted delivery without confirmation returns `viewer/age-confirmation-required`; private access remains a separate requirement.

- 958be0d: New helpers build signed webhook deliveries for testing a webhook handler, as the JavaScript, Python and PHP SDKs already do. `CreateWebhookHeaders` (Go), `create_webhook_headers` (Rust), `CalmLens.create_webhook_headers` (Ruby) and `CalmLensServerClient.createWebhookHeaders` (Java) return the `content-type`, `x-calmlens-delivery`, `x-calmlens-timestamp` and `x-calmlens-signature` headers for a body. Ruby's `CalmLens.to_webhook_event_payload` and Java's `CalmLensServerClient.toWebhookEventPayload` convert an event from `events.list` to its delivery body.

### Patch Changes

- 6d65133: Event facts' `url` is now a stable link that opens the item in the CalmLens portal, such as `https://calmlens.com/go/asset/<asset-id>`, in webhook payloads and the events feed. The in-memory mocks give asset facts the same links.
- e4e9894: `CalmLensMedia` shows the CDN placeholder for private assets and signed URLs too, since the CDN serves every asset's placeholder publicly. It sends only viewer claims that differ from the defaults (a `region`, or `ageConfirmed: true`), so `ageConfirmed: false` no longer makes the CDN's responses private and uncacheable, and placeholder URLs carry only the region. The mock clients serve private assets' placeholders without `assets:download`, as the CDN does.
- 1e59923: The mock clients' `cdn.serve` now sends `Cache-Control` as the CDN does: `public` only when anyone may see the asset (including a public age-restricted asset requested with `ageConfirmed`), otherwise `private`, with `max-age=31536000, immutable` for images and `max-age=3600` for other content. JavaScript and Python previously sent `private, no-store` or `public, max-age=31536000`; Go and Ruby sent no `Cache-Control`.
- 97b991b: `MockServerClient` list filters accept `=in=` and `=out=` with a `(value,value)` list, and `=gt=`, `=ge=`, `=lt=` and `=le=`, like the API and the other SDKs' mocks.
- 91cd4a1: The `CalmLens::MockServerClient` in-memory API answers `folders.create` with `201 Created`, as the API does (it answered `200`).
- 92bf5db: `MockServerClient.assets.search` matches every word of the query in any searchable field and returns the API's keyword scores, matched fields and ranking. Mock list filters accept parentheses, with `;` binding tighter than `,`. The default mock clock gives assets created in a row increasing `createdAt`, so lists, cursors and search order them predictably. `CalmLens::Error#retryable?` is true for `sdk/transport-error`, `sdk/timeout` and `idempotency/request-in-progress` whichever error class carries them, and for `429`, `502`, `503` and `504`.
- 958be0d: Creating a signed URL now fails with `sdk/invalid-argument` before sending anything when the API would reject it: a resource other than `original` or `rendered` (a placeholder needs no signed URL), a lens or transform on the `original` resource, or a lifetime that is not a whole number of seconds from 1 to 86400 (24 hours). The longest lifetime is available as `MAX_SIGNED_URL_SECONDS` in Rust and Java, `MaxSignedURLSeconds` in Go, `CalmLens::Assets::MAX_SIGNED_URL_SECONDS` in Ruby and `CalmLens\Assets::MAX_SIGNED_URL_SECONDS` in PHP.

## 0.1.1

### Patch Changes

- 9da6766: Document image-owned OCR text in `content.extractedText` and the additional text moderation pass in the image’s combined report. Update the Java marketplace example to retrieve and remove image text without child assets.
