---
"@calmlens/sdk": patch
"@calmlens/sdk-python": patch
"@calmlens/sdk-ruby": patch
"@calmlens/sdk-rust": patch
"@calmlens/sdk-java": patch
"@calmlens/sdk-go": patch
"@calmlens/sdk-php": patch
---

The mock moderates audio, video, documents, websites and plain text over 4 MiB in the background, as CalmLens does, even when the upload waits for the decision: classifying one returns it still processing, the `moderate` callback receives it as queued, and by default it stays pending until the test completes its processing.
