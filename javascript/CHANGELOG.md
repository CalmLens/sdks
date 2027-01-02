## 0.81.0

### Minor Changes

- 2f3af50: Export `renderHumanCheck` and `humanCheckRequired` from `calmlens/ui`, so a comment form of your own can run the project's human check.
- de5eb04: Add `<calmlens-music>`, a small player for a page's music, and `startOnFirstPress`, which starts any audio when a visitor first presses something, with a stop button that stays on the screen.
- a513217: Comments work on pages whose addresses your project doesn't list, such as your customers' own domains: sign a page pass with `clientTokens.sign({ thread: { key, origin } })` and give it to the comments widget as `pagePass`.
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

### Minor Changes

- 7255f95: **Breaking:** the widgets' CSS custom properties are named after the theme values they come from. Rename them in your CSS when you upgrade; the old names no longer do anything. Pages that load the widgets from `cdn.calmlens.com` get this version without an upgrade, so set both names there until it is out.

  | Before                                              | Now                                                   |
  | --------------------------------------------------- | ----------------------------------------------------- |
  | `--calmlens-accent`                                 | `--calmlens-primary`                                  |
  | `--calmlens-accent-text`                            | `--calmlens-primary-text`                             |
  | `--calmlens-video-accent`                           | `--calmlens-video-primary`                            |
  | `--calmlens-site-focus`                             | `--calmlens-theme-focus-ring`                         |
  | `--calmlens-site-*`, such as `--calmlens-site-text` | `--calmlens-theme-*`, such as `--calmlens-theme-text` |

  A widget sets the `--calmlens-theme-*` values from its `theme`. Set the ones without `theme`, such as `--calmlens-primary`, to override them.

  A widget inside another widget now uses its own `theme`. An uploader inside a media picker with `theme={null}` was drawn in CalmLens's default purple.

## 0.79.2

### Patch Changes

- 75aa98f: "Reviews by CalmLens" under the reviews widget opens a page about reviews; it opened the one about comments. It and "Comments by CalmLens" carry a `utm_source` naming the widget, `reviews-widget` or `comments-widget`, and nothing about your site. `COMMENTS_BRANDING_URL` includes the tag. Hiding the links works as before.

## 0.79.1

### Patch Changes

- dc94deb: The options 0.79.0 added now work in every UI library. Its notes said they did, but several only worked in the custom elements, or in Solid and Angular.
  - **Uploader.** React, Vue and Svelte take `resize`, `resumable`, `modal`, `triggerLabel`, `locale` and `classNames`. In 0.79.0 they ignored `resumable={false}`, so they still saved unfinished uploads in `localStorage`. With `modal`, `openModal()` and `closeModal()` on the component open and close its dialog.
  - **Uploader dialog.** Cropping and the human check show in the open dialog. They opened behind it, where nobody could use them.
  - **Video.** `CalmLensVideo` takes `controls="custom"`, with `thumbnails`, `keyboardShortcuts`, `icons`, `classNames` and `locale`, in React, Vue, Svelte, Solid and Angular.
  - **Languages.** The asset component, audio, document, text and spreadsheet viewers, waveform, filmstrip, photo editor, report dialog, review queue, page strip, and Vue's composer and media picker take `locale`.
  - **Classes.** The asset component, document, text and spreadsheet viewers, waveform, filmstrip, and Vue's composer and media picker take `classNames`.
  - **Providers.** `setCalmLensContext` in Svelte and `CalmLensProvider` in Solid give `locale` and `classNames` to the components inside them. Vue's composer, media picker, uploader and asset take them from `provideCalmLens`.

## 0.79.0

### Minor Changes

- 0363f08: Lenses take `renderOnUpload`, which renders each image through the lens as soon as it is uploaded and allowed, so the CDN has it ready. The `calmlens` CLI's configuration file takes it too.
- f28e76e: Widgets gain translations, styling hooks, resumable uploads and richer comments.
  - **Translations.** Import a language from `calmlens/locales` and pass it as `locale`: English, Spanish, French, German, Portuguese, Italian, Dutch, Japanese, Korean, Chinese, Arabic and Hebrew, with right-to-left layout for the last two.
  - **Styling.** `classNames` adds your own classes to a widget's parts, and each widget has a stylesheet of its own, such as `calmlens/uploader.css` and `calmlens/picker.css`.
  - **Uploader.** `resize` makes images smaller in the browser before they upload, `modal` and `triggerLabel` open the uploader in a dialog, and an interrupted upload in parts can carry on after the page reloads.
  - **Comments and reviews.** Markdown and links in posts, `@mentions` with `mentions`, and `loading="lazy"` to wait until the widget is near the screen.
  - **Video.** `controls="custom"` shows CalmLens's own player controls.

  Changed defaults:
  - Widget styles are in the cascade layers `calmlens.base` and `calmlens.components`, so your page's own CSS outside a layer now overrides them, including rules for plain elements such as `button`.
  - Comments and reviews show Markdown as formatting. Set `markdown` to `false` to show it as typed.
  - The uploader saves what it needs to resume an upload in `localStorage` for up to 24 hours. Set `resumable` to `false` to turn this off.
  - Long chats and media pickers draw only the items near the visible part. Set `virtualize` to `false` to draw them all.

### Patch Changes

- 0896e7a: The Angular directives take every option their widgets do, such as `classNames`, `locale`, `mentions` and `resumable`.

## 0.78.0

### Minor Changes

- cf95a72: Uploads take `context.description`, which says what the content is, who made it and where it appears, with or without earlier posts in `context.items`.
- 3e4aa93: Uploads take `processingOptions.detectRepeats`, which counts an upload towards the project's repeated content signal. Uploads no longer count unless they set it, so saving the same page again never marks its author. Posts in CalmLens Discussions still count.
- 90b60d8: Sign client tokens with `update`, `delete` and `read.includeUnavailable`, and the web media picker lets their holder rename files, change alt text, delete files, and see ones still being checked. It also adds files when the token has `upload`, and crops images with its `crop` option.
- 326230d: Preview: lay any React widget out yourself with its pieces, such as `CalmLensMediaPicker.Root`, `.Search` and `.Grid`, and read its state with its hook, such as `useCalmLensMediaPicker`. The finished widgets are unchanged. The media picker also takes `sources` in every library, to list several folders, or files your app lists itself, together.

## 0.77.0

### Minor Changes

- 3ee87df: Metadata fields can have the type `select`, which takes only the values you list in `allowedValues`. Set the list when you create a field, or replace it with an update; `calmlens apply` and the offline mocks follow it too.
- 6156722: Sign client tokens with `skipHumanCheck` in your automated tests, and uploads with the token and posts by the author it signs in skip the project's human check, which stays on for everyone else. Never set it on tokens for real visitors.

## 0.76.0

### Minor Changes

- c458eec: Widgets share one look while they load, when they fail and when they're empty, with your `icons.spinner` while loading. The text, document, spreadsheet and page strip viewers have a button to try again after a failure, named by the new `retry` message, and announce failures as alerts.
- 00f8ee0: Shared pages replace share links: `sharedPages` takes over from `shareLinks`, which is removed. A page shows up to 12 sections of folders or chosen assets (`sections`), collects files from visitors (`collect`), or both. It can have a readable address (`slug`), a cover image (`coverAssetId`) and a list of who may open it (`allowedEmails`), with `allowAccessRequests` letting anyone else ask. Custom domains take `sharedPages` to serve the project's pages on your own domain.

## 0.75.0

### Minor Changes

- d47a33a: Add `CalmLensAudio` (`<calmlens-audio>`, `audioWidget`), which plays an audio asset from its URL with its waveform and captions. `CalmLensTextViewer`, `CalmLensDocumentViewer` and `CalmLensSpreadsheetViewer` are now `CalmLensText`, `CalmLensDocument` and `CalmLensSpreadsheet`, with elements and `attach` widgets to match; the old names are deprecated and still work. `CalmLensAsset` now shows an image as `CalmLensImage` does: the uploaded file at once on the page that uploaded it, and its blur while it is moderated.
- e1f46c4: Add `calmlens/angular`: every widget as a standalone Angular directive (`<cl-chat>`, `<cl-uploader>` and so on), for Angular 19 and later, with server rendering and hydration. `provideCalmLens` gives widgets shared defaults, and `injectCalmLensUpload` uploads files for an upload UI of your own.
- c913f47: Add widgets for editing media: `CalmLensWaveform` and `CalmLensFilmstrip` control your own `<audio>` or `<video>` and trim a clip, `CalmLensCropper` crops, turns and mirrors an image without uploading it again (`cropTransform` makes its CDN transform), and `CalmLensPageStrip` reorders and leaves out a PDF's pages. Each has an element and an `attach` widget. The waveform in `CalmLensAudio` is now its player. `icons` works in the audio player and the uploader's crop step, and takes `{ path, viewBox, filled }` as well as a path.
- da5ce36: `applyMockConfiguration` from `calmlens/testing` gives a mock client the policies, lenses, uploaders, metadata fields and settings in your `calmlens.config.json`.
- d0863bf: The server SDKs send a large file's parts several at once, each with a checksum, and a retry with the same idempotency key sends only the parts that are missing. Send your own SHA-256 checksum with an upload, or with a whole multipart file, to have the content checked when it arrives, and use the parallel parts option to send parts yourself in any order. `upload.expiresAt` says when an unfinished upload closes. Upload tokens can now set the asset's name, visibility, processing options, moderation policy, metadata and tags, and limit the file's size and types.

  Moderate an upload with a policy of your choice by passing `policyId`, which overrides the uploader's and the project's policy, and read it from the asset's `policyId`.
- da5ce36: Upload with `returnExisting` to get the asset an `externalId` already has instead of an error, and move an asset to a folder by its path with `folder`.
- d09c076: Add `calmlens/solid`: every widget as a Solid component, for Solid 1.9 and 2, with server rendering. `CalmLensProvider` gives the widgets inside it shared defaults, and `createCalmLensUpload` uploads files for an upload UI of your own.

### Patch Changes

- f6697bb: Describe `url`, `externalId` and `folder` uploads in the types, with the names other libraries give them.
- e3d61f3: Show the finished image in place of the file it was uploaded from in React's Strict Mode.

## 0.74.0

### Minor Changes

- f49fcd8: An image uploaded from the page shows from its file until the finished one has loaded, with no blank, broken or blurred moment between them. `CalmLensImage` with a `transform` or a built-in width lens now shows the file too: sizes, crops, quarter turns and flips are applied in the browser. Face crops, effects and your own lenses still show the blur until CalmLens has made them.

## 0.73.0

### Minor Changes

- 7e6b6bd: The uploader's crop step has a new design. People can drag the edges as well as the corners, choose Free, Square, 4:3 or 16:9, zoom by slider, pinch or trackpad, turn and flip the image, and reset it. A fixed `aspectRatio` and `shapes` work as before. The new text is `cropFree`, `cropSquare`, `cropRotate`, `cropFlip`, `cropZoom` and `cropReset` in `messages`.

## 0.72.0

### Minor Changes

- 8480e36: `attach(element, widget, options)` shows any widget in place of an element on a page with no framework, and `destroy` puts the element back. `renderWidget(widget, options)` gives the widget's HTML for a server to send, which `attach` takes over without a flash. Import both from `calmlens/ui` with the widgets you use, such as `imageWidget` or `commentsWidget`: a bundle has only those.
- 3dd14e8: Asset URLs, signed or not, take a named lens with the `hls` and `dash` resources, for a video's adaptive stream as that lens shows it. The first play of each video and lens prepares the stream, billed once as stream encoding, where streaming is on.
- 8511a8a: `CalmLensVideo` and `<calmlens-video>` with a `lens` play that lens's own adaptive stream, and its file until the stream is ready; `stream: false` keeps playing the file.
- 8480e36: Every web widget now renders on the server as it first looks in the browser, including the photo editor, review queue and report dialog, in React, Vue, Svelte and `renderWidget`. `calmlens/elements` has `renderPhotoEditorPreview`, `renderReviewQueuePreview` and `renderReportDialogPreview`, and the review queue takes an `initialPage`. Comments and reviews say they're loading when they have no `initialPage`, and with a `token` they render as the reader it signs in sees them. A widget `attach` takes over no longer shows twice while it loads, and a date and its time are joined the same way on the server and in every browser.
- da25ada: `CalmLensImage` shows an image at once on the page that uploaded it. The upload widgets and `createUploadController` share the picked file with it by asset ID, with a blur made in the browser for files that are too large to show, or that a lens or transform changes. Nothing is needed to turn it on; `placeholder="none"` turns it off.
- 8480e36: `<calmlens-uploader>` takes `concurrency`, `decision-timeout-ms` and `token` attributes and a `humanCheck` property, as the framework components take them as props.

## 0.71.0

### Minor Changes

- 8e28ed7: Uploads take a `folder` by its path: `folder: { path: "users/123/board-456", createIfMissing: true }` puts the asset in that folder and creates the folders that don't exist yet, which needs `folders:create`. Without `createIfMissing`, a missing folder is refused with `folder/not-found`. It works wherever `folderId` does when creating assets and classifying text, and in the mocks. Send one or the other.
- 8e28ed7: `CalmLensImage` shows the blurred placeholder of an image that is still being moderated, and the image as soon as it passes. An asset's display info says when it is waiting, as `moderationPending`.

## 0.70.0

### Minor Changes

- 40c2d4e: File types can be asset types (`image`), MIME types (`image/png`, `image/*`) and extensions (`.pdf`), in any mix, wherever they are listed: an uploader's `allowedContentTypes` and `byType`, a widget's `accept` and `byType`, and the `accept` of client tokens and asset lists.

  Uploaders take settings by file type: `byType: { video: { maxSizeInBytes: 52428800 } }` gives videos their own size limit, used instead of the uploader's `maxSizeInBytes`. It works when creating, updating and ensuring uploaders, in `calmlens.config.json`, and in the mocks.

  The upload widget takes the same shape, `byType: { video: { maxFileSizeInBytes: 52428800 } }`, so a file that's too large for its type is refused before it's sent. The size option of the upload widget, composer and photo editor is now `maxFileSizeInBytes` (`max-file-size-in-bytes` on the custom elements). `maxFileSize` still works and is deprecated.
- 40c2d4e: The upload widget can crop images before they're sent. Set `crop` on a widget that takes one file, or give it `{ aspectRatio, shapes, maxDimensionInPixels }` to fix the proportions, offer a circle or scale the image down. It works in React, Vue, Svelte and `<calmlens-uploader>`.

## 0.69.0

### Minor Changes

- 50df5ed: `calmlens login` signs in to your CalmLens account instead of one project, so one sign-in works in every project you can open. Commands use the project in `--project-id`, else the one `calmlens.config.json` names in the folder (by `project`, or the new `projectId`), else the one given to `calmlens login --project-id`, else your only project. `calmlens projects` lists them. `calmlens apply` asks before it creates a project the file names, and `--configure` is no longer needed. Logins from earlier versions keep working.

  The server client names its project on policy requests, so it works with an account key.

## 0.68.0

### Minor Changes

- 118a92a: `calmlens keys create --save-to .env.local` creates a project API key for your server and saves it as `CALMLENS_API_KEY`, with `CALMLENS_PROJECT_ID`. You approve each key in your browser, which shows its name, access and project first. `--print` prints it instead, `--preset` chooses its access and `--name` its name. It asks before replacing a key the file already has, or saving to a file git doesn't ignore.
- 6ce9208: The CLI colours its output in a terminal, and leaves it plain in pipes, files and `--json`. `NO_COLOR`, `FORCE_COLOR` and `--no-color` override that. New commands: `calmlens whoami` shows the project and login in use and links to where you copy an API key and webhook secret, and `calmlens completion` prints a bash, zsh or fish completion script. A mistyped command or option names the likely one, and `--help` is a short list with examples on each command.

  An option a command doesn't take is now refused instead of ignored, so `calmlens apply --dry-run` no longer applies the changes. `apply --prune` asks before it deletes anything when run in a terminal; pass `--yes` to skip that. An `apply` refused partway says what was saved, and when the saved login lacks access it offers to sign you in again, then makes the remaining changes. It never asks in CI or without a terminal.

## 0.67.0

### Minor Changes

- 4d3a55d: `calmlens upgrade` moves the CLI to the latest release the way it was installed: Homebrew, the install script, or a global npm, pnpm, Yarn or Bun install. `--check` only says whether there's a newer version.

## 0.66.0

### Minor Changes

- `CalmLensChat` shows voice messages, reactions and your own notes on a message, and can start with text in the message box.

  `createThreadChat` runs `CalmLensChat` on a private thread: it signs the reader in, loads and pages the messages, sends new ones and follows live updates.
- ba26c07: Private threads: conversations that only the authors you list can read and post in.
  - `threads.create` takes `visibility: "private"` and `members`, and `threads.update` replaces the members.
  - `threads.delete` deletes a thread with its posts and their uploads.
  - Posts in a private thread can carry audio, such as voice messages.
  - Author tokens can say that the reader's age is confirmed, which lets confirmed adults send and open age-restricted messages in private threads.

### Patch Changes

- 1df459a: Uploads made with `useCalmLensUpload`, `createUploadController` and `createThreadChat` in React Native read the API's answer, instead of failing with `sdk/invalid-response`. `createThreadChat` also listens again after a long time offline, once it can reach the thread.

## 0.65.0

### Minor Changes

- 9e6e460: Four preview widgets, for React, Vue, Svelte, web components, SwiftUI, Jetpack Compose and React Native:
  - `CalmLensChat` shows a conversation and message box on your own chat service, with held, covered and refused messages handled.
  - `CalmLensReportDialog` asks what's wrong with a post, message or person.
  - `CalmLensPhotoEditor` lets people add, remove and reorder profile photos.
  - `CalmLensReviewQueue` lets your reviewers decide waiting content in your own admin pages.

  `chatItemState`, `editorPhotoStatus` and `reviewQueueItem` turn a moderation decision or an asset into what those widgets show. The composer has a new `submitOnEnter` option.

  The offline mock reads earlier posts from shared storage when it moderates a reply.

