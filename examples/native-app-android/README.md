# Native app (Android)

An Android app with the [Android](https://calmlens.com/docs/sdk/java/android) library's Jetpack Compose views: the uploader, the media picker, the asset view and a comment thread. Its Upload tab uploads files through an uploader; its Library tab opens the media picker in a bottom sheet and shows the chosen assets with the asset view. It never holds an API key: your server signs upload, picker and author tokens, and the app fetches them.

## Run it on the demo server

Start the [demo server](../native-app-server) (`bun server.ts` there), start an emulator, then:

```bash
./gradlew :app:installDebug
```

The emulator reaches the demo server at `10.0.2.2:6480` (`-Pcalmlens.demoServer=…` changes it); debug builds allow plain HTTP to it. The demo has no comments, so the Comments tab appears only against a real project.

## Run it against CalmLens

1. In the portal, turn on your project's **Native apps** setting, and note the project ID and an uploader ID.
2. Serve three endpoints on your server for the signed-in user, each answering `{ "token": "…" }`: `GET /upload` (upload capability, `clientTokens.sign({ upload: { uploaderId } })`), `GET /picker` (read capability, `clientTokens.sign({ read: true })`) and `GET /author` (author capability, `clientTokens.sign({ author: user })`).
3. Install the app on a device or emulator:

```bash
./gradlew :app:installDebug -Pcalmlens.projectId=proj_… -Pcalmlens.uploaderId=upl_… -Pcalmlens.tokenUrl=https://example.com/calmlens
```

`-Pcalmlens.assetUrl=…` sets the asset the Library tab shows before one is picked, and `-Pcalmlens.thread=…` the comment thread. The build uses this repository's Android library in place of the published one (`includeBuild` in `settings.gradle.kts`); an app of your own depends on `com.calmlens:calmlens-android` from `https://maven.calmlens.com`.
