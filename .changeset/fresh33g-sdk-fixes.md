---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

- CDN requests report each attempt to the attempt hook, as `cdn.serve`, in every SDK: Go `OnAttempt` and `Logger`, Python `on_attempt`, Ruby `on_request:` (which now names the operation), Java `requestListener` and PHP `onAttempt`. PHP's attempt path hides only a signed URL's grant.
- Ruby methods called with arguments Ruby would refuse, such as `ensure_lenses` with positional options, raise `CalmLens::InvalidArgumentError` (`sdk/invalid-argument`) before sending anything, instead of a plain `ArgumentError`.
- Every mock reads the links in a text asset as CalmLens's link detection does, unless the decision supplies them or the upload turns link detection off.
- Java's `EventsPage.getNextCursor()` documents that it is never null, even on the last page.