## 0.64.0

### Minor Changes

- 0c717b7: `ai-safety` (AI Safety) is a new moderation category, for text that tries to take control of an AI that reads it, with qualifiers for hidden instructions, visible ones and content that only discusses these attacks. You can leave it out of a policy's settings, which allows it. The offline mocks and test inputs know it too.
- 54a7c1e: `calmlens.config.json` can name its `project`. `calmlens apply` then opens your browser to create that project, or choose it if it exists, and keeps a login for it. `calmlens login --configure` asks for access to change a project's policies, uploaders, lenses, metadata fields and settings, which `plan` and `apply` need.

  `calmlens apply` no longer stops with a revision conflict when a file changes both the project's policy and its settings or metadata fields. The offline mock moves the settings revision when a policy is assigned, as the API does.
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

### Patch Changes

- a511bf1: The asset component's audio player shows in Chrome, where it had no height.
- e7a5e24: The `connector-type` fact of `connector.disabled` events can be `discord`, for an alert that posts to a Discord channel. Go adds `ConnectorTypeDiscord`.
- 18d7a42: A server-rendered video or audio asset whose signed URL expires before the page hydrates now asks `onExpired` for a fresh URL and resumes where it was.

## 0.62.1

### Patch Changes

- 43116cc: Publishes the Reviews widget and review support from 0.62.0 to every package registry.

## 0.62.0

### Minor Changes

- 5b1ac25: Add the CalmLens Reviews widget across web (`<calmlens-reviews>`, React, Vue, Svelte, and `calmlens/ui`), SwiftUI (`CalmLensReviews`), Android Jetpack Compose (`CalmLensReviews`), and React Native (`@calmlens/react-native`), along with review rating summaries, headlines, star ratings, verified purchase client-token claims (`author.verified`), and `post/already-reviewed` error handling across all server SDKs.

## 0.61.1

### Patch Changes

- 8f67e62: The CLI warns about unreadable Disqus posts. Use `calmlens comments import --strict` to stop before sending if the export reader skips entries.
- c466fd9: Offline mocks now report unknown processing options on uploads and uploader settings with the same guidance as the API.

## 0.61.0

### Minor Changes

- 09a508d: Browser uploads now require a listed origin or an explicit opt-in to uploads from any web origin. Enable native apps separately for clients without an Origin header. Server-side processing overrides inherit unspecified uploader settings, including individual features.

  For a single decision hold, replace JavaScript `waitTimeout: 10` with `waitTimeoutMs: 10000` and Go `WaitTimeout: 10` with `WaitTimeout: 10 * time.Second`. Java, Rust and Swift also accept duration values. In the JavaScript app client, use `assets.retrieve({ assetId })` for one check or `assets.waitForDecision({ assetId })` to poll.

## 0.60.2

### Patch Changes

- b99d126: Report WordPress privacy export failures and explain the required author permissions. Refresh the reader profile before reporting a restored Comments session.

## 0.60.1

### Patch Changes

- 854623f: Include Swift mock plaintext rendered parity and Rust formatting fixes in the release.

## 0.60.0

### Minor Changes

- fb4a442: Preserve inline CSS theme variables in Svelte CalmLensComments during initialPage hydration, avoid duplicate calmlens-load-error events on origin errors, hide picker empty state when subfolders exist, add Svelte per-widget subpath exports and tree-shaking, serve plaintext-document /rendered consistently in mock clients, and fix PHP Cdn overlay validation on percent-encoded strings.

## 0.59.0

### Minor Changes

- 071745a: Fix Turnstile switch-to-code handling and live comment sorting in the comments widget, avoid duplicate Turnstile retries in UploadController, improve React/TypeScript viewer and stylesheet declarations, infer Go multipart reader sizes, validate PHP signAssetUrl transforms, allow dataclasses.asdict on Python ServerTiming, fix Swift UI restrictions/tints/camera simulator detection, and add WordPress privacy export/erasure support.

## 0.58.0

### Minor Changes

- 73f9993: Add moderation `decision` filtering on asset search across all SDKs and mocks, add the `post-count-sequence` event fact on discussion `post.*` events, support reading uploader themes and pre-warming human checks without `projectId`, separate `CalmLensComments` runtime helpers for React tree-shaking and scope signed-out state by author ID, add `sources` (`CAMERA`, `PHOTOS`, `FILES`) to Android `CalmLensUploader`, add `Idempotency-Replay-Only` multipart resume probing in Java `CalmLensAppClient`, add `calmlenstest` decision assertion helpers in Go, and align WordPress, error codes, and mock parity fixes.

## 0.57.0

### Minor Changes

- cba1e39: Add batch thread lookup (`threads.list({ keys })`), `thread.status` on discussion imports and Disqus CLI parsing, structured `"post"` and `"thread"` event resources, optional leading `@` normalisation on CDN `lens` names, `UploadItem.humanCheck` waiting/interactive state, comments widget explicit `token=""` sign-out and clean WebSocket cancellation, CLI metadata field icon validation, bundle child outcome/flag/region aggregation in all SDK mocks, Ruby `TestInputs` Symbol support, and WordPress closed-post thread visibility and secondary-query count priming.

## 0.56.0

### Minor Changes

- f7524de: Add `projects.retrieveUsage`, byte-level upload progress callbacks on Android and iOS `CalmLensAppClient`, tiled overlay `gap` spacing and `StreamMaxResolution` / `StreamingOptions`, comment overflow menu report actions, React Native Fabric `<CalmLensComments>` auto-sizing, Web/React pure media tree-shaking, `plaintext-document` `/rendered` fallback, preserved `options.fetch` in `CalmLensUploader`, real `Error` forwarding to `CalmLensAsset` `onError`, coordinated logout `401` handling, Swift `CalmLensComments` padding fix, Java `CdnResponse` getters (`getStatus()`, `getHeaders()`, `getHeader(String)`), Go mock bundle aggregation and URL validation, Ruby `LastResponse` timing / webhook field errors / `personal_information` RBS, Disqus email reclaim and anonymous/deleted author grouping in CLI imports, and WordPress `CALMLENS_COMMENTS_API_KEY` support.

## 0.55.0

### Minor Changes

- 2f5f736: Add cross-platform widget contract parity, React Native iOS podspec and Fabric auto-sizing fixes, widget tree-shaking with `calmlens/comments.css`, Turnstile timeout/cancel handling and pass caching, lens DPR `srcset` and native width presets, `CalmLensComments` `url`/`title` and reply-email settings, CLI `media import` `--visibility`/`--dry-run` and SHA-256 fingerprinting, `post.unfeatured` event support, optional `revision` optimistic concurrency, Java `AuthorService.iterate()`, Ruby clock injection, and Swift/Rust mock token parity.

## 0.54.0

### Minor Changes

- 343cf04: Consolidate client tokens to a single offline-signed `clct_` token (`clientTokens.sign`), fold `projectSettings` into `projects.*Settings` (`retrieveSettings`, `replaceSettings`, `updateSettings`), move `importDiscussions` onto `discussions` (`discussions.import` / `import_posts` / `importPosts`), move `ensureLens` / `ensureLenses` onto `lenses.ensure`, switch `authors.listSignals` to `pageSize`, nest `DELETE /hash-lists/:hashListId/entries/:entryId` (`hashLists.removeEntry` takes both IDs), unify web and React Native widget `projectId` / `project-id` props, pluralize `/parts` and `/decisions` endpoints, and add the Cloudinary integration.

## 0.53.2

No changes in this release.

## 0.53.1

No changes in this release.

## 0.53.0

### Minor Changes

- 3f8e824: Rename the JavaScript SDK workspace package to `calmlens`, migrate interactive web widgets to `lit-html` and Floating UI with `data-cl-*` styling attributes and safe remounting, add `CalmLensComposer` and `CalmLensMedia` parity across web, SwiftUI, Android, and React Native (including `@calmlens/react-native/hooks`), and include products4 triage fixes across all SDKs, CLI, and WordPress plugin.

## 0.52.1

### Patch Changes

- af792f6: Bind transform options into locally signed asset URL grants across all SDKs, keep `zod` out of browser UI bundles, preserve `CalmLensError` subclass names when minified, add `--namespace` and `UserDisplayName` support to `calmlens comments import`, fix SwiftUI/React Native comments width and cancellation handling, and document WordPress `settings:read` permission and Android `WebViewHumanCheck` usage.

## 0.52.0

### Minor Changes

