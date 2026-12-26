# CalmLens React Native

Official native UI components for [CalmLens](https://calmlens.com) in React Native and Expo apps: comments, uploads, a project media picker, and moderated asset/document viewers powered by the [SwiftUI SDK](https://calmlens.com/docs/sdk/swift/apps) on iOS and the [Jetpack Compose Android library](https://calmlens.com/docs/sdk/java/android) on Android.

`@calmlens/react-native` is an Expo native module that runs in an Expo development build (not Expo Go) and never holds a project API key.

## Requirements

- **Expo**: `>= 57`
- **React**: `>= 19`
- **React Native**: `>= 0.86`
- **iOS**: `16.4` or later (Swift 6.0)
- **Android**: Android 8 (API `26`) or later

## Installation

```bash
npx expo install @calmlens/react-native
```

Add the Expo config plugin to `app.json` so your Android build includes the CalmLens Maven repository (`https://maven.calmlens.com`) and sets `android.minSdkVersion` to at least `26`, and your iOS `Info.plist` gets camera, photo library, and microphone usage descriptions when unset, then rebuild your development build:

```json
{
  "expo": {
    "plugins": ["@calmlens/react-native"]
  }
}
```

Native apps send no browser `Origin` header, so enable **Native apps** in your project's [project settings](https://calmlens.com/docs/guides/project-settings).

## Components

| Component                     | Purpose                                                                                             |
| ----------------------------- | --------------------------------------------------------------------------------------------------- |
| `CalmLensComments`            | Comment threads with replies, likes, edits, reports, attachments, and human checks                  |
| `CalmLensComposer`            | Standalone text and attachment composer with optional direct CalmLens uploads                       |
| `CalmLensUploader`            | File uploads with progress, moderation decisions, human checks, and custom `pick` support           |
| `CalmLensMediaPicker`         | Project library browser and search, with optional camera/photos/files uploads                       |
| `CalmLensAsset`               | Responsive image, inline PDF/text/spreadsheet, and video/audio rendering with `renderPlayer`        |
| `CalmLensImage`               | Responsive CDN image with blurred placeholder and memory bitmap caching                             |
| `CalmLensVideo`               | Video player with adaptive HLS stream fallback and synchronized WebVTT captions                     |
| `CalmLensAudio`               | Audio played and sought along its waveform, with HLS stream fallback and WebVTT captions            |
| `CalmLensWaveform`            | A waveform that controls your own player, with optional trim handles                                |
| `CalmLensFilmstrip`           | A video's frames that control your own player, with optional trim handles                           |
| `CalmLensCropper`             | Chooses what part of an image to keep, with `cropTransform` to deliver it cropped                   |
| `CalmLensPageStrip`           | A PDF's pages, to pick from, put in order and leave out                                             |
| `CalmLensChat` (preview)      | A conversation and message box on your own chat service, with held, covered and refused messages    |
| `CalmLensReportDialog` (preview) | A form that asks what's wrong with a post, message or person                                    |
| `CalmLensPhotoEditor` (preview) | A profile's photos, to add, remove and reorder, each moderated as it uploads                     |
| `CalmLensReviewQueue` (preview) | Waiting items for your own reviewers to decide                                                   |
| `CalmLensText`                | Standalone text viewer for extracted document text                                                  |
| `CalmLensSpreadsheet`         | Standalone paginated spreadsheet viewer                                                             |
| `CalmLensDocument`            | Standalone PDF viewer (`initialPage` supported)                                                     |
| `CalmLensProvider` / `useCalmLensUpload` | Headless upload queue and shared defaults (also exported from `@calmlens/react-native/hooks`) |

### Comments

Pass a client token (`clct_…`) with `author` capability, an async `getToken` callback (returning `null` when signed out), or a `tokenUrl` endpoint. The view grows to fit its thread, so wrap it in a `ScrollView`:

```tsx
import { CalmLensComments } from "@calmlens/react-native";

<CalmLensComments
  projectId="proj_…"
  thread={String(post.id)}
  namespace="posts"
  getToken={() => api.fetchClientToken()}
  onCommentPosted={(comment) => console.log("Posted", comment.id)}
/>;
```

### Uploads

Provide an `uploaderId` and `getToken` (or `tokenUrl` / `token`) so each uploaded file gets a short-lived client token signed by your server (`clientTokens.sign`):

```tsx
import { CalmLensUploader } from "@calmlens/react-native";

<CalmLensUploader
  projectId="proj_…"
  uploaderId="upl_…"
  getToken={() => api.fetchClientToken()}
  multiple
  accept={["image/*", "video/*"]}
  onUploaded={(file) => save(file.assetId)}
  onRejected={(file) => console.log(file.name, "was not allowed")}
/>;
```

Pass `pick` to use your own picker (such as `expo-image-picker` or `expo-document-picker`) instead of the system document picker.

### Media picker

Browse folders, search project assets, and optionally upload new files from `"camera"`, `"photos"`, or `"files"`:

```tsx
import { CalmLensMediaPicker } from "@calmlens/react-native";

<CalmLensMediaPicker
  projectId="proj_…"
  getToken={() => api.fetchClientToken()}
  uploaderId="upl_…"
  multiple
  maxSelected={4}
  accept="image/*"
  onSelect={(assets) => attach(assets.map((asset) => asset.url))}
  onCancel={() => setShowPicker(false)}
  style={{ flex: 1 }}
/>;
```

On iOS, the `@calmlens/react-native` Expo plugin populates `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`, and `NSMicrophoneUsageDescription` if unset (override them in plugin options or `ios.infoPlist` in `app.json`).

## Headless upload hook (Expo Go & custom UIs)

For custom upload screens or Expo Go compatibility without native modules, import `CalmLensProvider` and `useCalmLensUpload` from `@calmlens/react-native/hooks`:

```tsx
import { useCalmLensUpload } from "@calmlens/react-native/hooks";
```

By default the hook reads each file into memory. In a development build, pass `upload: uploadFromUri({ uploaderId, tokenUrl })` from `@calmlens/react-native` to send files from disk instead.

## Background uploads

`backgroundUploads` hands files to iOS or Android, which carries on sending them after the person leaves the app:

```ts
import { backgroundUploads } from "@calmlens/react-native";

void backgroundUploads.configure({ getToken: () => api.fetchUploadToken() });

await backgroundUploads.enqueue({
  uploaderId: "upl_…",
  uri: photo.uri,
  idempotencyKey: photo.id,
});
```

Read results with `addListener` and, when the app starts, `list()`. See [Background uploads](https://calmlens.com/docs/sdk/react-native#background-uploads).

When bundling for Expo Web, `@calmlens/react-native` resolves to `calmlens/react` automatically via the `browser` export condition.

### Moderated assets and viewers

Show CDN assets with lenses/transforms, viewer claims, signed URL renewal via `onExpired`, inline PDF/text/spreadsheet rendering, or a custom video/audio player via `renderPlayer`:

```tsx
import { CalmLensAsset } from "@calmlens/react-native";

<CalmLensAsset
  src={asset.url}
  alt="Uploaded photo"
  viewerClaims={{ region: "GB" }}
  onOpen={(url) => openExternal(url)}
  style={{ width: "100%", aspectRatio: 4 / 3 }}
/>;
```

To render already-resolved text, spreadsheet data, or PDF URLs directly, use `<CalmLensText />`, `<CalmLensSpreadsheet />`, or `<CalmLensDocument />` with an explicit height.

## Styling and text overrides

Every component accepts:

- `theme` (`CalmLensTheme`): `accent`, `accentText`, `text`, `muted`, `border`, `surface`, `background`, `success`, `warning`, `danger`, and `radius`. Colors accept hex (`#rgb`, `#rrggbb`, `#rrggbbaa`), `rgb()`, or `rgba()`, and omitted fields follow system light/dark mode.
- `icons` (`CalmLensIcons`), on every component that has icons: your own by name, such as `icons={{ play: { ios: "play.circle", android: "ic_play", web: "M7 4.5v15l12-7.5z" } }}`. `ios` is an SF Symbol or an image in your asset catalogue, `android` a vector or bitmap drawable, and `web` SVG path data.
- `messages` (`CalmLensMessageOverrides`): override UI strings by message key or error code (for example `messages={{ post: "Send" }}`).

## Links

- [Documentation](https://calmlens.com/docs/sdk/react-native)
- [JavaScript SDK](https://calmlens.com/docs/sdk/javascript) (server-side token signing and API client)
- [HTTP API reference](https://calmlens.com/docs/api)
- [License](https://github.com/CalmLens/sdks/blob/main/LICENSE)
