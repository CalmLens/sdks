---
"@calmlens/sdk-go": patch
"@calmlens/sdk-rust": patch
"@calmlens/sdk-java": patch
---

Plain text content without a type is `text/plain`, as in the API: Go's `Content.Type`, Rust's `Content::mime_type` and Java's `Content.withMimeType(null)` can be left empty for `PlainText` / `Payload::Text` content (not a multipart part), and the mocks accept a JSON `content` without `type`. Test input qualifier mistakes now have their own errors: an unknown qualifier for the category (listing the category's qualifiers), a qualifier the input type sets itself, and a repeated qualifier. Each is still `sdk/invalid-argument`, with details naming the `category` and `qualifier` and a `reason` of `unknown-qualifier` (with `allowed`), `input-type-qualifier` or `repeated-qualifier`.
