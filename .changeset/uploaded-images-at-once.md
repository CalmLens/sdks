---
"calmlens": minor
---

`CalmLensImage` shows an image at once on the page that uploaded it. The upload widgets and `createUploadController` share the picked file with it by asset ID, with a blur made in the browser for files that are too large to show, or that a lens or transform changes. Nothing is needed to turn it on; `placeholder="none"` turns it off.
