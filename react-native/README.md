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

Native apps send no browser `Origin` header, so enable **Native apps** in your project's [platform settings](https://calmlens.com/docs/guides/platform-settings).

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
| `CalmLensTextViewer`          | Standalone text viewer for extracted document text                                                  |
| `CalmLensSpreadsheetViewer`   | Standalone paginated spreadsheet viewer                                                             |
| `CalmLensDocumentViewer`      | Standalone PDF viewer (`initialPage` supported)                                                     |
| `CalmLensProvider` / `useCalmLensUpload` | Headless upload queue and shared defaults (also exported from `@calmlens/react-native/hooks`) |

### Comments

Pass an author token (`clat_…`) or an async function that fetches one from your server (returning `null` when signed out). The view grows to fit its thread, so wrap it in a `ScrollView`:

```tsx
import { CalmLensComments } from "@calmlens/react-native";

<CalmLensComments
  projectId="proj_…"
  thread={String(post.id)}
  namespace="posts"
  authorToken={() => api.fetchAuthorToken()}
  onCommentPosted={(comment) => console.log("Posted", comment.id)}
/>;
```

### Uploads

Provide an `uploaderId` and `uploadTokens` callback so each uploaded file gets a short-lived token signed by your server (`uploadTokens.sign`):

```tsx
import { CalmLensUploader } from "@calmlens/react-native";

<CalmLensUploader
  uploaderId="upl_…"
  uploadTokens={() => api.fetchUploadToken()}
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
  pickerTokens={() => api.fetchPickerToken()}
  uploaderId="upl_…"
  uploadTokens={() => api.fetchUploadToken()}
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

When bundling for Expo Web, `@calmlens/react-native` resolves to `@calmlens/sdk/react` automatically via the `browser` export condition.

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

To render already-resolved text, spreadsheet data, or PDF URLs directly, use `<CalmLensTextViewer />`, `<CalmLensSpreadsheetViewer />`, or `<CalmLensDocumentViewer />` with an explicit height.

## Styling and text overrides

Every component accepts:

- `theme` (`CalmLensTheme`): `accent`, `accentText`, `text`, `muted`, `border`, `surface`, `background`, `success`, `warning`, `danger`, and `radius`. Colors accept hex (`#rgb`, `#rrggbb`, `#rrggbbaa`), `rgb()`, or `rgba()`, and omitted fields follow system light/dark mode.
- `messages` (`CalmLensMessageOverrides`): override UI strings by message key or error code (for example `messages={{ post: "Send" }}`).

## Links

- [Documentation](https://calmlens.com/docs/sdk/react-native)
- [JavaScript SDK](https://calmlens.com/docs/sdk/javascript) (server-side token signing and API client)
- [HTTP API reference](https://calmlens.com/docs/api)
- [License](https://github.com/CalmLens/sdks/blob/main/LICENSE)
