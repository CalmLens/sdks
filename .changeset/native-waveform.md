---
"@calmlens/sdk-swift": minor
"@calmlens/sdk-java": minor
---

In SwiftUI, Jetpack Compose and React Native, `CalmLensAudio` is now played and sought along its waveform, and `CalmLensAsset` plays audio the same way when you give it no player or `onOpen`. Add `CalmLensWaveform` and `CalmLensFilmstrip`, which control your own player and can trim a clip. Add `CalmLensCropper`, which chooses what part of an image to keep, with `cropTransform` to deliver it cropped, and `CalmLensPageStrip`, which shows a PDF's pages to pick from, put in order and leave out. Show your own icons with `CalmLensIcons`: `.calmLensIcons(_:)` in SwiftUI, `LocalCalmLensIcons` in Compose and `icons` in React Native.
