---
"@calmlens/sdk-java": minor
"@calmlens/sdk-swift": minor
---

Native app SDKs. `com.calmlens:calmlens-android` adds Jetpack Compose views for comments (`CalmLensComments`), uploads (`CalmLensUploader`) and assets (`CalmLensAsset`) over the Java SDK's app client, which now runs on Android 8 (API 26) and later. The new Swift package (`CalmLens` and `CalmLensUI`, iOS 16 and macOS 13) has the same app client and SwiftUI views. `@calmlens/react-native` shows those native views in React Native apps built with Expo 57 or later (a development build, not Expo Go). App SDKs never hold an API key: uploads use upload tokens and comments use commenter tokens your server signs. The views show a notice in place of the comment box for suspended or banned readers, take the app's own file picker, video player (`player`, `renderPlayer`) and colours (`CalmLensStyle`, `theme`), and replace an expired signed asset URL with a fresh one from `onExpired`.
