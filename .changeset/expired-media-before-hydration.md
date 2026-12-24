---
"calmlens": patch
---

A server-rendered video or audio asset whose signed URL expires before the page hydrates now asks `onExpired` for a fresh URL and resumes where it was.
