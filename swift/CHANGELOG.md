# @calmlens/sdk-swift

## 0.81.0

### Minor Changes

- ea6538c: Policy rules and category actions take `review`, which also sends matching content to the human review queue, whatever the action does with it meanwhile. A category's result has `review` when it did, and such a review's reason is `policy`.

## 0.80.3

### Patch Changes

- 80f2ddc: Brings the changes in 0.80.1 to every language. 0.80.1 and 0.80.2 were published only for Go and the CLI.

## 0.80.2

### Patch Changes

- 0859b2b: Brings the changes in 0.80.1 to every language. That version was published only for Go and the CLI.

## 0.80.1

### Patch Changes

- d350713: Large files use less memory. JavaScript uploads of a `Blob` or `File` are sent without being read into memory first, and `calmlens import` downloads originals to a temporary file. The Swift server SDK streams uploads from files and streams, and downloads straight to a file.

## 0.80.0

No changes in this release.

## 0.79.2

### Patch Changes

- 75aa98f: "Reviews by CalmLens" under the reviews widget opens a page about reviews; it opened the one about comments. It and "Comments by CalmLens" carry a `utm_source` naming the widget, `reviews-widget` or `comments-widget`, and nothing about your site. `COMMENTS_BRANDING_URL` includes the tag. Hiding the links works as before.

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

- d47a33a: Add `CalmLensAudio` for SwiftUI, Jetpack Compose and React Native, which plays an audio asset from its URL with its waveform and captions. `CalmLensTextViewer`, `CalmLensSpreadsheetViewer` and `CalmLensDocumentViewer` are now `CalmLensText`, `CalmLensSpreadsheet` and `CalmLensDocument`; the old names are deprecated and still work.
- c913f47: In SwiftUI, Jetpack Compose and React Native, `CalmLensAudio` is now played and sought along its waveform, and `CalmLensAsset` plays audio the same way when you give it no player or `onOpen`. Add `CalmLensWaveform` and `CalmLensFilmstrip`, which control your own player and can trim a clip. Add `CalmLensCropper`, which chooses what part of an image to keep, with `cropTransform` to deliver it cropped, and `CalmLensPageStrip`, which shows a PDF's pages to pick from, put in order and leave out. Show your own icons with `CalmLensIcons`: `.calmLensIcons(_:)` in SwiftUI, `LocalCalmLensIcons` in Compose and `icons` in React Native.
- d0863bf: The server SDKs send a large file's parts several at once, each with a checksum, and a retry with the same idempotency key sends only the parts that are missing. Send your own SHA-256 checksum with an upload, or with a whole multipart file, to have the content checked when it arrives, and use the parallel parts option to send parts yourself in any order. `upload.expiresAt` says when an unfinished upload closes. Upload tokens can now set the asset's name, visibility, processing options, moderation policy, metadata and tags, and limit the file's size and types.

  Moderate an upload with a policy of your choice by passing `policyId`, which overrides the uploader's and the project's policy, and read it from the asset's `policyId`.
- da5ce36: Upload with `returnExisting` to get the asset an `externalId` already has instead of an error, and move an asset to a folder by its path with `folder`.
- 829d9ac: `CalmLensBackgroundUploads` uploads files on iOS while the app is suspended or after iOS closes it, and returns their results at the next launch. `CalmLensPhotoEditor(background: true)` uploads its photos this way.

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

- `CalmLensChat` in SwiftUI, Jetpack Compose (`com.calmlens:calmlens-android`) and React Native (`@calmlens/react-native`) shows voice messages, reactions and your own notes on a message, and can start with text in the message box.
- ba26c07: Private threads: conversations that only the authors you list can read and post in.
  - `threads.create` takes `visibility: "private"` and `members`, and `threads.update` replaces the members.
  - `threads.delete` deletes a thread with its posts and their uploads.
  - Posts in a private thread can carry audio, such as voice messages.
  - Author tokens can say that the reader's age is confirmed, which lets confirmed adults send and open age-restricted messages in private threads.

### Patch Changes

- 1df459a: A picture in `CalmLensChat` that comes without a width and height takes its own shape once it has loaded, instead of a fixed frame, in SwiftUI, Jetpack Compose and React Native.
- 1df459a: On iOS, pictures wider than their tile in the comments, reviews and media picker widgets no longer cover the buttons beside them, the report dialog has a solid background, and a widget in a `ScrollView` scrolls its field into view above the keyboard.

## 0.65.0

### Minor Changes

