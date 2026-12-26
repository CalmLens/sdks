---
"calmlens": minor
---

Every web widget now renders on the server as it first looks in the browser, including the photo editor, review queue and report dialog, in React, Vue, Svelte and `renderWidget`. `calmlens/elements` has `renderPhotoEditorPreview`, `renderReviewQueuePreview` and `renderReportDialogPreview`, and the review queue takes an `initialPage`. Comments and reviews say they're loading when they have no `initialPage`, and with a `token` they render as the reader it signs in sees them. A widget `attach` takes over no longer shows twice while it loads, and a date and its time are joined the same way on the server and in every browser.
