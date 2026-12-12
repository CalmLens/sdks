# @calmlens/sdk-swift

## 0.49.0

### Minor Changes

- 321b203: Native app SDKs. `com.calmlens:calmlens-android` adds Jetpack Compose views for comments (`CalmLensComments`), uploads (`CalmLensUploader`) and assets (`CalmLensAsset`) over the Java SDK's app client, which now runs on Android 8 (API 26) and later. The new Swift package (`CalmLens` and `CalmLensUI`, iOS 16 and macOS 13) has the same app client and SwiftUI views. `@calmlens/react-native` shows those native views in React Native apps built with Expo 57 or later (a development build, not Expo Go). App SDKs never hold an API key: uploads use upload tokens and comments use commenter tokens your server signs. The views show a notice in place of the comment box for suspended or banned readers, take the app's own file picker, video player (`player`, `renderPlayer`) and colours (`CalmLensStyle`, `theme`), and replace an expired signed asset URL with a fresh one from `onExpired`. `CalmLensMediaPicker`, on every platform, lets people choose assets from a site's library with a picker token from `sites.createPickerToken`, renewing it through `pickerTokens` when it expires; `CalmLensPickerClient` lists the same assets for an interface of your own.
- af235fa: The native media picker adds new files. Given an `uploaderId` (with `uploadToken` or `uploadTokens`), `CalmLensMediaPicker` on iOS, Android and React Native shows buttons for the camera, the photo library and the system's file browser, which includes the device's cloud drives; `sources` limits them. Each file uploads through the uploader, and the picker chooses it once moderation allows it for everyone; one it can't list stays as a row that says so. `CalmLensFilePicker.pick` now gets the `CalmLensFileSource` the person chose, and React Native's `PickRequest` its `source`. `CalmLensPickerClient` looks assets up by ID with `PickerQuery.ids`. New uploader messages: `pickerAdd`, `pickerPhotoLibrary`, `pickerBrowseFiles` and `pickerUploadNotListed`.

### Patch Changes

- 36d7e47: Python no longer sends a `POST`, `PUT`, `PATCH` or `DELETE` again after its pooled connection drops, unless the request has an idempotency key, since the API may already have acted on it. A `TransportRequest`'s `repr` redacts the API key. `cdn.serve` applies the call's `max_retries`, `timeout` and `headers` options. `commenter_tokens.sign` counts `user["id"]`'s 256-character limit in UTF-16 code units, as the API and the other SDKs do.

  PHP turns redirects off in Symfony HttpClient as it already did in Guzzle, so a redirect can't send the API key to another origin. Configure any other PSR-18 client not to follow redirects.

  The Android and iOS human check only takes messages from the CDN's own page and keeps its web view on the CDN. `com.calmlens:calmlens-android` now depends on `androidx.webkit:webkit`.

  The CalmLens Comments WordPress plugin shows CalmLens comments only on public posts, and on a password-protected post only once the visitor enters its password. The import sends only comments on public posts that have no password.
