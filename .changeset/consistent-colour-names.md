---
"calmlens": minor
---

**Breaking:** the widgets' CSS custom properties are named after the theme values they come from. Rename them in your CSS when you upgrade; the old names no longer do anything. Pages that load the widgets from `cdn.calmlens.com` get this version without an upgrade, so set both names there until it is out.

| Before | Now |
| --- | --- |
| `--calmlens-accent` | `--calmlens-primary` |
| `--calmlens-accent-text` | `--calmlens-primary-text` |
| `--calmlens-video-accent` | `--calmlens-video-primary` |
| `--calmlens-site-focus` | `--calmlens-site-focus-ring` |

A widget inside another widget now uses its own `theme`. An uploader inside a media picker with `theme={null}` was drawn in CalmLens's default purple.
