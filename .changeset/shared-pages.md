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

Shared pages replace share links: `sharedPages` takes over from `shareLinks`, which is removed. A page shows up to 12 sections of folders or chosen assets (`sections`), collects files from visitors (`collect`), or both. It can have a readable address (`slug`), a cover image (`coverAssetId`) and a list of who may open it (`allowedEmails`), with `allowAccessRequests` letting anyone else ask. Custom domains take `sharedPages` to serve the project's pages on your own domain.
