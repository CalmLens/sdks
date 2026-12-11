---
"@calmlens/sdk": patch
---

The uploader's human check waits while the visitor answers a challenge instead of failing after 30 seconds, and an upload whose check can't finish fails with `human-check/required` and its own message, with retry, instead of a generic upload error. `onAttempt` reports the pass exchange as `uploaders.humanCheck`.
