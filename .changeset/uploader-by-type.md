---
"calmlens": minor
---

File types can be asset types (`image`), MIME types (`image/png`, `image/*`) and extensions (`.pdf`), in any mix, wherever they are listed: an uploader's `allowedContentTypes` and `byType`, a widget's `accept` and `byType`, and the `accept` of client tokens and asset lists.

Uploaders take settings by file type: `byType: { video: { maxSizeInBytes: 52428800 } }` gives videos their own size limit, used instead of the uploader's `maxSizeInBytes`. It works when creating, updating and ensuring uploaders, in `calmlens.config.json`, and in the mocks.

The upload widget takes the same shape, `byType: { video: { maxFileSizeInBytes: 52428800 } }`, so a file that's too large for its type is refused before it's sent. The size option of the upload widget, composer and photo editor is now `maxFileSizeInBytes` (`max-file-size-in-bytes` on the custom elements). `maxFileSize` still works and is deprecated.