- 036855d: Four preview widgets, for SwiftUI, Jetpack Compose (`com.calmlens:calmlens-android`) and React Native (`@calmlens/react-native`):
  - `CalmLensChat` shows a conversation and message box on your own chat service, with held, covered and refused messages handled.
  - `CalmLensReportDialog` asks what's wrong with a post, message or person.
  - `CalmLensPhotoEditor` lets people add, remove and reorder profile photos.
  - `CalmLensReviewQueue` lets your reviewers decide waiting content in your own admin screens.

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

No changes in this release.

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

- c8a59f8: Choose the comment order and attach pictures or videos to native comments and replies. Native uploaders and comments read their site's theme. SwiftUI and Android show PDFs, text and spreadsheets inline. React Native adds live comments, a media picker, responsive images, video and asset viewers.
- 1654c6b: Move from sites to projects. Configure origins, native apps, comments and themes through the project's platform settings. Pass a project ID to comments and media picker widgets. Server clients use their configured project for commenter tokens, picker tokens and comment imports. Remove site IDs from uploaders, asset operations and custom domains. Use an optional thread namespace to separate discussions that share a key.
- 223f1a2: Swift server SDK. The Swift package adds `CalmLensServer`, a server client (`CalmLensServerClient`) for Vapor, Hummingbird and other server-side Swift apps on Linux and macOS. It covers every API resource with typed models, and also handles:
  - Retries, timeouts and deadlines
  - Pagination (`assets.iterate` and the other iterators)
  - Uploads in parts
  - Typed errors (`CalmLensError` with its `kind`)
  - Signed upload and commenter tokens
  - Signed CDN URLs
  - Webhook verification (`Webhooks.parseEvent`)

  `CalmLensTesting` adds `MockServerClient`, an offline in-memory API for tests.

## 0.49.0

### Minor Changes

- 321b203: Native app SDKs. `com.calmlens:calmlens-android` adds Jetpack Compose views for comments (`CalmLensComments`), uploads (`CalmLensUploader`) and assets (`CalmLensAsset`) over the Java SDK's app client, which now runs on Android 8 (API 26) and later. The new Swift package (`CalmLens` and `CalmLensUI`, iOS 16 and macOS 13) has the same app client and SwiftUI views. `@calmlens/react-native` shows those native views in React Native apps built with Expo 57 or later (a development build, not Expo Go). App SDKs never hold an API key: uploads use upload tokens and comments use commenter tokens your server signs. The views show a notice in place of the comment box for suspended or banned readers, take the app's own file picker, video player (`player`, `renderPlayer`) and colours (`CalmLensStyle`, `theme`), and replace an expired signed asset URL with a fresh one from `onExpired`. `CalmLensMediaPicker`, on every platform, lets people choose assets from a site's library with a picker token from `sites.createPickerToken`, renewing it through `pickerTokens` when it expires; `CalmLensPickerClient` lists the same assets for an interface of your own.
- af235fa: The native media picker adds new files. Given an `uploaderId` (with `uploadToken` or `uploadTokens`), `CalmLensMediaPicker` on iOS, Android and React Native shows buttons for the camera, the photo library and the system's file browser, which includes the device's cloud drives; `sources` limits them. Each file uploads through the uploader, and the picker chooses it once moderation allows it for everyone; one it can't list stays as a row that says so. `CalmLensFilePicker.pick` now gets the `CalmLensFileSource` the person chose, and React Native's `PickRequest` its `source`. `CalmLensPickerClient` looks assets up by ID with `PickerQuery.ids`. New uploader messages: `pickerAdd`, `pickerPhotoLibrary`, `pickerBrowseFiles` and `pickerUploadNotListed`.

### Patch Changes

- 36d7e47: Python no longer sends a `POST`, `PUT`, `PATCH` or `DELETE` again after its pooled connection drops, unless the request has an idempotency key, since the API may already have acted on it. A `TransportRequest`'s `repr` redacts the API key. `cdn.serve` applies the call's `max_retries`, `timeout` and `headers` options. `commenter_tokens.sign` counts `user["id"]`'s 256-character limit in UTF-16 code units, as the API and the other SDKs do.

  PHP turns redirects off in Symfony HttpClient as it already did in Guzzle, so a redirect can't send the API key to another origin. Configure any other PSR-18 client not to follow redirects.

  The Android and iOS human check only takes messages from the CDN's own page and keeps its web view on the CDN. `com.calmlens:calmlens-android` now depends on `androidx.webkit:webkit`.

  The CalmLens Comments WordPress plugin shows CalmLens comments only on public posts, and on a password-protected post only once the visitor enters its password. The import sends only comments on public posts that have no password.
