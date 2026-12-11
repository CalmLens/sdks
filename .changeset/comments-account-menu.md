---
"@calmlens/sdk": patch
---

- The comments widget's account controls open from a button as a compact dropdown over the thread: the reader's picture with Change picture and Remove, then Download my data, Delete my account and Sign out. Escape or a click outside closes it, and focus returns to the button.
- The comments widget and the uploader no longer paint a background of their own or add padding around themselves when a site's theme applies, so they sit on your page. Set `--calmlens-comments-background` on `calmlens-comments` to give the widget one.
- Every control in the comments widget and the uploader shows its focus ring in the accent colour, so it follows `--calmlens-accent` when your page sets it. Set `--calmlens-focus-ring` to use another colour.
- New `createUploadClient` option on the comments widget, for tests that upload the reader's picture through a `MockCalmLensAppClient`.
