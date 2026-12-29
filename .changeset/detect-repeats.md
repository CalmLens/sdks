---
"calmlens": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-php": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-swift": minor
---

Uploads take `processingOptions.detectRepeats`, which counts an upload towards the project's repeated content signal. Uploads no longer count unless they set it, so saving the same page again never marks its author. Posts in CalmLens Discussions still count.
