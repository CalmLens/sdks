---
"@calmlens/sdk": minor
"@calmlens/sdk-python": minor
"@calmlens/sdk-ruby": minor
"@calmlens/sdk-rust": minor
"@calmlens/sdk-java": minor
"@calmlens/sdk-go": minor
"@calmlens/sdk-php": minor
---

Every server SDK has `sites.createPickerToken` (`create_picker_token` in Python, Ruby and Rust, `Sites.CreatePickerToken` in Go): a short-lived, read-only token for the media picker on one of the site's pages, for up to an hour and optionally limited to a folder or to file types. The mocks create tokens with the same checks.

`CalmLensMediaPicker` lists a site's allowed assets and folders from CalmLens. Breaking: each picked asset's `url` is its rendered URL and `createdAt` is in milliseconds, and the picker shows `picker/rate-limited` when it lists too often.
