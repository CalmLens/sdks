---
"calmlens": patch
"@calmlens/sdk-java": patch
"@calmlens/sdk-swift": patch
---

"Reviews by CalmLens" under the reviews widget opens a page about reviews; it opened the one about comments. It and "Comments by CalmLens" carry a `utm_source` naming the widget, `reviews-widget` or `comments-widget`, and nothing about your site. `COMMENTS_BRANDING_URL` includes the tag. Hiding the links works as before.
