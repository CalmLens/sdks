---
"calmlens": minor
---

**Breaking:** the widgets' CSS custom properties are named after the theme values they come from. Rename them in your CSS when you upgrade; the old names no longer do anything. Pages that load the widgets from `cdn.calmlens.com` get this version without an upgrade, so set both names there until it is out.

| Before | Now |
| --- | --- |
| `--calmlens-accent` | `--calmlens-primary` |
| `--calmlens-accent-text` | `--calmlens-primary-text` |
| `--calmlens-video-accent` | `--calmlens-video-primary` |
| `--calmlens-site-focus` | `--calmlens-theme-focus-ring` |
| `--calmlens-site-*`, such as `--calmlens-site-text` | `--calmlens-theme-*`, such as `--calmlens-theme-text` |

A widget sets the `--calmlens-theme-*` values from its `theme`. Set the ones without `theme`, such as `--calmlens-primary`, to override them.

A widget inside another widget now uses its own `theme`. An uploader inside a media picker with `theme={null}` was drawn in CalmLens's default purple.
