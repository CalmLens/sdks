# CalmLens for Flutter

Widgets for [CalmLens](https://calmlens.com) in Flutter apps: comments, reviews, uploads, chat, moderated
media and more. On iOS they are the [SwiftUI views](https://calmlens.com/docs/sdk/swift/apps), on Android the
[Jetpack Compose views](https://calmlens.com/docs/sdk/java/android), and on the web the
[web components](https://calmlens.com/docs/widgets), with the same options and callbacks on each.

The package isn't on pub.dev yet.

The widgets never hold a project API key. Your server signs short-lived client tokens for your signed-in users.

## Requirements

- Flutter 3.32 or later
- iOS 16.4 or later
- Android 8 (API 26) or later

## Setup

Turn on **Native apps** in your project's settings, as apps send no browser `Origin` header.

On iOS, set the deployment target to 16.4. For uploads from the camera, add
`NSCameraUsageDescription` and `NSMicrophoneUsageDescription` to `ios/Runner/Info.plist`.

On Android, set `minSdk = 26` in `android/app/build.gradle.kts`. The plugin adds the CalmLens Maven
repository (`https://maven.calmlens.com`) itself.

On the web, the widgets load the web components from the CalmLens CDN. To serve them yourself, set
`CalmLensWeb.elementsUrl` and `CalmLensWeb.stylesUrl` before the first widget shows.

## Use

This shows a thread, signed in as your app's user:

```dart
import 'package:calmlens/calmlens.dart';

SingleChildScrollView(
  child: CalmLensComments(
    projectId: 'proj_…',
    thread: post.id,
    getToken: () => api.fetchClientToken(),
    onCommentPosted: (comment) => print('Posted ${comment.id}'),
  ),
)
```

| Widget                                             | Size                                      |
| -------------------------------------------------- | ----------------------------------------- |
| `CalmLensComments`, `CalmLensReviews`              | As tall as its content                    |
| `CalmLensUploader`, `CalmLensComposer`             | As tall as its content                    |
| `CalmLensPhotoEditor` (preview), `CalmLensReviewQueue` (preview) | As tall as its content    |
| `CalmLensText`, `CalmLensSpreadsheet`, `CalmLensDocument` | As tall as its content             |
| `CalmLensWaveform`, `CalmLensFilmstrip`            | As tall as its content                    |
| `CalmLensCropper`, `CalmLensPageStrip`             | As tall as its content                    |
| `CalmLensAsset`, `CalmLensImage`, `CalmLensVideo`, `CalmLensAudio` | Give it a size          |
| `CalmLensMediaPicker`, `CalmLensChat` (preview)    | Give it a height                          |
| `CalmLensReportDialog` (preview)                   | None: it opens over the app               |

Put a widget that is as tall as its content in something that scrolls. Give the others a size with an
`Expanded`, a `SizedBox` or an `AspectRatio`.

Throw a `CalmLensException` from a callback such as `onSubmit` to show its message in the widget. For any
other error the widget shows its own message, and the error goes to `FlutterError.reportError`.

## Look

`theme` sets the colours and corner radius, `messages` replaces text and `icons` replaces icons, by the name
each platform has for them:

```dart
CalmLensComposer(
  onSubmit: (submission) => api.post(submission.text),
  theme: const CalmLensTheme(accent: Color(0xFF3B5BDB), radius: 12),
  messages: const {'submit': 'Post'},
  icons: const {
    CalmLensIconName.attach: CalmLensIcon(ios: 'paperclip', android: 'ic_attach'),
  },
)
```

## Platform differences

- `playerBuilder` and `onOpen` on `CalmLensAsset`, `uploaderId` and `sources` on `CalmLensMediaPicker`, and
  `pick` work on iOS and Android. The web has its own player and file picker.
- Uploads run while the app does.

## Development

The Swift sources in [`../swift`](../swift) are copied into the plugin, and the Android library is built from
[`../java/android`](../java/android):

```bash
node ../scripts/vendor-swift.mjs ios/calmlens/Sources/calmlens/Vendor
```

```bash
node ../scripts/local-android-sdk.mjs
```

`flutter analyze` and `flutter test` check the Dart code. `flutter test integration_test` in
[`example`](example) runs the native views on a device or a simulator.
