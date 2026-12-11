---
"@calmlens/sdk": minor
---

The comments widget's new `onLoadError` option (the `calmlens-load-error` element event and the Vue `load-error` event) gives the error a thread couldn't load with, such as `site/origin-not-allowed`, and the widget logs its code to the browser console. Each widget request fails with `sdk/timeout` after 15 seconds (`timeoutMs` on `CommentsApi`), and reads are tried twice more after a network failure, a timeout or a 502, 503 or 504. A suspended or banned reader sees a notice in place of the comment box and no Reply buttons, from the thread page's new `restriction` or when a post is refused with `commenter/restricted`; the React Native component does the same. New `moreRepliesOne` and `newCommentsOne` messages give the singular text. A comment the reader deletes, or posts, is counted once when its live update arrives before the API's reply, and their own new comment offers Edit rather than Report.
