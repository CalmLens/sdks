---
"@calmlens/sdk": patch
---

`assets.create` and `assets.classify` take a `Blob` or `File` passed as `{ data }` without a `type` (as `content` or a multipart `part`) as its own type, as a bare `Blob` already is. Other content or a part without a `type` is now refused with `upload/unsupported-type` before anything is sent, as in the Python, Ruby and PHP SDKs, instead of throwing a `TypeError`.
