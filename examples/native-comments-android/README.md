# Native comments (Android)

An Android app that shows a CalmLens comment thread and an uploader with the [Android](https://calmlens.com/docs/sdk/java/android) library's Jetpack Compose views. It never holds an API key: your server signs commenter and upload tokens, and the app fetches them.

## Run it

1. In the portal, turn on your site's **Native apps** setting, and note the site ID and an uploader ID.
2. Serve two endpoints on your server for the signed-in user, each answering `{ "token": "…" }`: `GET /commenter` (a commenter token, `commenterTokens.sign`) and `GET /upload` (an upload token, `uploadTokens.sign`).
3. Install the app on a device or emulator:

```bash
./gradlew :app:installDebug -Pcalmlens.siteId=site_… -Pcalmlens.uploaderId=upl_… -Pcalmlens.tokenUrl=https://example.com/calmlens
```

Without `calmlens.tokenUrl` the thread is read-only. The build uses this repository's Android library in place of the published one (`includeBuild` in `settings.gradle.kts`); an app of your own depends on `com.calmlens:calmlens-android` from `https://maven.calmlens.com`.
