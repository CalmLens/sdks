---
"@calmlens/sdk": patch
---

- The comments widget's account controls open from a button as a dropdown over the thread. Escape or a click outside closes it, and focus returns to the button.
- Every control in the comments widget shows its focus ring in the theme's focus colour. Set `--calmlens-focus-ring` on `calmlens-comments` alongside `--calmlens-accent` to change it.
- The picture uploader in the comments widget's account menu takes the widget's colours, including your page's `--calmlens-*` overrides.
