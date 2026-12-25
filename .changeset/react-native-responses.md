---
"calmlens": patch
---

Uploads made with `useCalmLensUpload`, `createUploadController` and `createThreadChat` in React Native read the API's answer, instead of failing with `sdk/invalid-response`. `createThreadChat` also listens again after a long time offline, once it can reach the thread.
