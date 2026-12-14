# Native app (SwiftUI)

A SwiftUI app for iOS and macOS with the [Swift SDK](https://calmlens.com/docs/sdk/swift)'s views: the uploader, the media picker, the asset view and a comment thread. Its Upload tab uploads files through an uploader; its Library tab opens the media picker in a sheet and shows the chosen assets with the asset view. It never holds an API key: your server signs upload, picker and author tokens, and the app fetches them.

## Run it on the demo server

Start the [demo server](../native-app-server) (`bun server.ts` there), then:

- **iOS:** open `NativeApp.xcodeproj` in Xcode and run the `NativeApp` scheme on a simulator, or build it from the command line:

  ```bash
  xcodebuild -project NativeApp.xcodeproj -scheme NativeApp -destination 'platform=iOS Simulator,name=iPhone 16 Pro' build
  ```

- **macOS:** `swift run`.

The demo has no comments, so the Comments tab appears only against a real project.

## Run it against CalmLens

1. In the portal, turn on your project's **Native apps** setting, and note the project ID and an uploader ID.
2. Serve three endpoints on your server for the signed-in user, each answering `{ "token": "…" }`: `GET /upload` (upload capability, `clientTokens.sign({ upload: { uploaderId } })`), `GET /picker` (read capability, `clientTokens.sign({ read: true })`) and `GET /author` (author capability, `clientTokens.sign({ author: user })`).
3. Run the app with its settings in the environment (in Xcode, the scheme's environment variables):

```bash
CALMLENS_PROJECT_ID=proj_… CALMLENS_UPLOADER_ID=upl_… CALMLENS_TOKEN_URL=https://example.com/calmlens swift run
```

`CALMLENS_ASSET_URL` sets the asset the Library tab shows before one is picked, and `CALMLENS_THREAD` the comment thread. Both builds use this repository's Swift package (`../..`); an app of your own adds `https://github.com/CalmLens/sdks` as a package dependency.
