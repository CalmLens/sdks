# Native app demo server

A local stand-in for CalmLens and your app's server, so the native examples show their uploader, media picker and asset views without a project: [SwiftUI](../native-app-swiftui), [Android](../native-app-android) and [Expo](../native-app-expo). It answers the requests the native views send, with a few generated pictures and a document in folders, and stands in for your server's token endpoints (`GET /tokens/upload`, `/tokens/picker`, `/tokens/commenter`). Uploads are kept in memory and each one is allowed after a moment, so they show every stage and then appear in the picker's Uploads folder.

```bash
bun install
bun server.ts
```

It listens on port 6480 (`PORT` changes it). The API is `http://localhost:6480/v1` and the CDN `http://localhost:6480/cdn/v1`; the Android emulator reaches them at `10.0.2.2`. It has no comments, so the apps show their comment thread only against a real project.

Nothing here is how CalmLens works inside. A real app's server signs tokens with its API key (`uploadTokens.sign`, `projects.createPickerToken`, `commenterTokens.sign`), and the app talks to CalmLens directly.
