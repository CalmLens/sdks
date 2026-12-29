---
"calmlens": minor
---

Widgets gain translations, styling hooks, resumable uploads and richer comments.

- **Translations.** Import a language from `calmlens/locales` and pass it as `locale`: English, Spanish, French, German, Portuguese, Italian, Dutch, Japanese, Korean, Chinese, Arabic and Hebrew, with right-to-left layout for the last two.
- **Styling.** `classNames` adds your own classes to a widget's parts, and each widget has a stylesheet of its own, such as `calmlens/uploader.css` and `calmlens/picker.css`.
- **Uploader.** `resize` makes images smaller in the browser before they upload, `modal` and `triggerLabel` open the uploader in a dialog, and an interrupted upload in parts can carry on after the page reloads.
- **Comments and reviews.** Markdown and links in posts, `@mentions` with `mentions`, and `loading="lazy"` to wait until the widget is near the screen.
- **Video.** `controls="custom"` shows CalmLens's own player controls.

Changed defaults:

- Widget styles are in the cascade layers `calmlens.base` and `calmlens.components`, so your page's own CSS outside a layer now overrides them, including rules for plain elements such as `button`.
- Comments and reviews show Markdown as formatting. Set `markdown` to `false` to show it as typed.
- The uploader saves what it needs to resume an upload in `localStorage` for up to 24 hours. Set `resumable` to `false` to turn this off.
- Long chats and media pickers draw only the items near the visible part. Set `virtualize` to `false` to draw them all.
