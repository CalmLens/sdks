---
"@calmlens/sdk-java": minor
---

Upload files in the background from Android apps with `CalmLensBackgroundUploads`, and from React Native apps with `backgroundUploads`: uploads carry on after someone leaves the app, and retries don't create a second asset. In React Native, `uploadFromUri` sends the upload hook's files from disk instead of memory. `CalmLensPhotoEditor` takes `background`, so its photos finish uploading after someone leaves the editor or closes the app. Call `clear` when someone signs out.
