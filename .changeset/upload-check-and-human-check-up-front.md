---
"@calmlens/sdk": minor
---

The upload widget's `checkUpload` runs on each finished upload moderation allowed, and a message it returns refuses the upload with that message in place of "Uploaded", such as a profile picture with no face.

The comments widget starts the site's human check while a signed-in reader writes, and the uploader as soon as files are picked, so posts and uploads go out with a pass instead of being refused first. `CalmLensAppClient.getTheme` returns the site's `humanCheck` mode, and `passHumanCheck` runs the check ahead of uploads.