- 0a990fd: Add the `CalmLensComposer` widget (`calmlens/ui`, `calmlens/elements`, `calmlens/react`, `calmlens/vue`, `calmlens/svelte`), publish the JavaScript SDK to npm only as `calmlens`, and move integrations under `integrations/`.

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
- 171f822: Render web widgets on the server in React, Vue and Svelte. Pass an anonymous first page to comments or an authorised first page to the media picker as `initialPage`. Text, document and spreadsheet viewers render previews from supplied data. Plain HTML templates can use the preview helpers from `calmlens/elements`. React also provides `CalmLensCommentsPreview` for a read-only thread.
- d6e979b: New event types for the hosted Discord bot: `connection.connected` when a server is connected, `connection.disconnected` when the bot stops moderating it (with a `reason`), and `connection.action-taken` for each message the bot removes, with their fact keys (`connection-id`, `platform`, `connection-name`, `actions`, `channel-id`, `message-url` and `timed-out-until`, alongside `reason`, `thread-id` and `author-id`). Go has `ConnectionFacts` and `ConnectionActionTakenFacts` to decode them.
- c8a59f8: Choose the comment order and attach pictures or videos to native comments and replies. Native uploaders and comments read their site's theme. SwiftUI and Android show PDFs, text and spreadsheets inline. React Native adds live comments, a media picker, responsive images, video and asset viewers.
- c459191: Move React Native widgets from `calmlens/react-native` to `@calmlens/react-native`. Add its Expo plugin and rebuild your app to use the SwiftUI and Compose views. For a custom upload screen, import `useCalmLensUpload` from `calmlens/react-upload`.
- 309193f: Breaking: deleting an asset that is already in the trash now fails with `asset/not-found` instead of deleting it for good, and a batch `delete` that includes one is refused the same way. To delete an asset for good, from the trash or not, pass `permanent` to `assets.delete` (`Permanent` in Go's new `DeleteAssetOptions`) or use the batch operation `delete-permanently`; both need the `assets:trash` permission too. Go's `Assets.Delete` takes `DeleteAssetOptions` instead of `AssetIDOptions`.

  The batch operation `auto-tag` turns on automatic tagging for existing assets and describes them in place, keeping their IDs and decisions. Asset lists filter on `autoTaggingStatus`, including `autoTaggingStatus==null`.

  Mocks match: they delete for good only with `permanent` or `delete-permanently`, run `auto-tag` at once, filter on `autoTaggingStatus`, and refuse an asset update with a field the API doesn't take (`validation/invalid-request`), as the API now does.
- 1654c6b: Move from sites to projects. Configure origins, native apps, comments and themes through the project's platform settings. Pass a project ID to comments and media picker widgets. Server clients use their configured project for commenter tokens, picker tokens and comment imports. Remove site IDs from uploaders, asset operations and custom domains. Use an optional thread namespace to separate discussions that share a key.
- edd7cc9: Set `icons` on individual widgets to replace built-in icons with SVG paths on the web or React elements in React Native. Comments now use horizontal separators. The web composer has a labelled attachment button, compact previews and a gallery for posted media.

### Patch Changes

- f76dc0b: `calmlens --help` now starts its install advice with adding the CLI to your JavaScript project (`npm install --save-dev calmlens`, then `npx calmlens`), so it stays at your project's SDK version, before the machine-wide installs.
- 16c892d: When `getToken` says your page's user has signed out, the comments widget now ends their comment session on the server as well as in the browser, so the next person on the browser can't comment as them. A saved session that ended elsewhere, such as through `endSessions` or account deletion, no longer stops the thread loading: the widget signs the reader out, or in again from your page's token. When your page signs in a different user, the widget reloads the thread, so the previous reader's Edit and Delete controls go. The WordPress plugin gives the widget `getToken` in place of a `token` attribute, so logging out of WordPress signs the reader out of the comments and ends their session.

  The widget and the React Native comments view sign in silently when they open (`silent: true` on the sign-in request): a reader whose profile was deleted stays signed out until they press Sign in, rather than getting a new profile from your page's token. `CommentsApi.signInWithToken` takes `{ silent }`.

## 0.49.0

### Minor Changes

- 2c0706f: Breaking: `assets.delete` returns `{ asset }`, the asset in the trash with its `trashedAt`, or no asset once it is deleted for good, instead of nothing. Update code that relies on it returning nothing.

  Assets have `autoTaggingStatus`: `pending`, `done`, `skipped` or `failed` when the asset asks for automatic tagging, otherwise null.

  Every mock takes a `completeProcessing` option (`complete_processing` in Python, Ruby and Rust, `CompleteProcessing` in Go), which finishes queued uploads before it answers the next request. Uploads that ask for automatic tagging get fake tags and alt text once they are allowed. Mock sites accept `http://localhost:*` and `http://127.0.0.1:*` for any local port, and web-view app origins such as `capacitor://localhost`.
- 6cd1c4b: `authors.endSessions` (preview) signs a reader of hosted Comments out everywhere, such as when they sign out of your site or their account is suspended: every comments session they hold ends at once, and they can sign in again. An author who isn't a reader has no sessions, so nothing changes. Every mock answers it too.

  Signing an upload token takes an `authorId`, your ID for the person uploading: the browser upload made with the token gets that author, so moderation counts it towards their strikes, and the browser can't name another author. The mocks give such an upload the token's author.

  New event types for hosted Comments: `comment.posted`, `comment.removed`, `comment.restored`, `comment.featured`, `comment-thread.closed`, `comment-thread.reopened` and `comment-site.import-completed`, with their fact keys (`thread-id`, `thread-key`, `comment-id`, `parent-id`, `removed-by`, `imported`, `skipped` and `failed`).
- 50b745c: When moderation refuses an edit, the comment keeps its earlier text and the comments widget shows the new `editRefused` message, keeping the reader's edit open so they can change it. The browser API refuses such an edit with `comment/edit-refused`.
- b008c5d: The comments widget follows a thread being closed or reopened while it's open, hiding or showing the comment box, and shows newly featured comments without a reload. The live connection's messages gain `{ type: "thread", status }`.
- b45870f: Signing out of the comments widget now ends the reader's session on the server, so the session can't be used again from anywhere. A reader who signs out or deletes their account stays signed out on later pages, even when your page has a sign-in token, until they press Sign in. With `getToken`, the widget asks your page for a token when it opens: if your page's user has signed out, the widget signs out too, and if another user is signed in, it signs in as them. The comments API client has a new `endSession()` method.
- 238408d: The comments widget's new `onLoadError` option (the `calmlens-load-error` element event and the Vue `load-error` event) gives the error a thread couldn't load with, such as `site/origin-not-allowed`, and the widget logs its code to the browser console. Each widget request fails with `sdk/timeout` after 15 seconds (`timeoutMs` on `CommentsApi`), and reads are tried twice more after a network failure, a timeout or a 502, 503 or 504. A suspended or banned reader sees a notice in place of the comment box and no Reply buttons, from the thread page's new `restriction` or when a post is refused with `commenter/restricted`; the React Native component does the same. New `moreRepliesOne` and `newCommentsOne` messages give the singular text. A comment the reader deletes, or posts, is counted once when its live update arrives before the API's reply, and their own new comment offers Edit rather than Report.
- e7fd6ee: Breaking: signing an asset URL with a `lens` now binds the grant to that lens, so the URL serves only that lens's `rendered` and `preview` images, with its overlays, and nothing else of the asset. A lens with any other resource is refused with `sdk/invalid-argument` before signing. The error code `signed-url/original-not-granted` is renamed `signed-url/not-granted`, and is answered for any resource a grant doesn't serve: update code that checks for it. The mocks check grants the same way.

  `assets.rollback` makes an earlier version of an asset current again: it takes back the external ID, and the versions uploaded after it become separate assets. A version that can't be made current is refused with `asset/version-not-restorable`. Every mock answers it too.

  Project settings have `unsignedTransforms`, the widths and heights a CDN URL may use without a signature.

  `CalmLensAsset` calls `onError` when its image fails to load though the CDN reports the asset as available. `calmlens media import` keeps failed items and sends them again on the next run, stops at once on an invalid key or missing permission, and imports a URL's original file rather than a transformed copy.
- d6a08f5: Every server SDK has `sites.createPickerToken` (`create_picker_token` in Python, Ruby and Rust, `Sites.CreatePickerToken` in Go): a short-lived, read-only token for the media picker on one of the site's pages, for up to an hour and optionally limited to a folder or to file types. The mocks create tokens with the same checks.

  `CalmLensMediaPicker` lists a site's allowed assets and folders from CalmLens. Breaking: each picked asset's `url` is its rendered URL and `createdAt` is in milliseconds, and the picker shows `picker/rate-limited` when it lists too often.
- af235fa: The native media picker adds new files. Given an `uploaderId` (with `uploadToken` or `uploadTokens`), `CalmLensMediaPicker` on iOS, Android and React Native shows buttons for the camera, the photo library and the system's file browser, which includes the device's cloud drives; `sources` limits them. Each file uploads through the uploader, and the picker chooses it once moderation allows it for everyone; one it can't list stays as a row that says so. `CalmLensFilePicker.pick` now gets the `CalmLensFileSource` the person chose, and React Native's `PickRequest` its `source`. `CalmLensPickerClient` looks assets up by ID with `PickerQuery.ids`. New uploader messages: `pickerAdd`, `pickerPhotoLibrary`, `pickerBrowseFiles` and `pickerUploadNotListed`.
- a43ffdb: Project settings read and change `authorRules` and `authorSignals` (preview): the author rule, which gives authors a status automatically when they collect enough strikes, and the bot and spam signals, which give an author a strike or watch them when they post faster than a person plausibly could or repeat the same content. Reading settings returns both with their defaults; a patch changes only the members it sends, and `null` returns either to its default. Every mock answers them the same way.
- 1d150f7: Breaking: an asset in the project's trash acts as deleted. `assets.retrieve` returns `asset/not-found` for it unless you pass `includeTrashed: true` (`include_trashed` in Python, Ruby and Rust, `IncludeTrashed` in Go), which returns it with its `trashedAt`. Retrieving with `includeTrashed`, listing the trash (`trashed: true`), restoring and deleting an asset from the trash for good now need the `assets:trash` permission: grant it to API keys that work with the trash. Rolling back to a version in the trash is `asset/not-found` rather than `asset/version-not-restorable` with reason `trashed`.

  Every mock checks `assets:trash` for those operations when its API key has grants, and treats a trashed asset as not found everywhere else.
- 2c0706f: The upload widget's `checkUpload` runs on each finished upload moderation allowed, and a message it returns refuses the upload with that message in place of "Uploaded", such as a profile picture with no face.

  The comments widget starts the site's human check while a signed-in reader writes, and the uploader as soon as files are picked, so posts and uploads go out with a pass instead of being refused first. `CalmLensAppClient.getTheme` returns the site's `humanCheck` mode, and `passHumanCheck` runs the check ahead of uploads.

### Patch Changes

- bb99d05: `calmlens comments import` merges every export file before ordering replies, so an OpenWeb reply whose parent is in another export window keeps its parent. A resumed import's summary counts and lists the failures of the batches sent before the interruption, and exits with status 1 when any failed; the hint to run the command again appears only when progress was saved.
- 883fb1a: The uploader's human check waits while the visitor answers a challenge instead of failing after 30 seconds, and an upload whose check can't finish fails with `human-check/required` and its own message, with retry, instead of a generic upload error. `onAttempt` reports the pass exchange as `uploaders.humanCheck`.
- c8c28ff: The UI no longer imports `hls.js` or `pdfjs-dist` itself, so `calmlens/elements`, `calmlens/react`, `calmlens/vue` and `calmlens/svelte` bundle without them installed. Apps that play adaptive streams or show PDF pages register them once with `enableHls(() => import("hls.js"))` and `enablePdf({ pdfjs: () => import("pdfjs-dist"), worker: () => import("pdfjs-dist/build/pdf.worker.min.mjs") })`. Without them, videos play their file in browsers that don't play HLS natively, and the document viewer links to the PDF.
- b6848e8: Comment readers are authors (preview). An author now has an optional `profile` (the reader's site, display name, picture, email and reply-email setting), `authors.export` returns an author's data with a reader's comments and likes, and `authors.deleteAvatar` removes a reader's picture. Deleting a reader's author erases them. The commenters resource and the `commenterId` comment filter are replaced by authors and `authorId`. New `author.profile-changed` and `author.deleted` event types. The comments widget follows the site's sign-in when it changes a reader's name or picture, without signing them in again, and a reader who signs out or deletes their account stays signed out until they press Sign in.
- 3bdd776: Buttons, fields and menu toggles follow `--calmlens-radius` through a new `--calmlens-control-radius` (two thirds of it by default, 8px with the default 12px), which you can also set on its own. An `auto` site theme with a background of its own keeps that background's light or dark scheme instead of following the visitor's setting.

## 0.48.2

### Patch Changes

- 76f4e85: Publishes the 0.48.1 changes, which weren't released to the package registries: the comments widget's compact account menu, no painted background or padding, the focus ring following the accent colour, and the `createUploadClient` option.

## 0.48.1

### Patch Changes

- 0fe4ef2: - The comments widget's account controls open from a button as a compact dropdown over the thread: the reader's picture with Change picture and Remove, then Download my data, Delete my account and Sign out. Escape or a click outside closes it, and focus returns to the button.
  - The comments widget and the uploader no longer paint a background of their own or add padding around themselves when a site's theme applies, so they sit on your page. Set `--calmlens-comments-background` on `calmlens-comments` to give the widget one.
  - Every control in the comments widget and the uploader shows its focus ring in the accent colour, so it follows `--calmlens-accent` when your page sets it. Set `--calmlens-focus-ring` to use another colour.
  - New `createUploadClient` option on the comments widget, for tests that upload the reader's picture through a `MockCalmLensAppClient`.

## 0.48.0

### Minor Changes

- 8fee0fb: - Every server SDK has an `authors` resource: list a project's authors with their strikes and status, retrieve one by the `authorId` your uploads name, watch, suspend, ban or reinstate them with `update` (send `revision` to refuse the update if the author changed since you read it), and delete an author's record.
  - The in-memory mocks keep authors too: an upload naming an `authorId` records its author, its blocked or purged uploads count as strikes, and a status change records an `author.status-changed` event.
- 4d900a5: - Every server SDK has `sites`, `commentThreads`, `comments` and `commenters` resources for CalmLens Comments: manage a project's sites with their origins and comments settings, import comments from another comment system, close or reopen threads, feature, take down or restore comments, and export or erase a commenter.
  - `commenterTokens.sign` signs a commenter token locally, signing your signed-in user in to the comments widget, and each SDK's testing module can sign one at a fixed time to compare exact tokens.
  - The in-memory mocks keep sites, threads, comments and commenters too, with imported comments, moderator removals and commenter erasure working as in CalmLens.
- cc458e7: - Upload presets are now uploaders, and each belongs to a site: the `uploadPresets` resource is `uploaders`, and `uploadPresetId` is `uploaderId` on assets, upload options and upload tokens. Sites hold the origins uploads are accepted from. API key grants use `uploaders:read` and `uploaders:write`.

## 0.47.5

### Patch Changes

- dd8ff8d: - `calmlens listen --secret` now reports that it is signing with `--secret` rather than `CALMLENS_WEBHOOK_SECRET`.
  - Go `CDN.GetAssetInfo` now emits `Options.OnAttempt` telemetry with status, request ID, `ServerTiming`, and `ClientOverhead`, matching `CDN.Serve`.
  - Updated Go `DetectedLink` and `DetectedLinkSourceText` comments to note that link detection also extracts links from plain-text assets.

## 0.47.4

### Patch Changes

- 9bdbcbd: - `MockCalmLensAppClient` now resolves upload presets ensured on `mockOptions.server` via `uploadPresets.ensure()`, applying their access, content-type, size, visibility, decision-display, and processing feature settings automatically (with `mockOptions.preset` still overriding individual fields).
  - Updated `MockDecision#pendingReview` JSDoc to match current API and mock behavior where `assets.decide()` clears `pendingReview`.

## 0.47.3

No changes in this release.

## 0.47.2

No changes in this release.

## 0.47.1

No changes in this release.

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

- bf906d0: Every test input generator accepts the `clean` signal: text codes and painted test images for clean content, as compact codes and `calmlens trigger clean` already did.

  A raw request keeps a response body that isn't JSON, such as the health check's plain-text `OK`, instead of failing with `sdk/invalid-response`. Go's `RawResponse.Body` is the body's bytes as received, which `Decode` parses as JSON; PHP's `ApiResponse` has the raw `body` and a `json()` method in place of its `json` property; Java's `RawResponse` adds `getBodyText()` and `getBodyBytes()`; JavaScript's `client.request<string>(...)` resolves with the text (`CalmLensRawResult`); Python and Ruby return the text; Rust returns it as a `Value::String`.

  The mocks report link detection on text assets as the API does: an evaluated result with the links the mock decision supplies (`withLinkDetection` and its equivalents), or none, unless the upload turns link detection off.

  A multipart upload with an idempotency key asks which parts CalmLens already has only when it resumes an upload this client started that was interrupted, so a fresh upload no longer waits for that check.

  Java: `EventListParams.setSince` takes an `Instant`, like the SDK's other times.

  The CLI has help for each command: `calmlens <command> --help` or `calmlens help <command>` prints that command's usage and the options it takes.
- 3e2c77e: `requestReview` accepts a report on an asset whose moderation hasn't finished, including one still uploading or whose processing failed, as the API now does. The first report answers with a new review and records `asset.reported`; further reports before the decision return the same review. The review joins the queue, with `pendingReview` and `asset.review-requested`, once the decision lands. The mocks behave the same way, and `asset/not-reviewable` no longer has a `not-moderated` reason.
- 87bac29: A test input can ask for a human review: `review` with a `reason` of `sampled` or `uncertain` puts the asset in the review queue with that reason, whatever its decision, so you can test an allowed asset that waits for review. A new preset, `pendingReview` (named in each SDK's style), is an allowed input waiting as a sampled review. Go adds `TestInput.Review` (`TestReview`, `TestReviewSampled`, `TestReviewUncertain`), Rust `TestInput::review` (`TestReview`, `TestReviewReason`), Java a `review` component with `withReview` (`TestInput.Review`, `TestInput.ReviewReason`), and Python `SignedTestReview`.

## 0.40.0

### Minor Changes

- 1da2514: - `cdn.signAssetUrl` signs asset URLs locally with the client's API key, without a request. The CDN serves a signed URL while the key is active and has the Share assets permission for the asset's folder. The result has no `lastResponse`, and `signAssetUrl` from `calmlens/testing` signs with a fixed clock.
  - `projectSettings.patch` changes only the settings you send, as a JSON merge patch. `policies.update` takes its `settings` as a merge patch too.
  - `assets.retrieve` takes `waitFor: "decision"` and `waitTimeout` to wait for an asset's decision, and `assets.waitForDecision` uses them, so it answers as soon as the decision is made. A request waiting this way isn't cut off by `timeoutMs`.
  - `events.list` takes `since` to start the feed at a time.
  - `classification.moderation.history` (`AssetHistoryEntry`) replaces `manualReviews`. It lists the automated decision, joining the review queue, reports, reviewer decisions and content removal. `assets.requestReview` takes `reporterId`, and a report joining a waiting review resolves with that review and the report's own note.
  - An upload's `context` lists posts the project has no asset for in `missingItems`, and fails with `context/content-not-retained` (replacing `context/asset-not-found`) for a post whose content isn't retained.
  - `text.classify` names a text asset after its `externalId` when it has one and no `name` is given.
  - `CalmLensError` has `idempotencyKey` and `externalId` from the failed call, to retry it or look the asset up.
  - `generateCompactTestCode` in `calmlens/test-inputs` builds a short test code for fields too short for a full one. A test input instance's `qualifiers` are optional, `uncertain: true` makes a borderline instance, and the `link` preset paints an image with links.
  - The `spam` category is included in policy settings and results.

### Patch Changes

- 091f3d0: An asset that failed because its text is over the free upload limit has the failure reason `free-upload-text-limit`, which replaces `free-uploads-exhausted`. Rust's `AssetFailureReason::FreeUploadTextLimit`, Go's `AssetFailureReasonFreeUploadTextLimit`, Java's `AssetFailureReason.FREE_UPLOAD_TEXT_LIMIT` and PHP's `AssetClassification::FAILURE_REASON_FREE_UPLOAD_TEXT_LIMIT` replace the old names.
- 9ade9ce: The `placeholder` resource's documentation now says that a public asset's placeholder is served whatever its decision, that a private asset's needs a signed URL or download permission, and that it answers `asset/not-available` until the asset's preview is made, shortly after upload. The `limited` test input preset's documentation says that the built-in General and Learning and support policies limit it and the Kids and Teen-safe policies block it.
- f650980: JavaScript: an asset viewer whose image fails to load now shows the unavailable notice when refreshing returns the same signed URL, instead of waiting. Go: the mock's CDN serves URLs signed with its default key, which stands for full access.

## 0.39.0

### Minor Changes

- bc99a2c: Every request attempt now reports `serverTiming` (the time CalmLens spent on the request, with its phases, from the `Server-Timing` header) and `clientOverheadMs` (the rest of the attempt's time, spent outside CalmLens), in `onAttempt`, on `CalmLensError` for the final attempt and in debug logs. Both are `null` for timeouts, connection failures and mock clients. New `calmlens ping` command times round trips to the API's health check, without an API key.

## 0.38.3

### Patch Changes

- 2211f24: A test input instance without a `qualifiers` list (`null` in Java) is still `sdk/invalid-argument`, and its details now name the `category`, a `reason` of `missing-qualifiers` and the category's qualifiers in `allowed`, as an unknown qualifier's do. Give an empty list for an instance with no qualifiers. The JavaScript, Python, Ruby and PHP qualifier error constants include the new reason. Rust's `EventType` lists only the event types the API sends.

## 0.38.2

### Patch Changes

- 835a8a9: `assets.create` and `assets.classify` take a `Blob` or `File` passed as `{ data }` without a `type` (as `content` or a multipart `part`) as its own type, as a bare `Blob` already is. Other content or a part without a `type` is now refused with `upload/unsupported-type` before anything is sent, as in the Python, Ruby and PHP SDKs, instead of throwing a `TypeError`.

## 0.38.1

### Patch Changes

- 360c37d: Plain text content without a type is `text/plain`, as in the API: `type` can be left out of `{ plainText }` / `plain_text` content (not a multipart part) on `assets.create` and `assets.classify`, and the mocks accept a JSON `content` without `type`. PHP now says the type is missing when other content has none. Test input qualifier mistakes now have their own errors: an unknown qualifier for the category (listing the category's qualifiers), a qualifier the input type sets itself, and a repeated qualifier. Each is still `sdk/invalid-argument`, with details naming the `category` and `qualifier` and a `reason` of `unknown-qualifier` (with `allowed`), `input-type-qualifier` or `repeated-qualifier`, as in Go, Rust and Java; JavaScript's details also give the field's `path`. JavaScript exports `TEST_INPUT_QUALIFIER_ERRORS` and `getTestInputQualifiers`, Python `TEST_INPUT_QUALIFIER_ERRORS` and `allowed_test_input_qualifiers`, Ruby `TestInputs::QUALIFIER_ERRORS`, and PHP `TestInputs::QUALIFIER_ERRORS` and `TestInputs::qualifiersFor`.

## 0.38.0

### Minor Changes

- bdfc731: Every write honours an idempotency key. The `calmlens/testing` mock now replays a keyed request's first response, marked `Idempotent-Replayed`, for every POST, PUT, PATCH and DELETE, and refuses the same key on a different request with `idempotency/key-reused`, as CalmLens does. Before, only uploads, decisions, review requests and hash list entries did. A write with an `idempotencyKey` request option is retried like a read. When `ensureLenses` sends more than 100 new lenses, each request carries its own key, `<key>:chunk-<n>`, so the key can be at most 240 characters.

  `generateMediaTestCode` and `MEDIA_TEST_SIGNALS` are now exported from `calmlens/test-inputs`, next to the other test input helpers; `calmlens/testing` still exports them. `MockDatabaseStorage` now requires its folder methods (`createFolder`, `updateFolder`, `getFolder`, `listFolders` and `deleteFolder`), so `client.databaseStorage.getFolder(id)` type-checks under `strict`.

## 0.37.1

### Patch Changes

- 9a87027: The mock moderates audio, video, documents, websites and plain text over 4 MiB in the background, as CalmLens does, even when the upload waits for the decision: classifying one returns it still processing, the `moderate` callback receives it as queued, and by default it stays pending until the test completes its processing.
- bdebaac: Repeating an upload sent in parts with the same idempotency key resumes it without sending again the parts CalmLens already has: the client first asks which parts arrived, sending the first part's options without its bytes, then sends only the missing parts, or returns the asset if the upload already completed. Each SDK's mock answers that check as CalmLens does.

## 0.37.0

### Minor Changes

- bdb7eda: Mock decisions can set regional outcomes with `region(region, status, rule, category)` (`Region` in Go), reported in `classification.moderation.regions` as the API reports them. The mock CDN applies them for the viewer's region claim in the jurisdictions the project serves, as the CDN does: a region where the asset is blocked or purged returns `403` with `asset/not-available`, one where it is age-restricted needs `ageConfirmed`, and an asset whose outcome depends on the region needs a region claim (`viewer/region-required`). Display info reports the same availability.

### Patch Changes

- bdb7eda: The `ProcessingFeatureResults` type lists only the results of features a request can turn on in `processingOptions.features`.
- bdb7eda: The mock CDN withholds an asset that is still being moderated (queued or processing) while the project's `blockUnmoderatedAssets` setting is on, as the CDN does: its content returns `403` with `asset/not-available`, and its display info reports it unavailable. With the setting off, it is served before its decision.

## 0.36.0

### Patch Changes

- f94ea36: `createMockApiKey` throws `sdk/invalid-argument`, naming the grant, for a grant the API doesn't accept, such as an unknown action. `MockCalmLensServerClient` and `MockCalmLensAppClient` keep `maxRetries` at 0 when it is passed as `undefined`.

## 0.35.0

No changes in this release.

## 0.34.0

### Minor Changes

- c0e1734: Project settings no longer include `linkCheckingEnabled`, which the API no longer accepts or returns.

## 0.33.0

### Minor Changes

- f913b70: Policy settings, asset classification results, moderation sources, event types and fact keys list only what the API accepts and returns, so a policy update can no longer include a setting the API refuses. Policy `settings` are always complete: an update replaces them, so give every category's settings, starting from the policy you retrieved to change one.

### Patch Changes

- f913b70: `events.list` refuses `types` that aren't an array of event types with `sdk/invalid-argument` before sending, as the other SDKs do. `MockCalmLensAppClient` lets a token signed with `uploadTokens.sign` upload one asset, as CalmLens does: another upload with it fails with `upload-token/used`, and an upload that fails leaves it unused.

## 0.32.0

### Minor Changes

- 8758b46: Breaking: assets no longer have a `description`. `Asset` drops the field, and uploads, `text.classify` and `assets.update` no longer take it (Java's `setDescription` and `clearDescription`, Rust's `description` and `clear_description` and Go's `Description` fields are gone). Keyword search now finds text by its own words: `matchedFields` reports `content.extractedText` instead of `description`, and each mock's search matches the text an asset keeps until its content is removed.

### Patch Changes

- 74e08cf: Asset URLs default to the `rendered` resource: `getAssetUrl` and `signAssetUrl` (and each SDK's equivalents) return a URL ending in `/rendered` when no resource is given, so it loads as it is, and sign it for `rendered`. A lens or transform given without a resource applies to the rendered file instead of being refused.
- 3845a35: Uploads follow the API's document limits: PDFs can be up to 2,000 MiB and other documents (Word, spreadsheets, presentations, OpenDocument and RTF) up to 50 MiB, whether they are sent in one request or in parts. Text and other files can still be up to 5,000 MiB. Each SDK refuses a larger document whose size it knows with `upload/too-large` before sending any of it, with the limit in `limitBytes`, instead of the API refusing it once the upload has begun.
- 1c4be75: `paintTestImage` also returns the test image as `png` bytes, ready to upload, as the other SDKs do, alongside its `rgba` pixels.
- ca7557b: The mocks match hash list entries as CalmLens does, by distance: a hash up to 31 bits away matches, a block list blocks matches up to 16 bits away and flags looser ones, and the closest come first. `setPerceptualHash` (`set_perceptual_hash` in Python, Ruby and Rust, `SetPerceptualHash` in Go) declares the perceptual hash and quality the mock gives an image with exactly those bytes, so a test can make a resized or recompressed copy a near match of a listed image.

## 0.31.1

### Patch Changes

- ec61931: In `calmlens/testing`, `assets.decide` now settles a review the asset is waiting for, as the API does for a decision made with an API key: `classification.moderation.pendingReview` becomes `null`. A decision matching the asset's current status settles the waiting review and leaves the decision as it is, and is refused with `asset/decision-unchanged` only when no review is waiting. A context reference that isn't an asset ID is refused with `validation/invalid-request` (`validation/invalid-format` at `context.items.<index>.assetId`), as the API does, instead of `context/asset-not-found`.

## 0.31.0

### Minor Changes

- 5f6e404: A reply's `context.items` are now the earlier posts' assets, `{ assetId }`, instead of their text and author: moderate each post as it arrives and reference the earlier ones by asset ID. CalmLens reads each referenced post's text and author from its asset, and a post whose content has been removed no longer counts. The SDK sends the references as given, and CalmLens picks the ones it uses, so `selectModerationContextItems`, `MODERATION_CONTEXT_USED_ITEMS` and `MODERATION_CONTEXT_USED_CHARACTERS` are removed. A reference to an asset the project doesn't have rejects with `context/asset-not-found`, naming it in `details.assetId`. In `calmlens/testing`, the mock reads referenced posts from its own assets in the same way. This is a breaking change.

## 0.30.0

### Minor Changes

- 16d0be8: Events name what they are about in one `resource`: `{ kind, id, sequence }`, or `null` for an event about no resource. `kind` is `"asset"`, `"member"` (a project membership, whose `id` is a membership ID such as `mem_…`) or `"api-key"`, and kinds added after your SDK version parse too. `sequence` increases with each event about that resource. It replaces `assetId` and `assetSequence`. `isNewerAssetEvent(event, lastSequence)` is now `isNewerEvent(event, lastSequence)`: `true` for an event about no resource, when `lastSequence` is `null` or `undefined`, or when `event.resource.sequence` is higher. `client.events.retrieveAsset(event)` retrieves the asset only for a resource of kind `asset`. An asset's `eventSequence` is now `sequence`, the `resource.sequence` of its latest event. This is a breaking change.

  In `calmlens/testing`, `enqueueEvent({ assetId })` gives the event a `resource` with that asset's next `sequence`, and `resource: null` without one. `calmlens listen` forwards each resource's events in `resource.sequence` order. The `EventResource` and `EventResourceKind` types are exported.

## 0.29.2

### Patch Changes

- 0019fe1: `paintTestImage`, `generateTestTextCode` and `generateMediaTestCode` reject an invalid scenario, signal or key with an `sdk/invalid-argument` `CalmLensError`; for an invalid scenario, `details.path` names the offending field.

## 0.29.1

No changes in this release.

## 0.29.0

### Minor Changes

- c1a57bf: `client.assets.retrieveByExternalId({ externalId })` retrieves the project's asset with that external ID, such as the one an `asset/duplicate-external-id` error names in `details.assetId`.

  `client.assets.requestReview({ assetId, note })` sends an asset to the project's human review queue, for example when one of your users reports it. It resolves with the review: a new one with the reason `reported` (HTTP 201), or the review already waiting for the asset (HTTP 200). It rejects with `asset/not-reviewable`, whose `details.reason` is `child-asset`, `not-moderated` or `content-unavailable`, and with `asset/held`. The `AssetReviewRequest` and `RequestAssetReviewOptions` types are new.

  The new `deadlineMs` request option bounds a whole call: every attempt, the waits between retries (`Retry-After` included) and `assets.waitForDecision`'s polling. Once it passes, the call rejects with `sdk/timeout` and makes no further attempt, and a retry whose wait would reach it isn't made, so the last error is raised instead.

  `MockCalmLensServerClient` from `@calmlens/sdk/testing`:
  - implements `assets.retrieveByExternalId` and `assets.requestReview` as the API does. A report queues a pending review, sets the asset's `pendingReview` and records `asset.review-requested` with its `review-id` and `note` facts.
  - gives its API key the ID `MOCK_API_KEY_ID`, so events' `actor.id` and reviews' `decidedBy.id` are set as in production.
  - `failNextRequest(failure, { times })` fails the next `times` requests. `failRequests(failure, options)` fails every matching request until `clearFailures()`.
  - `serveUrl(url, { content, type })` makes a URL upload of that URL store the content and take its type from the content type, such as an image for `image/png`.
  - matches image uploads against hash list entries by their exact bytes. A match takes its list's action, and a block match blocks the image with `source: "hash-list"`. Images now get a `content.perceptualHash`, so `hashLists.addEntry({ assetId })` works in the mock.
  - serves a public asset's placeholder whatever its decision, blocked included, as the CDN does.
  - replays `Idempotency-Key` for decisions, hash list entries and review requests, as for uploads, and ignores it on endpoints the API doesn't run idempotently.
- 5aa75dc: Events no longer carry a copy of their asset: webhook deliveries, `events.list` and `toWebhookEventPayload` keep `assetId`, `assetSequence` and `facts`, and drop `asset`. To read an event's asset as it is now, call `client.events.retrieveAsset(event)`, which resolves to `null` for an event that isn't about an asset. Every asset has a new `eventSequence`: the `assetSequence` of its latest event when it was read, or 0 before its first. An event with a higher `assetSequence` happened after the state you retrieved. The `EventAsset` type is removed. This is a breaking change.

  `MockCalmLensAppClient` now throws `sdk/invalid-argument` for a `mockOptions.preset` key that an upload preset definition doesn't take, such as the earlier `requireToken`, `maxFileSizeInBytes`, `showDecisions` or a top-level `retainContent`, and names each such key, instead of ignoring it. The mock's `asset/duplicate-external-id` error now carries `details.assetId`, the asset that already holds the external ID, as the API's does.

## 0.28.2

### Patch Changes

- 1a72eca: `MockCalmLensAppClient`'s `mockOptions.preset` takes the same names as an `uploadPresets.ensure` definition. `requireToken: true` is now `access: "token"`, `maxFileSizeInBytes` is `maxSizeInBytes`, `showDecisions` is `revealDecision`, and `retainContent` moves into `processingOptions`. `processingOptions.features` turns on features such as face and person detection for the preset's uploads. The Go README's quick start reads `Moderation.Decision`, and the Rust `testing` docs show the current version.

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
- 35f88ab: Read the text moderation decision from `classification.moderation.decision` in the JavaScript quick start.

## 0.27.5

### Patch Changes

- fee15d6: Cross-fade image placeholders instead of unmounting them on load, skip the fade for images already in the browser cache, resize rendered images responsively by default in `CalmLensAsset`, and consolidate `CalmLensImageViewer` and `CalmLensWebsiteViewer` into `CalmLensAsset`.

## 0.27.4

### Patch Changes

- 1bc5e45: Add the `website-unavailable` failure reason: a website that refuses its page with an HTTP error, or shows a bot check instead of its content, fails with it rather than `processing-error`. Retry it once the page is reachable.

## 0.27.3

### Patch Changes

- a7b2802: Add the `upload/rate-limit-reached` error code (429): an organisation past its upload rate, 100 uploads every 10 seconds unless raised, is refused with `Retry-After`. Websites count towards that rate like any other upload, so the project setting `websiteSubmissionsPerMinute` and the error code `upload/website-rate-limit-reached` are removed.

## 0.27.2

### Patch Changes

- b01aaa9: Accept Word macro-enabled documents (DOCM, `application/vnd.ms-word.document.macroenabled.12`) as uploads, as XLSM and PPTM already are: their text, images and pages are moderated like a DOCX's.

## 0.27.1

### Patch Changes

- aacd8c6: Publishes the JavaScript SDK's `Blob` and `File` content support from 0.27.0 to npm, which didn't receive that release.

## 0.27.0

### Minor Changes

- 0c764ef: Pass a `Blob` or `File` as `content` to `assets.create` and `assets.classify`, on the server client and the upload preset client: its own type is the content type. Through an upload preset, a `File`'s name is the asset's name unless you pass `name`. A `Blob` without a type is rejected with `upload-payload/invalid` before anything is sent. `{ data, type }` and the other content forms work as before.

### Patch Changes

- 67cc5e5: A document fitted to the viewer's width now fills it edge to edge, without a margin around the
  page. The default height `CalmLensAsset` gives documents, text and spreadsheets without an
  `aspectRatio` no longer outranks a height your own class sets.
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

  Earlier versions expect `classification.moderation.status` and reject every asset response from
  the current API with `sdk/invalid-response`, so upgrade to 0.26.1 or later.
- 1bee633: `calmlens plan`, `apply`, `trigger` and `listen` take `--json`, which prints JSON on standard output
  (for `listen`, one line per delivery attempt) and the readable output on standard error.
  `calmlens plan --detailed-exitcode` exits 2 when the project would change. `--log-level` (or
  `CALMLENS_LOG`) logs the CLI's CalmLens requests to standard error. `--profile <name>` (or
  `CALMLENS_PROFILE`) keeps a separate login per profile, so several projects can be signed in at
  once.

  `CalmLensProvider` (React and React Native), `provideCalmLens` (Vue) and `setCalmLensContext`
  (Svelte) give every uploader beneath them the same `uploadPresetId`, `tokenUrl`, `token`,
  `baseUrl` or `createClient`.

  The type declarations need TypeScript 5.9 or later, which every build now checks.
- 954be6b: `CalmLensServerClient` reads `CALMLENS_API_KEY`, `CALMLENS_PROJECT_ID` and `CALMLENS_BASE_URL`
  from the environment when you leave them out, in runtimes that have one, so
  `new CalmLensServerClient()` is enough on a configured server. `appInfo: { name, version, url }`
  appends your app to the user agent.

  Every method that sends a request takes optional request options after its own options:
  `signal`, `timeoutMs`, `maxRetries`, `idempotencyKey`, `headers`, and `extraQuery` and `extraBody`
  for API fields this SDK version doesn't know yet. They replace `withRequestOptions`, which is
  removed: pass `{ signal, timeoutMs }` to the call instead of deriving a client.

  `client.request(method, path, { query, body, headers })` sends any API request with the client's
  key, retries and error handling.

  Set `CALMLENS_LOG=info` or `debug` (or the `logLevel` option, with an optional `logger`) to log
  retries, failures or every attempt, and pass `onAttempt` to receive each attempt's operation,
  path, status, request ID, duration and retry delay. Neither ever includes the API key, upload
  tokens, query strings or bodies.

  The `calmlens` CLI reads the API base URL from `CALMLENS_BASE_URL`, the name the SDKs use, instead
  of `CALMLENS_API_URL`.
- 55174f7: Match the JavaScript types to what the API sends and accepts. `Asset.visibility` is always
  present and never `null`. `assets.listChildren` requires its options, which hold the asset ID.
  Upload options accept `null` for `authorId` and `context`, as the API does. Member event facts
  list the `reviewer` role.
- ed09b69: Errors now have a class for each kind of failure, all extending `CalmLensError`:
  `CalmLensApiError` and its `CalmLensBadRequestError`, `CalmLensAuthenticationError`,
  `CalmLensPermissionDeniedError`, `CalmLensNotFoundError`, `CalmLensConflictError`,
  `CalmLensPayloadTooLargeError`, `CalmLensUnprocessableEntityError`, `CalmLensRateLimitError`
  and `CalmLensServerError`, plus `CalmLensConnectionError`, `CalmLensTimeoutError`,
  `CalmLensCancelledError`, `CalmLensInvalidArgumentError` (and its `CalmLensConfigurationError`),
  `CalmLensInvalidResponseError` and `CalmLensWebhookVerificationError`. `error.kind` names the kind
  and `error.isKind(kind)` checks it. `instanceof` works across copies of the SDK. API errors keep
  the response body as text in `error.body`, up to 4 KiB.
- f3e80fd: Every `list` method now returns a page you can await or iterate. Await it for one page, which has
  `hasNextPage()` and `getNextPage()`. Iterate it with `for await` to get every item across pages,
  or call `autoPagingToArray({ limit })` to collect up to 10,000 items. The separate iterators are
  gone: replace `assets.iterate(options)` with `assets.list(options)`, and likewise `iterateChildren`
  with `listChildren`, `iterateTimeline` with `listTimeline`, `iterateEntries` with `listEntries`,
  and `folders`, `hashLists`, `policies`, `lenses` and `uploadPresets` `.iterate` with `.list`.
  `events.pages(options)` is replaced by `events.list(options)`: iterating it yields every event
  waiting after the cursor, and `getNextPage()` walks it page by page.

  Results of successful calls now carry `lastResponse`, with the HTTP `status`, `requestId`,
  `headers` and, for uploads, the `idempotencyKey`. It isn't enumerable, so `JSON.stringify` and
  spreading leave it out. Methods declare it as `CalmLensResponse<T>`.

  `hls.js` and `pdfjs-dist` are now optional peer dependencies, so a server install no longer
  downloads them. Web apps that use the UI components install them alongside the SDK:
  `npm install calmlens hls.js pdfjs-dist`. React Native apps don't need them.
- 747237b: Align text classification options across languages: `visibility` is available in every SDK,
  and Python declares upload and text `tags`. Python's asset-ID option types now require `assetId`,
  matching the existing runtime requirement. Ruby declares the existing `link_checking_enabled`
  project setting. Rust's `search_indexing_budget_units` now accepts `f64`, matching the API's
  numeric budget; change integer literals assigned to it to floating-point literals.

### Patch Changes

- a53bad2: Aborting a request's own `signal` now also cancels the wait before a retry, so the call fails with
  `sdk/cancelled` at once instead of after the retry delay.

## 0.25.0

### Minor Changes

- d836147: Support the `asset.review-completed` event for both confirmed and changed review decisions. Its facts identify the review, decision, reviewer and whether the decision was applied to the asset.

## 0.24.0

### Minor Changes

- 66aa688: Configure retainContent through project settings. Offline mocks retain new uploads by default and resolve upload retention from an explicit upload value, then its preset, then project settings. Existing uploads retain their original choice.

  The processing option is now named `retainContent` in JSON and JavaScript, `retain_content` in Python and Ruby, and `RetainContent` in Go. Use the new name in upload options and configuration.

### Patch Changes

- 6b857e4: Clarify classification and moderation status labels in decision timeout messages.

## 0.23.1

### Patch Changes

- b3330a1: Return CDN responses with writable headers so servers can set their own caching or CORS policy while streaming the asset body.

## 0.23.0

### Minor Changes

- `content.hls` now has `status`, `reason` and `renditions`: it says whether a requested adaptive stream is `preparing` or `ready`, or `unavailable` with a reason (`allowance-used`, `billing-required`, `spend-limit`, `processing-failed` or `content-not-kept`), and lists its renditions once ready. Check `status` rather than whether `hls` is `null`. The asset component plays the stream only once it is `ready`. The offline mock prepares no stream, so it reports `null`. This replaces the separate HLS status field added in 0.22.0.
- 9447a44: The mock matches CalmLens in more places. A private asset fetched with `fetchCdn`, without a grant or the API key, returns `404 asset/not-found` whatever its state. Each result in `classification.moderation.categories` includes `settings` and `source`. API-key uploads naming `uploadPresetId` take the preset's visibility, folder and processing options, keep to its type and size limits, and are refused for an unknown or paused preset or a visibility or folder that differs from the preset's. `mockDecision(status).pendingReview(reason, uncertainCategories?)` leaves a decision waiting for human review; `decide` clears it and `assets.decide` leaves it.

  `active` is optional in `ensureLens`, `ensureLenses` and `lenses.create`, and defaults to true. The `germany` test input preset has no category instances and an explicit block in Germany, as the testing guide describes; the `hate.regional-symbol` signal still sends a hate-symbol instance. An API key that can't be sent in a header, one with spaces or line breaks, now fails with `sdk/invalid-config` when the client is created.

- 928edde: Image transform options list only what the CDN accepts, and any other option fails locally with `sdk/invalid-argument`.

### Patch Changes

- c3bee2b: Adds the `sexual-artistic` qualifier, for sexual content that is art not made to arouse.

## 0.22.0

### Minor Changes

- d4f47e9: Events can report the new `configurator` role, and `auth/permission-denied` errors carry `details.role`, the least role that includes the permission in `details.permission`.
- 1c0eef1: An asset's `classification.moderation` names the policy that made the automated decision (`policy`: its `id`, its `revision` then and the `preset` release it used) and says when a human review is waiting (`pendingReview`: `requestedAt`, `reason` and `uncertainCategories`, `null` when none is waiting). A category's allowance or restriction `source` carries the `conditionScore` that triggered its rules, since a rule assessed as a whole can leave its qualifiers out of `raw`. A document or website decided by its parts lists the categories that decided it in `flaggedCategories`. The mocks keep no policies or review queue, so both new fields stay `null` in them.
- 11a2ca4: `calmlens listen` retries a failed delivery the way CalmLens retries webhook deliveries: network errors, timeouts, `408`, `425`, `429` and `5xx` responses get up to 7 attempts with the same `x-calmlens-delivery` ID, each signed again, after 1, 2, 4, 8, 15 and 30 seconds, or longer when a `Retry-After` header asks, up to 60 seconds. Later events wait until the delivery succeeds or gives up. The CLI's help lists every key of the forwarded body and the ways to install it without Node.js: the install script at `https://calmlens.com/install.sh` (`install.ps1` on Windows), Homebrew and the release downloads.
- 008473f: Manage a project's configuration in code. `uploadPresets.list`, `iterate`, `ensure` and `delete` read upload presets and create or replace them by key; `projectSettings.get` and `update` read and replace the project's settings; `metadataFields.list`, `ensure` and `delete` manage its metadata fields. Each change can send the `revision` you read, so a change made since is refused instead of overwritten, and the mock client serves all of them. The `calmlens` CLI adds `calmlens plan` and `calmlens apply`, which compare a `calmlens.config.json` file listing the project's policies, upload presets, lenses, metadata fields and settings with the project and make the differences; `--prune` also deletes presets, lenses and metadata fields the file doesn't list.
- 11fd85b: `content.hlsStatus` says whether a requested adaptive stream is `preparing` or `ready`, or `unavailable` with a reason (`allowance-used`, `billing-required`, `spend-limit`, `processing-failed` or `content-not-kept`). The offline mock prepares no stream, so it reports `null`. Adds the `media/duration-limit` error code: audio or video whose file states it is over the duration limit is refused at upload, with `details.durationSeconds` and `details.limitSeconds`.
- 52cfb90: Errors raised by the SDK itself, with no HTTP response, report `error.isLocal()` as `true`. That covers invalid arguments and options, content checked before it is sent (such as `upload/unsupported-type` for an unsupported type), timeouts, cancellations and connection failures. They carry the code the API would use, with no `status` or `requestId`, so branch on `code`.

  `MockCalmLensServerClient`'s `assets.waitForDecision` accepts `signal`, as the real client does, and stops with `sdk/cancelled` when it aborts. `withRequestOptions` on a mock client keeps answering from the in-memory API.

  `json-schema-to-ts` is no longer installed with the package; it was only used to build it.

- 1d9a0d0: Uploads no longer put asset fields in the URL. Text is sent as a JSON body, and files and first multipart parts as a `multipart/form-data` upload form: the name, description, metadata, tags, author, conversation context, external IDs, folder, upload preset and processing options go in its `options` part and the bytes in its `file` part, so none of them appear in proxy, CDN or server logs. The query string holds only `wait`, `contentType`, sizes and part numbers. The offline mock reads uploads the same way and refuses asset fields in a query string with `upload/options-in-query`, as the API does.

### Patch Changes

- Every project recognises its test inputs: the project setting that turned them on is gone, so test codes and test images made with the current signed format are always recognised. Nothing changes in how you generate or detect them.

## 0.21.0

### Minor Changes

- b6cd3f9: `API_ERROR_CODES.ASSET_CHILD_NOT_DELETABLE` (`asset/child-not-deletable`, HTTP 409) is returned when `assets.delete` or an `assets.batch` deletion names an asset extracted from another (one with a `parentId`): delete the asset it was extracted from instead, which deletes it too.

- febbe1f: One URL per asset, and `CalmLensAsset`, which shows any asset from it.
  - `cdn.getAssetUrl({ projectId?, assetId | externalId, resource?, lens?, transform?, viewerClaims? })` builds an asset's CDN URL without a request, on the server client and on `CalmLensAppClient` (which takes `projectId` and `cdnBaseUrl` options for it). Without `resource` it returns the asset URL, which every resource is a path beneath; with one, that resource's URL. `externalId` names the asset by the ID it was uploaded with (`ext:` in the URL). A lens or transform needs a resource that takes one (`rendered` or `preview`). Viewer claims are a query, left out when they are the defaults. The new `info` resource is the asset's display info.
  - `cdn.signAssetUrl({ assetId | externalId, expiresIn?, original?, resource?, lens?, transform?, viewerClaims?, projectId? })` signs a private asset's URL on your server and returns `{ url, expiresAt }`: every resource is a path beneath it, `/original` only with `original: true`. Resources, lenses, transforms and viewer claims are appended as `getAssetUrl` appends them and aren't part of the signature. It replaces `assets.createSignedUrl`, which is removed with the standalone `getAssetUrl` export, `SIGNED_CDN_RESOURCES` and the `SignedUrl`, `SignedCdnResource`, `CreateAssetSignedUrlOptions` and `GetAssetUrlOptions` types.
  - `getAssetInfo(url)` (and the server client's `cdn.getAssetInfo`) reads an asset URL's display info: its type, size, rendered file, preview and stream, and `availability` (`available`, `age-restricted` or `unavailable`) for the viewer claims. New exported types: `AssetInfo`, `AssetAvailability`, `SignAssetUrlOptions`, `SignedAssetUrl`, `GetAssetInfoOptions`, `CdnAssetReference` and `CdnAssetLocation`.
  - `cdn.serve` takes `assetId` or `externalId` in place of `assetIdentifier`, and serves `rendered` unless you pass a resource.
  - `signed-url/original-not-granted` is a new error code: a signed URL without original access refuses `/original`.
  - `CalmLensAsset` replaces `CalmLensMedia` in React, Vue, Svelte and React Native, and `<calmlens-asset>` replaces `<calmlens-media>`. It shows any asset from its asset URL (`src`, public or signed), natively in the page: an image with responsive widths, a website's screenshot and link, video and audio with their adaptive stream, a document, text or spreadsheet through the asset viewers, or the preview still with `display="preview"`. It reads `{src}/info` once mounted unless you pass `info` (from `getAssetInfo` on your server), in which case the first render, on the server too, is the real element. Age-restricted content stays behind its blurred placeholder and a reveal button (`onAgeConfirmRequest`); content the CDN refuses shows the unavailable notice, and `renderUnavailable` and `renderAgeGate` replace the notices. `onExpired` returns a fresh signed asset URL, beneath which a player resumes where it stopped. Options come in groups (`image`, `video`, `document`, `spreadsheet`), and `onLoad`, `onError`, `onAvailabilityChange`, `onPlay`, `onEnded` and `onTimeUpdate` report what happens. It requests nothing until it has a `src`. React Native shows images, video and audio (through `renderPlayer`) and previews, and other types as their preview still with an action that opens them. The asset viewers take `src` and `onExpired` in place of `getSignedUrl` and `cdnBaseUrl`, and the document viewer takes `initialPage`.
  - The mock client signs asset URLs its CDN serves, by asset ID or external ID, until they expire, serves `/info`, names assets by `ext:` external IDs, and adds `fetchCdn(url)`, which fetches one of its CDN URLs as a browser would, without the API key. The `signedUrlBaseUrl` mock option is removed.
- 65d4c91: Asset viewers for images, websites, text, documents and spreadsheets (preview).
  - `CalmLensImageViewer`, `CalmLensWebsiteViewer`, `CalmLensTextViewer`, `CalmLensDocumentViewer` and `CalmLensSpreadsheetViewer` in React, Vue and Svelte, and the `<calmlens-image-viewer>`, `<calmlens-website-viewer>`, `<calmlens-text-viewer>`, `<calmlens-document-viewer>` and `<calmlens-spreadsheet-viewer>` custom elements. Each takes the asset URL (`src`, public or signed) and the `asset` (its display info from `getAssetInfo`, or the asset from the API), and `onExpired`, which they call for a fresh signed asset URL when one stops working, such as once it expires. `CalmLensAsset` shows documents, text and spreadsheets through them. `calmlens/ui` has the framework-free viewers (`createImageViewer` and the others) and `getAssetViewerKind`, which names the viewer for an asset.
  - The image viewer fits the rendered image inside its element over its placeholder; the website viewer shows the screenshot with a link to the page's `externalUrl`; the text viewer shows text as text, never as markup.
  - The document viewer shows a PDF (or a document rendered as one) a page at a time with pdf.js, which is a new dependency (`pdfjs-dist` 6.4.299) loaded only when a document is shown: page and zoom controls, keys, each page's text for screen readers, and a link to the PDF when it can't be shown. `pdf.workerSrc` reads documents in a worker your app serves.
  - The spreadsheet viewer shows the sheets of a spreadsheet's extracted text as tabs and tables, a page of rows at a time (`pageSize`), with hidden sheets, rows and columns marked. `parseSpreadsheetText` reads that text.
- f73b740: Each API failure has one error code, named resource first, and `CalmLensError.details` tells its cases apart.
  - Invalid requests fail with `validation/invalid-request`; `details.issues` lists each problem's `path`, `message` and issue `code`, such as `validation/too-big`. `details.path` is gone.
  - `upload/too-large` (HTTP 413) replaces `upload/file-too-large`, `upload/multipart-image-too-large` and `upload-preset/too-large`, with `details.limitBytes` and `details.source` (`plan` or `preset`). The SDK's own size checks fail with it too.
  - `upload/unsupported-type` (HTTP 415) replaces `upload/invalid-mime-type`, `upload-preset/content-type-not-allowed` and `image/unsupported-format`, with `details.source` (`calmlens` or `preset`).
  - `asset/held` (HTTP 423, `details.hold` `safety` or `copyright`) replaces `asset/safety-held`, `appeal/safety-held` and `copyright/content-held`; `image/too-large` (`details.limit`) replaces `image/input-limit` and `upload/image-exceeded-max-dimensions`; `auth/permission-denied` (`details.permission`) replaces `asset/api-key-missing-permission`.
  - Renamed codes: `api-key/invalid`, `api-key/missing`, `api-key/project-mismatch`, `api-key/not-accepted`, `session-token/expired`, `session-token/invalid`, `cursor/invalid`, `filter/invalid`, `ordering/unsupported-field`, `request/unsupported-content-type`, `request/route-not-found`, `server/internal-error`, `viewer-claims/invalid`, `viewer-region/invalid`, `transform/invalid`, `transform-options/invalid`, `upload-payload/invalid`, `upload-part/invalid-number`, `image/invalid`, `hash-list-entry/not-found`, `hash-list-entry/limit-reached`, `support-ticket/not-found`, `upload/website-rate-limit-reached`, `remote-url/not-allowed`, `remote-url/invalid`, `remote-url/unavailable` and `remote-url/too-many-redirects`. Usage limits fail with `usage/free-uploads-exhausted` and `usage/uploads-paused`.
  - `API_ERROR_CODES` names follow: `UPLOAD_TOO_LARGE`, `UNSUPPORTED_UPLOAD_TYPE`, `ASSET_HELD`, `IMAGE_TOO_LARGE`, `INVALID_IMAGE`, `INVALID_REQUEST`, `MISSING_API_KEY`, `FREE_UPLOADS_EXHAUSTED`, `UPLOADS_PAUSED`, `UNSUPPORTED_ORDERING_FIELD`, `WEBSITE_RATE_LIMIT_REACHED` and `REMOTE_URL_TOO_MANY_REDIRECTS`.
  - The testing mock answers with the same codes and details.
- a4b6d13: Events say who caused them, the events feed can be filtered, and batch operations can be followed.
  - Every event has `actor: { type, id }`: a `user` (a person in the portal, or an assistant acting for one), an `api-key`, `automated` moderation or CalmLens itself (`system`). It replaces the `decided-by` fact and the per-type ID facts (`reviewer-user-id`, `invited-by-user-id`, `removed-by-user-id`, `changed-by-user-id`, `transferred-by-user-id`, `created-by-user-id`, `revoked-by-user-id`).
  - `events.list` and `events.pages` take `types` and `assetId`. A cursor belongs to the filters it was issued with.
  - `assets.batch` resolves with `{ batchId, status: "queued", assetCount }`, and the `asset.deleted` and `asset.content-removed` events it causes carry a `batch-id` fact.
  - `assets.deleteContent` is now `assets.removeContent`, and its options type `RemoveAssetContentOptions`.
  - Renamed and split event types: `asset.progress-updated`, `usage.free-uploads-exhausted`, `usage.uploads-paused` (with `resumes-at` in milliseconds), `connector.disabled`, `project.member-left` (no more `left` fact on `project.member-removed`) and `api-key.deleted` (no more `action` fact on `api-key.revoked`). `project.transferred` has `method` (`handover` or `move`) in place of `handover`.
  - Hash matches name `hashListId` and `hashListEntryId`, and hash list entries name their source asset `assetId`. The failure reasons `free-upload-limit` and `spend-limit` are `free-uploads-exhausted` and `uploads-paused`.
  - The testing mock records `actor`, filters its feed, and answers batches with a batch ID.
- be51f09: Every list pages and sorts the same way, policies are an organisation resource, and lenses can be managed one by one.
  - List methods take `sort`, a comma-separated list of fields descending when prefixed with `-` (such as `"-createdAt,id"`), in place of `ordering`, and every page is `{ items, nextCursor, hasMore }` (folders also return `ancestors`). `assets.list` filters by folder through `filter` (`folderId==fldr_…`) and no longer takes `folderId`; `assets.search` takes `pageSize` in place of `limit`.
  - Every list has an iterator: `folders.iterate`, `hashLists.iterate`, `hashLists.iterateEntries`, `policies.iterate`, `lenses.iterate` and `assets.iterateTimeline`, beside `assets.iterate` and `assets.iterateChildren`.
  - Policies are read and changed by ID for the API key's organisation: `policies.list` returns a page, `policies.retrieveAssigned` returns the project's policy, and `policies.reset` and `policies.upgrade` replace `policies.applyPreset`. A policy's `preset.mode` (`live`, `pinned` or `copy`) replaces `preset.own` and `automaticUpdates`. Policy settings define every category with its `action`, `allowances` and `restrictions`, and rules no longer have `match`.
  - `lenses.list`, `lenses.iterate`, `lenses.create`, `lenses.retrieve`, `lenses.update` and `lenses.delete` manage a project's lenses. Lenses have no `version`: `ensureLens` and `ensureLenses` change a lens to the definition sent, and the CDN serves the new definition.
  - Uploads send `wait` in place of `queue`; `assets.uploadPart` takes `wait` to override the choice saved when the upload started. `uploadTokens.sign` takes `expiresIn` in place of `expiresInSeconds`.
  - Assets list `tags` and `metadata` as empty lists and `visibility` always; moderation fields are `null` until moderation decides, `raw.hashMatches` is always a list, OCR's text regions are `classification.ocr`, and feature results no longer include `stage`.
  - `getEventFact(event, key)` and `getEventFacts(event)` read an event's facts.
  - The testing mock follows all of these.
- b2fb53c: Long audio and video, rendered media and previews.
  - `assets.listTimeline({ assetId, cursor?, pageSize? })` pages through every segment of an audio or video asset's findings timeline in time order, from `GET /v1/projects/:projectId/assets/:assetId/timeline` in the client's project. Pass each page's `nextCursor` back unchanged; cursors are opaque.
  - `classification.moderation.timeline` is `{ segmentCount }` for an audio or video asset with a findings timeline, and `null` otherwise. `classification.moderation.raw` no longer includes the timeline.
  - `classification.progress` reports `completedSections` and `totalSections` while long media is analysed in sections, and the `asset.processing-progress` event reports the same. The failure reasons include `media-limit` and `spend-limit`.
  - `content.rendered` describes the asset's displayable file (`kind` `image`, `pdf`, `video` or `audio`, with its `format`, `width`, `height` and, for audio, waveform `peaks`), and `content.preview` describes its still image (`width`, `height`, `thumbhash` and `averageColor`). They replace `content.image`. The file's own `width`, `height`, `durationSeconds`, `pageCount`, `perceptualHash` and `perceptualHashQuality` are on `content`, and `content.fileMetadata` is now `content.metadata`. New exported types: `AssetRendered`, `AssetRenderedKind` and `AssetPreview`.
  - The CDN's new `preview` resource serves the asset's still image: the image itself, a document's first page or slide, a website's first screen, a video's poster frame or an audio waveform. `cdn.getAssetUrl`, `cdn.signAssetUrl` and `cdn.serve` accept it, and it takes lenses and transforms. The `rendered` resource takes them only when it is an image; the CDN answers `asset/invalid-transform` otherwise, and `asset/no-rendered-version` for a resource the asset doesn't have.
  - The mock client serves the timeline endpoint (empty, as the mock analyses no media), fills `content.rendered` and `content.preview` for each asset type, serves the `preview` and `rendered` resources as the CDN does, and gives mock assets a `null` progress and timeline.
  - Audio and video can be up to 2 GiB when sent in parts, whether `assets.create` and `assets.classify` split a large file or you use the multipart part API; one request still takes up to 50 MiB. Before billing is set up, the API keeps every audio and video upload to 50 MiB and answers `upload/file-too-large`.
- 401e477: `MockCalmLensServerClient` filters assets like the API: only the documented asset fields and the `==`, `!=`, `>`, `>=`, `<`, `<=`, `=in=` and `=out=` operators, with any other field or operator, such as `=like=` or `=gt=`, refused with `validation/invalid-filter` (HTTP 400). `*` wildcards ignore case, a number field needs a number, and a comparison never matches a missing value. Ordering by a field other than `createdAt` or `id` is refused with `validation/invalid-value`.
- 4bcaf59: `MockCalmLensServerClient` filters `tags` like the API: only `=in=`, an asset with any of the tags, and `=out=`, an asset with none of them, including one without tags. Any other operator on `tags`, such as `tags==homepage`, is refused with `validation/invalid-filter` (HTTP 400).
- d6a079a: Moderation outcomes are reported as statuses, reviews no longer carry personal data, and uploads take tags.
  - `classification.status` is `queued`, `processing`, `completed` or `failed`. `queued` replaces `pending`: the asset is waiting for its content, such as a multipart upload still receiving parts, or for its turn. An asset is settled once it is `completed` or `failed`.
  - `assets.waitForDecision` and `isAssetDecided` return once the asset is settled, and keep waiting while it is `queued` or `processing`, even when a reviewer has already decided it. A failed asset is returned with its `classification.failureReason`.
  - Each review in `classification.moderation.manualReviews` has `decidedBy` (`{ type, id }`, with `type` `user` or `api-key` and the user's or API key's ID) and `applied`, which replaces `appliedToAsset`. Reviews no longer include `reviewerName` or `reviewerEmail`.
  - `classification.moderation.automatedStatus` (`allowed`, `limited`, `age-restricted`, `blocked` or `purged`) replaces `automatedAction`, and is absent before a decision.
  - Each regional decision in `classification.moderation.regions` has a `status` (`limited`, `age-restricted`, `blocked` or `purged`) in place of its `action`.
  - `classification.moderation.linkSafety.links` lists the checked links that take the link-safety action, each with its `url`, `finalUrl`, `redirects`, `source`, `verdict` and `evidence`, in place of their indexes.
  - A category's `source` names the deciding allowance or restriction rules as `indexes`, the decisive rule first, in place of a single `index`.
  - Assets no longer include `classification.labels`, `classification.moderation.testCategoryActions`, `classification.moderation.testRegionalActions`, `processingOptions` or the policy-condition answers in `classification.moderation.raw.categories`. `processingOptions` remains an upload option. The `ClassificationLabel` type is removed.
  - `assets.create`, `assets.classify` and `text.classify` take a `tags` option, an array of strings, which the asset keeps in `tags`. Uploads through an upload preset can't set tags.
  - An upload through an upload preset (`UploadedAsset`) now has `upload` (`status` and `partsReceived`) and `classification` (`status`, `failureReason` and, when the preset shows decisions, `moderation.status`), in place of its top-level `status`. The uploader keeps checking an upload until it is settled, and shows one whose processing failed as failed, uploading it again on retry.
  - Event facts: `asset.region-restricted` reports `status` (`limited`, `age-restricted`, `blocked` or `purged`) in place of `action`, `asset.link-flagged` reports `link-status` (`limited`, `age-restricted` or `blocked`) in place of `link-action`, and `asset.review-requested` reports `automated-status` in place of `automated-outcome`. The asset snapshot's `classification.status` is `queued` where it was `pending`.
  - The mock clients follow: an open multipart upload is `queued`, reviews record `decidedBy` as the mock API key with `applied: true`, decided assets carry `automatedStatus`, created assets keep their `tags`, browser uploads return the new `UploadedAsset` shape and refuse `metadata`, `tags`, `authorId`, `context` and `processingOptions` with `upload-preset/field-not-allowed`, and assets no longer include `processingOptions`.
- a3c2fb3: Requests that fail with HTTP 500 (`misc/internal-error`) are retried like other transient errors, with the same backoff and idempotency keys; a 501 still isn't. The `asset/no-rendered-version` error code is available for a CDN request for a rendered version an asset doesn't have. The mock client signs viewer claims into signed URLs as the API does, gives an `asset.<status>` event the status it announces, and records an API key's decision with `decided-by` set to `api-key`. The mock app client takes a browser upload's `externalId` from its upload token, as the API does. `calmlens listen --help` describes the forwarded webhook body as it is sent, and `calmlens trigger` points to Project settings for the test input key.
- 1a65634: Adaptive streaming of audio and video, and the embed page (preview).
  - The CDN's new `hls` resource serves an audio or video asset's adaptive stream, its HLS master playlist at `/hls/index.m3u8` (its playlists and segments are beneath `/hls/`), and the new `embed` resource serves an HTML page at `/embed` that shows the asset in an iframe. `cdn.getAssetUrl`, `cdn.signAssetUrl` and `cdn.serve` accept both. Neither takes a lens or transform; the SDK refuses one with `sdk/invalid-argument`, as it does for the original.
  - `content.hls` describes the stream once one is prepared (its `renditions`, each with `kind`, `width`, `height`, `bandwidth` and `codecs`), and is `null` for other assets and until then. New exported types: `AssetHls` and `AssetHlsRendition`.
  - `processingOptions.features.streaming: { enabled }` (the `StreamingFeatureOptions` type) turns streaming on or off for an upload; left out, the project's setting decides.
  - `CalmLensAsset` plays the stream of video and audio that has one, in React, Vue, Svelte and the custom elements: natively where the browser plays HLS (Safari and iOS), through hls.js where it has Media Source Extensions, and otherwise, or once the stream fails, from the rendered file. hls.js is loaded only when a stream plays that way. When a signed asset URL expires mid-playback, `onExpired` supplies a fresh one and playback resumes where it stopped. `video={{ stream: false }}` (`no-stream` on the custom element) plays the rendered file.
  - In React Native, `renderPlayer` receives the stream as `src` when there is one, with `streaming: true`, and is rendered again with the rendered file if the stream fails.
  - The mock client prepares no stream, so `content.hls` is `null`; it answers `asset/no-rendered-version` for `hls`, and serves an embed page for every asset it may deliver.
- f5c796b: Test scenarios can declare person and face detection results: `detections.people` and `detections.faces` list boxes (`[left, top, width, height]` in basis points of the image, 0 to 10000) with an optional confidence (0 to 100), each face optionally with an age (`"adult"`, `"minor"` or `{ low, high }`), or `"unavailable"` to report the feature as not evaluated. A list holds at most 32 entries. `TEST_INPUT_PRESETS` adds `oneFace`, `noFace`, `adultFace`, `minorFace` and `group`. Assets and event snapshots carry `classification.testInput`, and the mock reports the person and face detection an image upload turned on, finding nobody, and never marks an asset as a test input.
- d9b5400: Text codes and test images from `generateTestTextCode` and `paintTestImage` now use the current signed format, which CalmLens requires. `detectTestTrigger` and `detectTestImage` accept only a code that is the whole text or a test image that is the whole image, as CalmLens does. `calmlens trigger` sends codes in the new format. CalmLens recognises them only in projects with "Recognise test inputs" turned on. Codes and images made by earlier versions are no longer recognised.

## 0.20.0

### Minor Changes

- 244ef8e: `MockCalmLensServerClient`'s `projectId` is optional and defaults to `project-1`, and a `MockCalmLensAppClient` that creates its own server uses `project-1` too. `failNextRequest` throws `sdk/invalid-argument` for an `operation` the client doesn't have, and for `details` or `retryAfter` with a transport error or timeout, which they don't apply to.
- e1b32c3: Structured transform options are checked against the image transform schema before a CDN or signed URL is built: an unknown option (such as the earlier `{ type: "imageTransform", options: { ... } }` shape) or an invalid value (such as `width: 0` or `format: "bmp"`) fails with `sdk/invalid-argument`, naming each option, instead of building a URL the CDN refuses. Selector strings are passed to the CDN unchanged.

  Every SDK refuses an upload whose type CalmLens can't moderate (anything other than an image, audio, video, text, document or web page, such as `application/zip`) with `upload/invalid-mime-type` before sending it, as the API does.

  An option given as `null` (`None` in Python, `nil` in Ruby) is left out of the request, as if omitted, unless the API takes `null` for it, such as `description` to clear it or `folderId` for the project root. Passing `viewer_claims=None` to `create_signed_url` now works. In Java and Rust, `UpdateAsset`'s name is a plain optional string, since a name can't be cleared.

  The mock clients answer more like the API: they refuse `metadata` that isn't a list of `{ id, value }` items and `null` for fields the API refuses it for with the same `validation/...` error, refuse the same upload types, and their CDN refuses a transform it can't read (`asset/invalid-transform`) or whose options are invalid (`asset/invalid-transform-options`).

## 0.19.0

### Minor Changes

- e5f6372: Images can be uploaded in parts at any size up to 20 MiB, down to one final part: `upload/multipart-image-too-small` is gone. In every SDK, `assets.create` and `assets.classify` upload content larger than the part size (`partSizeBytes` in JavaScript, Java and PHP, `part_size_bytes` in Python, Rust and Ruby, `PartSizeBytes` in Go; 8 MiB by default, from 5 MiB to 64 MiB) in parts when its size is known and it can be read again: each part has its own idempotency key (`<key>:part-<n>`) and is retried on its own, and calling again with the same `idempotencyKey` resumes the upload. Content in parts can be up to each type's limit, so images up to 20 MiB no longer need manual parts.
- d2278ac: The events list response includes `excludedTypes` in every SDK: the event types the API key lacks the permission to receive (`ExcludedTypes` in Go, `excluded_types` in Rust, `excludedTypes()` in Java). Each SDK's offline mock returns an empty list, because its key holds every permission.

  `CalmLensServerClient` and `CalmLensAppClient` in the JavaScript SDK refuse an option a method doesn't take, such as a misspelt `externalId`, with `sdk/invalid-argument` naming the key before sending anything, as the Ruby, PHP and Python SDKs do. The app client also refuses options its upload preset sets, such as `folderId`.

- ce8ff47: `events.list` returns `excludedTypes`, the event types the API key lacks the permission to receive. `calmlens listen` warns about them when it starts, instead of printing "Event types: all" and leaving them out silently.
- df1539e: Breaking: a transform is now one set of image options, applied in one pass. Pass the options themselves, such as `{ width: 1024, format: "png" }`, where you passed `{ type: "imageTransform", options: { ... } }` or a list of steps; lenses take `transform` options in place of a `transforms` list. CDN URLs put a lens and its extra options in one path segment, such as `/rendered/@thumbnail,width=64`, and options in the URL replace the lens's own. Selector strings containing `/` or starting with `@` are refused with `sdk/invalid-argument`.
- 230efd9: The PHP SDK works with Guzzle 7 and Guzzle 8 (with Guzzle PSR-7 2 or 3 and Guzzle Promises 2 or 3), so it installs in Laravel 13 applications.

  The Ruby, PHP and Python SDKs refuse an option a method doesn't take, such as a misspelt `externalId`, with `sdk/invalid-argument` before sending anything; Python checks an options dict against the method's keyword arguments. `text.classify` without text fails with `sdk/invalid-argument` in every SDK, where it gave `upload/invalid-payload`.

  Every SDK refuses one-request content whose size it knows and that is over the upload limit with `upload/file-too-large` before sending it: images over 10 MiB, audio and video over 50 MiB and other files over 5,000 MiB. Every SDK's error codes include `image/invalid-input`, `image/unsupported-format` and `image/input-limit`.

  The JavaScript SDK's main, `/server` and `/app` entry points load no other package at runtime, so `calmlens/app` works from an import map without a bundler.

- a70206c: Generate signed test inputs in every SDK: text codes for a scenario, preset or category, and audio and video test phrases, from a project's test input key. Python `calmlens.testing.generate_test_text_code` and `generate_media_test_code`; Go `calmlenstest.GenerateTestTextCode` and `GenerateMediaTestCode`; Rust `calmlens::testing::generate_test_text_code` and `generate_media_test_code`; Ruby `CalmLens::TestInputs.generate_text_code` and `generate_media_code`; Java `TestInputs.generateTestTextCode` and `generateMediaTestCode`; PHP `CalmLens\Testing\TestInputs::generateTestTextCode` and `generateMediaTestCode`. Each SDK produces the same codes as the JavaScript SDK's `calmlens/test-inputs` and rejects invalid scenarios with `sdk/invalid-argument`.

### Patch Changes

- 27862d5: `waitForDecision` waits at most 2 seconds between checks, down from 5, so it returns sooner after a decision is made. It still checks again after 0.5 seconds, waits 1.5 times longer each time and stops at the same timeout.
- 871b4fe: The upload widget's progress bar counts a file uploaded in parts as one upload instead of restarting with each part. `createProgressFetch` counts the bytes of every request sent through it and takes an optional `totalBytes`, such as the file's size, to report against.

## 0.18.3

No changes in this release.

## 0.18.2

No changes in this release.

## 0.18.1

No changes in this release.

## 0.18.0

### Minor Changes

- 288de64: The package includes the `calmlens` CLI, which forwards your project's events to a local webhook handler and creates test events. Run it with `npx calmlens`, or install it with `npm install -g calmlens`: `calmlens` is now published on npm as the same package as `@calmlens/sdk`, at the same version. Standalone executables for macOS, Linux and Windows, and a Homebrew formula, are released in this repository.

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

- 22bbbba: Breaking: the UI components no longer add their stylesheet to the page at runtime. The React components render it with them, and React places it in the page's head once, including when rendering on the server, so React 19 or later is required. With Vue, Svelte or the web components, import `@calmlens/sdk/styles.css` once. `injectCalmLensStyles` is removed, and `unstyled` is now a React-only prop.
- 33e0087: Read `automatedAction`, `source`, `rule`, `flaggedCategories`, `regions` and policy-adjusted `categories` directly from `classification.moderation`. Detection findings move into `moderation.raw`, and `explanationComplete` replaces `policy.evidence`. Allowed automated actions are explicitly `allow`. The `policy` and `decision` wrappers and aggregate moderation scores are removed. Offline mock responses use the same structure. Go preserves the moderation response's complete JSON in `Extra`, reserving `Raw` for detection findings.
- 8cc1cae: Add `client.assets.batch({ assetIds, operation })`, which deletes up to 500 assets (`"delete"`) or removes their stored content (`"remove-content"`) in one request and resolves with `{ queued: true }`. It sends `POST /projects/:projectId/assets/batch`. Every asset must exist in the project and the API key needs `assets:delete` for its folder, or the request fails (`asset/not-found`, `auth/permission-denied`) and nothing is queued; once queued, the work runs in the background and records `asset.deleted` or `asset.content-removed` for each asset. The method refuses an empty list, more than 500 IDs, an empty ID or an unknown operation with `sdk/invalid-argument` before sending, and is not retried. The new `auth/permission-denied` error code is available as a constant. The `AssetBatchOperation`, `BatchAssetsOptions` and `BatchAssetsResponse` types are exported. `MockCalmLensServerClient` validates the batch like the API and applies it at once.
- 58840e7: Add `assets.decide` to record a reviewer's decision (`allowed`, `limited`, `age-restricted`, `blocked` or `purged`) with a required note. Breaking: every list now uses cursor pages. `folders.list` takes `cursor`, `pageSize` and `ordering` instead of `pageIndex`, `sort` and `direction`, and returns `items` and `nextCursor` instead of `folders`. `hashLists.list` takes `cursor` and `pageSize` and returns a `HashListPage` (replacing `HashListList`). `events.list` and `events.pages` take `cursor` and `pageSize` instead of `after` and `limit`, and return `items` and `nextCursor` instead of `events` and `cursor`; an unreadable cursor fails with `validation/invalid-cursor`. `MockCalmLensServerClient` implements `assets.decide` and the new list shapes.
- 105ccc2: Assets can now have the moderation status `limited`, decided by the new `limit` policy action. A limited asset is delivered exactly like an allowed one, from the same public URL, but is marked so your app can reduce its reach, such as keeping it out of recommendations, trending and notifications, ranking it lower or collapsing it. The new `asset.limited` event reports it. `<CalmLensMedia>` shows limited media like allowed media, and `MockCalmLensServerClient` accepts `limited` for `queuedOutcome`, `analyzedOutcome` and `decide`, serving it from the mock CDN like an allowed asset.
- 6232efc: `MockCalmLensServerClient` follows the API more closely:
  - `setApiKeyGrants(grants)` changes the mock API key's grants mid-test, and `failNextRequest` also takes an API error code, such as `"upload/limit-exceeded"`, to fail the next request with that error and its HTTP status.
  - Classified images get a placeholder: `cdn.serve` with `resource: "placeholder"` returns a PNG for public assets whatever their moderation status (private ones need `assets:download`), and `403` `asset/not-available` once the asset is purged, its content is removed, or it has no placeholder yet. Originals carry `Cache-Tag`, `X-Content-Type-Options` and `Content-Security-Policy`; images also carry `ETag` and `Expires`. Plain text uploads are served too.
  - Unset asset fields such as `description`, `externalId`, `tags` and `metadata` are `null`, as the API returns them. A completed multipart upload has `upload.partsReceived: null`, and `content.sizeInBytes` adds up its parts.
  - Multipart images must total 10 MiB to 20 MiB (`upload/multipart-image-too-small`, `upload/multipart-image-too-large`), parts must add up to a declared `totalSizeInBytes` (`upload/size-mismatch`), and `upload/invalid-part-number` details include `receivedPartNumber`.
  - Out-of-range `pageSize`, `limit` and search queries fail with the API's `validation/too-small` and `validation/too-big` (HTTP 400). Asset list cursors only continue the query they came from, and other cursors fail with `validation/invalid-cursor`. `events/invalid-cursor` details include `after`.
  - `assets.delete`, `assets.deleteContent` and `assets.retry` add `asset.deleted`, `asset.content-removed` and `asset.retried` events. A reviewer's `purged` decision removes the content with reason `requested` and adds `asset.content-removed` before `asset.purged`.
  - Uploads into an unknown folder fail with `folder/not-found`, `assets.update` keeps `externalId` unique, `assets.listChildren` fails with `asset/not-found` for an unknown asset, idempotency keys may contain inner spaces and are used without surrounding whitespace, as HTTP sends them, and folders sort by name with uppercase before lowercase.
- 958be0d: `MockCalmLensServerClient` now answers CDN requests like the CDN: blocked, purged and failed assets, and assets whose content was removed, return `403` with `asset/not-available` whatever the key, before any permission check. `decide(assetId, decision)` applies a reviewer's decision (`allowed`, `age-restricted`, `blocked` or `purged`) and adds the matching `asset.<decision>` event with a `decided-by: reviewer` fact. `assets.waitForDecision` takes no real time: an asset that stays pending fails with `sdk/timeout` straight away.
- 7c7f2a7: `MockCalmLensServerClient` and `MockCalmLensAppClient` take `mockOptions.moderate`, which replaces `queuedOutcome` and `analyzedOutcome`: a function that receives each asset the mock moderates with its content (`bytes`, and `text` for a plain-text upload), the trigger (`upload`, `retry` or `complete`) and whether the work is queued, and returns a status or a decision built with the new `mockDecision(status)`. `flag(category, score, qualifiers?)` and `notEvaluated(category)` record findings, and a decided asset gets a complete report: every category, the highest score and the policy's actions and `flaggedCategories`. `completeProcessing(assetId, decision?)` finishes a pending asset as moderation would. Uploads now add `asset.uploaded`, `asset.classified` and automated `asset.<status>` or `asset.failed` events to the events feed. `failNextRequest` takes `details` and `retryAfter` for API errors, and each queued failure fails one request, so retries can succeed. `clearCalls()` forgets recorded requests. `enqueueEvent` now resolves to the event, which carries the asset's snapshot when it names a stored asset, and `decide` refuses `pending` and `failed`.
- 656bae9: `MockCalmLensServerClient` and `MockCalmLensAppClient` now run the real `CalmLensServerClient` and `CalmLensAppClient` against an in-memory CalmLens API and CDN, so your tests exercise the client code your app runs. The mock server client is a `CalmLensServerClient` (`instanceof` holds), and every request gets the API's HTTP status, body, error body and `X-Request-Id`.
  - `calls` and `callsTo(operation)` list the requests the client sent: each is `{ operation, method, url, path, query, headers, body, status }` instead of `{ operation, options }`. A request several methods send matches each of them in `callsTo`, so `callsTo("text.classify")` also lists text uploads through `assets.classify`, and `calls` records them as `assets.classify`. Methods that send no request, such as `uploadTokens.sign` and an `ensureLens` answered from the lens cache, are no longer recorded. The `MockCalmLensOperationOptions` type is removed, and `MockCalmLensCall` no longer takes a type parameter.
  - `failNextRequest` fails the next request rather than the next method call, so options the client refuses before sending fail without using it. An `Error` that is not a `CalmLensError` now fails the request with `sdk/transport-error`, with the error as its `cause`, as an exception from `fetch` would; a `CalmLensError` is still thrown as is.
  - Options the client checks before sending, such as a missing asset name or an unsupported MIME type, now fail as the real client fails them, without an HTTP status or request ID.
  - `maxRetries` is accepted and defaults to 0; with retries on, the backoff takes no real time. `uploadTokens.sign` signs at `mockOptions.now` with a random nonce.
  - `MockCalmLensAppClient` uploads get the preset's `uploadPresetId`, and `mockOptions.preset.folderId` is documented.
  - `MockReviewDecision` is exported from `@calmlens/sdk/testing`.
- 6232efc: A redirect response now fails with `sdk/http-error` and the redirect's HTTP status (and request ID), instead of `sdk/transport-error`. It is not retried, and the redirect is still never followed. `assets.iterate`, `assets.iterateChildren` and `events.pages` now fail with `sdk/invalid-response` (with the cursor in `details.cursor`) when a page that says more pages follow returns a cursor the iteration has already used, instead of repeating pages or stopping without notice.
- 25d93f5: Follows the CalmLens API v1 contract:
  - `assets.list` and `assets.iterate` request `GET /v1/projects/{projectId}/assets`.
  - `ensureLens` sends its definition through `PUT /v1/projects/{projectId}/lenses`, the request `ensureLenses` uses.
  - Sort directions in `ordering` are lowercase: `"asc"` and `"desc"`.
  - API errors no longer carry `traceId` in `details`. `requestId` comes from the `X-Request-Id` header, or from the error body's `requestId`. `details` is the body's object as sent.
  - `API_ERROR_CODES` includes the validation codes and the new route, internal, authentication, search, transform, remote URL, copyright and permission codes.
  - Webhook bodies and `toWebhookEventPayload` use the same flat shape as `events.list` items: `{ id, projectId, type, severity, title, description, assetId, asset, facts, createdAt }`, without a `data` envelope. `parseWebhookEvent` and `isTestWebhookEvent` read that shape.
  - Listed events no longer include `userId`, `notify`, `updatedAt` or `readAt`; `description`, `assetId` and `asset` are `null` when absent.
  - `Asset` no longer includes `userId` or `content.safetyTest`. The person, face and AI-generated detection results are not part of the asset while those features are off.
  - `folders.list` no longer takes `searchAll`, `ids` or `resolveOnly`, and returns 50 folders by default.
  - The testing mocks follow the same contract, and every cursor list in them defaults to 50 items.
- 6232efc: `isTestWebhookEvent(event)` from `@calmlens/sdk/server` tells a test send from the portal or the CLI apart from a real event. `parseWebhookEvent` now also refuses a body whose known `data` fields have the wrong types, such as `facts` that is not a list of `{ key, value }` facts, with `sdk/invalid-webhook-payload`. `@calmlens/sdk/testing` exports `signUploadToken(apiKey, options, { now, nonce })`, which signs an upload token with a fixed clock and nonce for comparing with known tokens in tests.
- 7fa8620: `Lens` no longer includes `userId`.
- 2b11c12: Breaking: an asset's moderation outcome is now `classification.moderation.status`: `pending`, then `allowed`, `age-restricted`, `blocked` or `purged`. It replaces `classification.moderation.decision` and `classification.moderation.action`, and filters use `classification.moderation.status`. Manual reviews record their `decision` as one of the four decided statuses and no longer have an `action`. Policy actions are `allow`, `age-restrict`, `block` and `purge`; `flag` is removed.

  Webhook and event types `asset.flagged`, `asset.approved` and `asset.rejected` are replaced by `asset.classified` and one event per status: `asset.allowed`, `asset.age-restricted`, `asset.blocked` and `asset.purged`. Event asset snapshots carry `classification.moderation.status`, and the `moderation-action` and `review-action` facts are replaced by `moderation-status` and `decided-by`.

  Waiting for a decision returns once the status is no longer `pending`. Mock clients take the new statuses as outcomes, and `purged` removes the content.

  CDN URL builders take an `ageConfirmed` option that adds `ageConfirmed=true`, so a public age-restricted asset can be served from its public URL where your app has already decided the viewer may see it. Without it, age-restricted assets need a signed URL or an API key.

- dd08099: CalmLens IDs now name the kind of object they identify: a prefix, an underscore and 20 letters and digits, such as `proj_8fK2mQx7Lp4NvB3tRz9Y` for a project, `asset_5Gm2Rk8XqT3wLp9VbN4c` for an asset and `fldr_7Nc4Wq2Lm8Xt5Rk9Bv3P` for a folder. The in-memory mocks mint IDs the same way, and their ID option (`createId`, `create_id` or `CreateID`) now receives the prefix of the object it names (`asset`, `fldr`, `hl`, `hle`, `lens`, `evt` or `rev`). The mocks' `assets.batch` refuses an ID that is not an asset ID with `validation/invalid-format`, as the API does.
- 3c4817f: `@calmlens/sdk/react-native` has `CalmLensUploader`, `CalmLensMedia` and `useCalmLensUpload` for React Native and Expo apps, built on the same upload queue, messages and media states as the web components and with no native modules. The uploader takes a `pick` function that opens your app's picker, such as `expo-image-picker`, and a `theme` for its colours and corner radius. The media component loads the width in `widths` that covers its measured size, and hands video and audio to your player through `renderPlayer`.

  Breaking: the upload queue takes any `UploadFile`, a file with a name, MIME type, size and `arrayBuffer()`, instead of only a browser `File`. A `File` from `expo-file-system` works as it is, and its `uri` becomes the image preview. The queue's types take your file type as a parameter, such as `UploadItem<PickedPhoto>`. In `@calmlens/sdk/react`, `/vue`, `/svelte` and `/elements` they default to `File`, so browser code is unchanged; in `@calmlens/sdk/react-native` and `@calmlens/sdk/ui` they default to `UploadFile`.

  `resolveTheme` and `CALMLENS_THEME` hold the components' default colours, and `pickMediaSource` picks an image width for a measured box, for building your own components.

  `retry` checks an upload again, with the token it was uploaded with, when the upload finished but its status check failed, instead of uploading the file again as a new asset. It also checks a finished upload that is still `pending` again.

- af0bb68: Uploads no longer take `processingOptions.flaggedContentPolicy`: the project's moderation policy decides every asset, with its allowances and restrictions. The typed processing options drop it (Go, Java, Python, Ruby and Rust remove the `FlaggedContentPolicy` type), and `classification.moderation.source` no longer reports `asset-override` (Go drops `DecisionSourceAssetOverride`). JavaScript exports the policy action type as `PolicyAction` instead of `FlaggedContentAction`.
- 64e9180: Asset reviews no longer include `reviewerUserId`, and hash lists and hash list entries no longer include `createdByUserId`.
- adc7d6a: Use one authenticated test-input format for presets and custom combinations of category instances, qualifiers, confidence scores and missing evidence. `generateTestTextCode` and `paintTestImage` accept the same input object; image generation returns compact square RGBA pixels with their dimensions. Regenerate older fixed-category samples. Normal project policy and jurisdiction rules determine every outcome.
- 454706c: Uploads and text classification take `authorId` and `context`: who wrote the content and the earlier posts of its conversation, oldest first, each with an optional author ID. CalmLens moderates only the content and uses the earlier posts to read who it addresses and whether it quotes, reports, counters or mocks something. The SDKs send only the posts CalmLens uses, the most recent 5 that fit in 2,000 characters, and export the rule that picks them. Assets return `authorId` and the `context` used, which is `null` once the content is removed. The offline mocks store both and drop the context with the content.
- f4c9e39: The upload controller, `useCalmLensUpload` and the Vue `useCalmLensUpload` have `cancel(key)`: it stops a queued or running file and keeps it in the list as failed with `sdk/cancelled`, so `retry` can upload it again. `remove` still drops the file.
- 4cb9b1a: Adds an upload widget and a media component for React (`@calmlens/sdk/react`), Vue (`@calmlens/sdk/vue`), Svelte 5 (`@calmlens/sdk/svelte`) and web components (`@calmlens/sdk/elements`), on a framework-free core in `@calmlens/sdk/ui`.

  `CalmLensUploader` uploads through an upload preset or your own `upload` function, shows byte progress, waits for the moderation decision and shows a message for each outcome and error code. `CalmLensMedia` serves an asset's rendered image from the CDN, in the format the browser accepts, with `srcset` widths and a blurred placeholder, takes either an asset from the API or its project and ID, keeps age-restricted assets behind the placeholder and a reveal button until `ageConfirmed` is set, and shows an unavailable notice for blocked and purged assets. The stylesheet is also published as `@calmlens/sdk/styles.css`.

  `@calmlens/sdk/testing` adds `MockCalmLensAppClient`, which applies upload preset rules and stores uploads in a `MockCalmLensServerClient`. The mock server client's `queuedOutcome` and `analyzedOutcome` accept a function of the asset, and its `cdn.serve` refuses blocked assets and serves placeholders whatever the moderation status, as the CDN does.

- d815f4c: The upload widget shows a file-type icon, coloured by kind of file and labelled with its extension, for files without an image preview. The icons are also available on their own from `@calmlens/sdk/file-icons` (`getFileIcon`, `renderFileIconSvg` and the families' colours and paths), so apps can show files the same way elsewhere. `UploadItemView.extension` is replaced by `fileIcon`, the icon's SVG markup. The focus ring is themeable with `--calmlens-focus-ring`, `--calmlens-focus-width` and `--calmlens-focus-offset`, and outlined buttons tint with the accent colour on hover.
- 4521e35: The upload widget can wait to upload: with `autoUpload: false` (the `no-auto-upload` attribute on the web component), picked files stay in a new `selected` stage until you call `start()` on the upload controller, for example when a form is submitted. Pass `controller` (from `useCalmLensUpload` or `createUploadController`) to show a queue your app owns, so it can read the picked files and start or clear them; the upload options then come from that controller. An uploader that takes one file now replaces its drop zone with the picked file and a "Choose another" button. The drop zone has a new look with an outlined picker button, and the new messages are `chooseFile`, `chooseAnother` and `selected`. The default `dropzoneTitle` and `chooseFiles` text changed.
- 17cdb9b: CDN methods, signed URL creation and media widgets accept optional `viewerClaims` containing `region` and `ageConfirmed`. These replace the separate region and age options. The CDN defaults to the connecting country and no age confirmation, including authenticated requests. Customers determine the assertions; CalmLens applies content restrictions without independently verifying them.

  Asset retrieval returns stored moderation results without a request-specific `delivery` object or region parameter. Pass viewer context on the CDN request instead. Raw HTTP supports a JSON query parameter or `X-CalmLens-Viewer-Claims` header. Age-restricted delivery without confirmation returns `viewer/age-confirmation-required`; private access remains a separate requirement.

### Patch Changes

- 6d65133: Event facts' `url` is now a stable link that opens the item in the CalmLens portal, such as `https://calmlens.com/go/asset/<asset-id>`, in webhook payloads and the events feed. The in-memory mocks give asset facts the same links.
- 92bf5db: Timeouts are retried like network failures: reads, and creates and uploads with an `Idempotency-Key`, are sent again after `sdk/timeout`, up to `maxRetries`. `error.isRetryable()` is now true for `sdk/timeout`, including `waitForDecision`'s deadline, and stays false for `sdk/cancelled`.

  `MockCalmLensServerClient` now behaves more like the API: `assets.search` runs the API's keyword search, with every word matched against the name, ID, external ID, description, tags, type, content format or extension and moderation status, and returns the API's scores and `matchedFields`; `assets.list` filters accept parentheses; and assets created in a row get increasing `createdAt` values.

- e4e9894: `CalmLensMedia` shows the CDN placeholder for private assets and signed URLs too, since the CDN serves every asset's placeholder publicly. It sends only viewer claims that differ from the defaults (a `region`, or `ageConfirmed: true`), so `ageConfirmed: false` no longer makes the CDN's responses private and uncacheable, and placeholder URLs carry only the region. The mock clients serve private assets' placeholders without `assets:download`, as the CDN does.
- 01ce2c7: `CalmLensMedia` shows its unavailable notice, without requesting anything from the CDN, for an `asset` whose `content.status` is `removed`. Set `contentRemoved` to do the same without passing an asset.
- 4dc28f3: `CalmLensMedia` no longer requests a `rendered` poster or a CDN placeholder for video and audio, which the CDN doesn't render. Videos play their original file without a poster, and the CDN placeholder is used only for images.
- 1e59923: The mock clients' `cdn.serve` now sends `Cache-Control` as the CDN does: `public` only when anyone may see the asset (including a public age-restricted asset requested with `ageConfirmed`), otherwise `private`, with `max-age=31536000, immutable` for images and `max-age=3600` for other content. JavaScript and Python previously sent `private, no-store` or `public, max-age=31536000`; Go and Ruby sent no `Cache-Control`.
- 958be0d: Creating a signed URL now fails with `sdk/invalid-argument` before sending anything when the API would reject it: a resource other than `original` or `rendered` (a placeholder needs no signed URL), a lens or transform on the `original` resource, or a lifetime that is not a whole number of seconds from 1 to 86400 (24 hours). The longest lifetime is available as `MAX_SIGNED_URL_SECONDS` in Rust and Java, `MaxSignedURLSeconds` in Go, `CalmLens::Assets::MAX_SIGNED_URL_SECONDS` in Ruby and `CalmLens\Assets::MAX_SIGNED_URL_SECONDS` in PHP.
- e84bd9d: `parseWebhookEvent` returns a typed event: `data.asset` is the asset snapshot CalmLens sends, so `externalId` and `classification` no longer need casting, and `createdAt` is always a number. A signed body without a numeric `createdAt` is refused with `sdk/invalid-webhook-payload`, like any other body that isn't a CalmLens event.

## 0.16.3

### Patch Changes

- 9da6766: Document image-owned OCR text in `content.extractedText` and the additional text moderation pass in the image’s combined report. Update the Java marketplace example to retrieve and remove image text without child assets.

## 0.16.0

## 0.16.2

- Maintain the SDK and examples in the public CalmLens/sdks repository, with standalone buildable TypeScript source and public issue links.

### Minor Changes

- bf9eaa5: Breaking: asset and child-asset lists now accept `cursor` instead of `pageIndex` and return `nextCursor`. The exported generic page type is now `CursorPage`. Iterators follow continuation cursors automatically. Public list ordering supports `createdAt` and `id`, with an ID tie-breaker; exact totals are no longer returned.

  Webhook parsing returns an extensible payload type that admits future event types, fact keys and fields. Signature verification remains required.

## 0.15.0

### Minor Changes

- 6ee8e46: `generateMediaTestCode` from `@calmlens/sdk/testing` takes your project's test input key, shown in the portal's test inputs panel, in place of the project ID. Test inputs only work with that key, so people outside your project can't make one.

## 0.14.0

### Minor Changes

- 3fa1cdf: `Asset` groups its state into `processing`, `moderation` and `content`. `classification.status` is `uploading`, `processing`, `done` or `failed`; `moderation` has the decision in force (`status`: `pending`, `approved` or `rejected`), what your policy did (`action`: `alert`, `hide`, `purge` or `null`), the automated `note`, the reviewer's decision (`reviewerAction`, `reviewerNote`, `reviewerUserId`, `reviewedAt`), `completedAt` and the `report`; `content` has whether CalmLens holds the content (`status`: `temporary`, `stored` or `removed`, with a `removalReason`), the safety hold, `format`, `extension`, `sizeInBytes`, `checksums`, `image`, `previewImage` and `extractedText`. Event asset snapshots carry `classification.status`, `classification.moderation.decision`, `classification.moderation.action` and `content.status`.

  This is a breaking change: the top-level `status`, `moderationAction`, `rejectionNote`, `report`, `safetyHold`, `storageDeletedAt`, `fileFormat`, `fileExtension`, `sizeInBytes`, `checksums`, `imageData`, `previewImage`, `extractedText` and `uploadPartsReceived` fields, `report.flagged`, `documentData` and the `AssetStatus` type are gone; a flagged asset is one whose `classification.moderation.action` is not `null`. Filter lists with `classification.moderation.decision`, `classification.status` or `content.status`. `assets.waitForDecision` returns once `classification.moderation.decision` is `approved` or `rejected`, or `classification.status` is `failed`. `MockCalmLensServerClient` takes `mockOptions.queuedOutcome` and `analyzedOutcome` (`pending`, `approved`, `rejected` or `failed`) in place of `queuedStatus` and `analyzedStatus`, and removes content after processing unless `retainContent` is set.

## 0.13.0

### Minor Changes

- ed7ad07: Wait for an asset's moderation decision with `assets.waitForDecision({ assetId, timeoutMs, signal })`. It resolves with the asset once it's `approved`, `rejected` or `error`, checking every few seconds, and rejects with `sdk/timeout` if no decision arrives within `timeoutMs` (default 60000) or `sdk/cancelled` when `signal` aborts. `MockCalmLensServerClient` supports it too.

## 0.12.0

### Minor Changes

- 8a18b7b: Turn on optional analyses per upload with `processingOptions.features`: `ocr`, and in beta `personDetection` and `faceDetection` (with `ageEstimation` for an estimated age range per face). Person and face results are typed in `asset.report.features`.

  `processingOptions.image.ocrEnabled` is replaced by `processingOptions.features.ocr.enabled`; the API rejects the old option.

  Every public request and response type is now exported and precise, including checksums, image and document data, preview images, safety holds, extracted text, report labels and qualifiers, event asset snapshots and `SearchAssetsOptions`. `LensTransform` accepts only typed image transforms, and the testing client's recorded calls are typed per operation.

- 8a18b7b: The SDK has two clients, each with its own import. `CalmLensServerClient` from `@calmlens/sdk/server` replaces `CalmLensClient` on your server: it takes your API key and has every method, plus `uploadTokens.sign` and webhook verification. `CalmLensAppClient` from `@calmlens/sdk/app` uploads from browsers and React Native apps through an upload preset with `uploadPresetId` and an optional `token`; it has `assets.create`, `assets.classify`, `assets.uploadPart` and `assets.retrieve`, and refuses an API key. The app import leaves out server-only code such as webhook verification.

  This is a breaking change: `@calmlens/sdk` now exports only types, `CalmLensError`, error codes and `SDK_VERSION`. Replace `import { CalmLensClient } from "@calmlens/sdk"` with `import { CalmLensServerClient } from "@calmlens/sdk/server"`, and `MockCalmLensClient` with `MockCalmLensServerClient` from `@calmlens/sdk/testing`. Webhook helpers such as `verifyWebhookSignature` and `parseWebhookEvent` move to `@calmlens/sdk/server`.

### Patch Changes

- 8a18b7b: The SDK runs in React Native and Expo apps. Uploads no longer fail there for lack of `crypto.randomUUID` or `AbortSignal.throwIfAborted`, and `uint8Array`, `buffer`, `base64` and text content upload without building a `Blob`, which React Native can't create from bytes. `CalmLensServerClient` refuses to start in a React Native app unless you set `dangerouslyAllowBrowser: true`, as it does in browsers; apps upload with `CalmLensAppClient` instead.

## 0.11.0

### Minor Changes

- a6cc8c8: `cdn.getAssetUrl`, `cdn.serve` and `assets.createSignedUrl` accept structured transforms as well as selector strings: pass `{ type: "imageTransform", options: { format: "png", width: 1024 } }` or an array of steps. The new `CdnTransform` type describes both forms.

  Selector strings such as `imageTransform[format=png,width=1024]` work with `cdn.getAssetUrl` and `cdn.serve` again. The SDK escaped their brackets, so the CDN answered `400 asset/invalid-transform`.

## 0.10.1

### Patch Changes

- 163a162: Requests work in Cloudflare Workers again. 0.10.0 asked `fetch` to fail on redirects with `redirect: "error"`, which Workers don't support, so every request failed with `sdk/transport-error`. The SDK now refuses redirects itself, so the API key still never follows a redirect to another origin.

## 0.10.0

### Minor Changes

- ef0c32e: Safer retries, richer errors, streaming transfers and a much smaller bundle.

  **Breaking changes** (pre-1.0, so released as a minor version):
  - `verifyWebhookSignature` no longer accepts a parsed object as `payload`; it throws `sdk/invalid-argument`, because re-serializing JSON can change the signed bytes. Pass the raw body as a string, `Uint8Array`/`Buffer` (for example from `express.raw()`, which previously failed to verify) or `ArrayBuffer`.
  - `toWebhookEventPayload`, `createWebhookHeaders`, `generateMediaTestCode` and `MEDIA_TEST_SIGNALS` moved from `@calmlens/sdk` to `@calmlens/sdk/testing`.
  - The `requestBackend` option is removed; pass `fetch` instead, which is now used for every request. Passing `requestBackend` throws `sdk/invalid-config`.
  - Missing or invalid method arguments (such as an empty or `..` asset ID) throw `sdk/invalid-argument`, and invalid client options `sdk/invalid-config`, instead of `upload/invalid-payload`. Upload content checks keep the API's codes.
  - API errors no longer set `details.network`; use `status` and `requestId`.
  - `CalmLensClient` refuses to start in a web page, where every visitor could read the API key, unless you pass `dangerouslyAllowBrowser: true`.
  - `Asset["status"]`, `Asset["type"]` and `Asset["visibility"]` also allow values this SDK version doesn't know, so handle unknown values instead of switching exhaustively.
  - Binary uploads no longer have a 120-second deadline by default; set `uploadTimeoutMs` to add one. `cdn.serve`'s `timeoutMs` now ends when response headers arrive, so long downloads aren't cut off.

  **New:**
  - Reads, and creates and uploads, which now send an `Idempotency-Key`, are retried after network failures, `429`, `502`, `503`, `504` and `idempotency/request-in-progress`, with jittered backoff that honours `Retry-After`. Configure with `maxRetries` (default 2). Pass `idempotencyKey` to `assets.create`, `assets.classify`, `text.classify` or `assets.uploadPart` to retry safely across processes.
  - `CalmLensError` exposes `requestId`, `headers` and `retryAfter`, and `isNotFound()` and `isRetryable()`. `instanceof CalmLensError` and the new `CalmLensError.isCalmLensError()` recognise errors from both the ES module and CommonJS builds. `CALMLENS_ERROR_CODES` lists every documented code.
  - `parseWebhookEvent` verifies a delivery and returns the parsed event. Webhook helpers can read the signature and timestamp from `headers`.
  - `assets.iterate`, `assets.iterateChildren` and `events.pages` page through results for you.
  - Multipart uploads use the queue mode CalmLens saves when they start, so `uploadPart` no longer needs the same client instance; pass `queue` to override it and `totalSizeInBytes` to declare the file's size up front.
  - `ensureLenses` fails with `sdk/invalid-response` if the API returns fewer lenses than requested.
  - Requests send `User-Agent: calmlens-js/<version> (<runtime>)`; `SDK_VERSION` exports the version. JSON responses are limited to `maxResponseBytes` (32 MiB by default), and the API key is kept out of `console.log` and `JSON.stringify`.
  - `MockCalmLensClient` errors carry the API's status, a request ID and headers. The mock applies list ordering and simple filters, implements `assets.search`, serves events added with `enqueueEvent`, enforces multipart part order, replays idempotency keys and returns CDN-like responses.
  - The package loads no other packages at runtime (`zod` is installed only for its type declarations): importing only `verifyWebhookSignature` adds about 5 KB instead of 111 KB, and the client about 25 KB. It declares the MIT license, a `default` export condition and `./package.json`.

## 0.9.1

### Patch Changes

- 0f2e174: The SDK's API definitions include the new `idempotency/invalid-key`, `idempotency/key-reused`, `idempotency/request-in-progress` and `upload/size-mismatch` error codes and the updated upload descriptions, so these errors are recognised by code. Request behaviour is unchanged.

## 0.9.0

### Minor Changes

- d65c25f: Add `assets.deleteContent({ assetId })`, which removes an asset's stored content (source, preview and retained extracted text) and returns the asset with `storageDeletedAt` set, keeping its record and classification results, and `assets.delete({ assetId })`, which deletes the asset record with its content. `MockCalmLensClient` implements both, records them as `assets.deleteContent` and `assets.delete`, and stops serving the removed content from `cdn.serve`. The `DeleteAssetOptions` and `DeleteAssetContentOptions` types are exported.

### Patch Changes

- 9008176: Asset, folder, lens and project IDs are always sent as a single encoded path segment, so an ID containing `/`, `?`, `#`, `%` or spaces can no longer reach a different API route, and `.` or `..` IDs are rejected with an `upload/invalid-payload` error before any request is sent. CDN transform selectors containing `..`, `?` or `#` are rejected the same way.

  `assets.list` and `assets.listChildren` now send `ordering` correctly instead of as `[object Object]`, and query values such as RSQL filters with commas, `&` or `#`, and search text, are fully encoded. `assets.list()` can be called without options.

## 0.8.1

### Patch Changes

- 4c999b8: Webhook signature verification uses the same signing helpers as the CalmLens API, with no change to its behaviour or API. Development dependencies are updated.

## 0.8.0

### Minor Changes

- 5f7868e: Add typed facts for appeal submission and resolution events. Appeal endpoints remain unavailable while the appeals feature is disabled.

## 0.7.0

### Minor Changes

- 3f3e584: Add `assets.search({ query, mode?, limit? })` to find assets in the project. `mode` is `"keyword"`, `"semantic"` or `"hybrid"` (the default), and `limit` is 1–20 (default 10). Each result has the `asset`, a `score` and the `matchedFields` it matched on. The response's `semanticStatus` is `"disabled"` when AI asset search is off for the project, `"indexing"` while assets are still being indexed, `"unavailable"` when semantic search could not run, and `"ready"` otherwise; keyword matches are returned in every case. The `AssetSearchQuery`, `AssetSearchResponse` and `AssetSearchResult` types are exported.

## 0.6.0

### Minor Changes

- d854cf3: Errors while reading a response body (connection resets, truncated bodies, decompression failures) now reject with `CalmLensError` code `sdk/transport-error`, with the original error as `cause`. Previously they were reported as `sdk/invalid-response`. `sdk/invalid-response` now means a fully received body that is not the expected JSON. The JSON API and upload requests read the whole body before parsing it. `cdn.serve` still returns the response as a stream.

  The client now checks `baseUrl` and `cdnBaseUrl` before setting anything up: each must be an absolute http(s) URL. An invalid value throws a `CalmLensError` instead of a `TypeError` on the first request. The package now declares `engines.node >= 22`, the minimum its dependencies support.

  `MockCalmLensClient` accepts and validates the same options as `CalmLensClient`. Breaking: it now reads the top-level `cdnBaseUrl`, and `mockOptions.cdnBaseUrl` has been removed. It also has new testing features:
  - `failNextRequest("transport-error" | "timeout" | error, { operation? })` simulates network failures and timeouts.
  - `calls` and `callsTo(operation)` record each call as `{ operation, options }`.
  - `assets.update` was added.

  The mock now rejects missing IDs, names, content and part options with `CalmLensError` code `upload/invalid-payload`, and unknown assets with `asset/not-found`, as the real client does. Previously it threw plain `Error`s without a code.

  The README now covers paging through `events.list`, the shape returned by `assets.classify` and `text.classify`, and the webhook header constants. It also fixes the webhook body example, which now shows `facts`.

- d854cf3: Move the CLI to the standalone `calmlens` package. Use `npx calmlens` or install the standalone binary for local webhook development. Export webhook delivery helpers for CLI integrations.

## 0.5.0

### Minor Changes

- e08ebc2: Add a media test-code generator and typed timestamped audio/video classification reports. Audio and video uploads are always processed asynchronously.
- e08ebc2: Rename the npm package to `@calmlens/sdk`. Update installation and import paths, including the `@calmlens/sdk/testing` entry point. The `calmlens` CLI command stays the same.
- e08ebc2: BREAKING: Replace `assets.analyze()` with `assets.classify()` without a compatibility alias. Both `assets.create()` and `assets.classify()` take the same asset options; create queues processing and classify waits for classification. Keep `text.classify()` as a convenience wrapper around `assets.classify()`. Update mocks, examples, documentation, and cross-language contracts.
- e08ebc2: Breaking: webhook deliveries (now sent by `webhook` connectors) use a new body and signature. The body is `{ id, type, createdAt, projectId, data }` (exported as the `WebhookEventPayload` type) and deliveries carry `x-calmlens-timestamp` plus `x-calmlens-signature: v1=<hex HMAC-SHA256 of "<timestamp>.<raw body>">`; the `x-calmlens-delivery-attempt` header is gone. `verifyWebhookSignature` now takes `{ payload, signature, timestamp, secret, toleranceSeconds?, now? }` (replacing `signatureHex`) and rejects deliveries whose timestamp is more than 5 minutes from now. `calmlens listen` forwards events in the new format. The header names and tolerance are exported as `WEBHOOK_DELIVERY_HEADER`, `WEBHOOK_TIMESTAMP_HEADER`, `WEBHOOK_SIGNATURE_HEADER` and `WEBHOOK_SIGNATURE_TOLERANCE_SECONDS`.

### Patch Changes

- d348850: Refresh bundled shared cookie metadata for documentation language preferences. SDK request behavior is unchanged.
- e08ebc2: Bundle schema metadata helpers and exclude unused database side effects so the SDK builds and runs outside the monorepo.
- e08ebc2: Reject authenticated HTTP redirects, validate successful upload responses, preserve error causes and HTTP status, and expose configurable request deadlines and cancellation. Export the SDK's core request and response types.

## 0.4.0

### Minor Changes

- cb687ee: Add `client.assets.retry({ assetId })` to process an asset that failed (status `error`) again. The asset returns to `pending` and is moderated like a new upload; its content must still be stored. It throws `asset/not-retryable` for assets that aren't in the error state and `asset/content-unavailable` when the content has been deleted. The mock client supports it too.

## 0.3.1

### Patch Changes

- 16158d1: API keys now belong to their project: a key's access is exactly its own grants, and is no longer limited by the access of the person who created it. API key records expose `createdBy` (audit only) instead of `userId`, plus `systemPermissions`. API keys are only accepted by the public API and CDN; internal portal routes now reject them with `auth/api-key-not-accepted`.

## 0.3.0

### Minor Changes

- 476b331: Replace legacy API-key roles with action grants scoped to a project or folder. Mock API keys now accept permission grants through `createMockApiKey`, expose them through `getMockApiKeyGrants`, and enforce `assets:download` for private CDN access. Existing mock keys must be recreated with grants; existing project API keys need permissions assigned under the new model.

## 0.2.1

### Patch Changes

- a8f573f: The CLI help and README now point to `npx calmlens` and `npm install -g calmlens`, since the SDK is also published as `calmlens`.

## 0.2.0

### Minor Changes

- a5b000e: Add the `calmlens` CLI for local development. `npx calmlens listen --forward-to <url>` forwards your project's events to a local webhook handler with the same body, headers and signature as real deliveries, so no public HTTPS URL is needed. `npx calmlens trigger` moderates a harmless test input to create events. Also add `client.events.list({ after, limit })` for reading the project's event feed with a cursor.

## 0.1.1

### Patch Changes

- fad4453: Depend on `api-def@^0.17.1`, whose type declarations no longer reference the optional `axios` package or a missing `./util/retry/interfaces` file. Projects with `skipLibCheck: false` now type-check without errors.

## 0.1.0

### Minor Changes

- b302afc: Fix installing the SDK outside the CalmLens repository. Previous releases imported unpublished internal modules (`shared/...`) and packages missing from `dependencies`, so `require`, Node ESM `import` and bundlers failed, and TypeScript types silently became `any`. The SDK is now bundled with its internal code included, declares `zod`, `sendable-error` and `json-schema-to-ts` as dependencies, marks `esm/` as ES modules for Node, and ships CommonJS type declarations for `require` users.

  Add `client.assets.classify({ text })` for moderating comments, captions, bios and other short text. It waits for the decision and is also available on `MockCalmLensClient`. The README quick start now covers text first, how to read `status` and `report.flagged`, and where to find the project ID.

## 0.0.25

### Patch Changes

- 4dc65d7: Report value names now use kebab-case: category statuses are `evaluated`, `partial` and `not-evaluated`; likelihoods are `very-unlikely` through `very-likely`; not-evaluated reasons are `not-supported` and `unavailable`. Moderation topics have been removed from reports and policy settings.

## 0.0.24

### Patch Changes

- 4f037d1: Publish the current SDK with automated stable versioning and release notes.

# 0.1.0

Initial release
