---
"@calmlens/sdk": patch
"@calmlens/sdk-go": patch
"@calmlens/sdk-rust": patch
---

`MockCalmLensAppClient`'s `mockOptions.preset` takes the same names as an `uploadPresets.ensure` definition. `requireToken: true` is now `access: "token"`, `maxFileSizeInBytes` is `maxSizeInBytes`, `showDecisions` is `revealDecision`, and `retainContent` moves into `processingOptions`. `processingOptions.features` turns on features such as face and person detection for the preset's uploads. The Go README's quick start reads `Moderation.Decision`, and the Rust `testing` docs show the current version.
