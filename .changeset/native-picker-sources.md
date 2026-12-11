---
"@calmlens/sdk": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-swift": minor
---

The native media picker adds new files. Given an `uploaderId` (with `uploadToken` or `uploadTokens`), `CalmLensMediaPicker` on iOS, Android and React Native shows buttons for the camera, the photo library and the system's file browser, which includes the device's cloud drives; `sources` limits them. Each file uploads through the uploader, and the picker chooses it once moderation allows it for everyone; one it can't list stays as a row that says so. `CalmLensFilePicker.pick` now gets the `CalmLensFileSource` the person chose, and React Native's `PickRequest` its `source`. `CalmLensPickerClient` looks assets up by ID with `PickerQuery.ids`. New uploader messages: `pickerAdd`, `pickerPhotoLibrary`, `pickerBrowseFiles` and `pickerUploadNotListed`.
