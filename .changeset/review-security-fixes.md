---
"@calmlens/sdk-python": patch
"@calmlens/sdk-php": patch
"@calmlens/sdk-java": patch
"@calmlens/sdk-swift": patch
---

Python no longer sends a `POST`, `PUT`, `PATCH` or `DELETE` again after its pooled connection drops, unless the request has an idempotency key, since the API may already have acted on it. A `TransportRequest`'s `repr` redacts the API key. `cdn.serve` applies the call's `max_retries`, `timeout` and `headers` options. `commenter_tokens.sign` counts `user["id"]`'s 256-character limit in UTF-16 code units, as the API and the other SDKs do.

PHP turns redirects off in Symfony HttpClient as it already did in Guzzle, so a redirect can't send the API key to another origin. Configure any other PSR-18 client not to follow redirects.

The Android and iOS human check only takes messages from the CDN's own page and keeps its web view on the CDN. `com.calmlens:calmlens-android` now depends on `androidx.webkit:webkit`.

The CalmLens Comments WordPress plugin shows CalmLens comments only on public posts, and on a password-protected post only once the visitor enters its password. The import sends only comments on public posts that have no password.
