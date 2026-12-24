---
"calmlens": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-swift": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-php": minor
---

Uploads and uploaders can require a number of faces with `faceDetection.require`, such as exactly one in a profile picture. The face detection result says whether an image meets it (`requirement`, `unmetReason`), an image that doesn't isn't delivered and sends `asset.requirement-not-met`, and the upload widgets ask for a different picture. The offline mocks apply the rule too.
