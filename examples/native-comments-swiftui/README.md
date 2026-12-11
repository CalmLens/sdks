# Native comments (SwiftUI)

A SwiftUI app that shows a CalmLens comment thread and an uploader with the [Swift SDK](https://calmlens.com/docs/sdk/swift)'s views. It never holds an API key: your server signs commenter and upload tokens, and the app fetches them.

## Run it

1. In the portal, turn on your site's **Native apps** setting, and note the site ID and an uploader ID.
2. Serve two endpoints on your server for the signed-in user, each answering `{ "token": "…" }`: `GET /commenter` (a commenter token, `commenterTokens.sign`) and `GET /upload` (an upload token, `uploadTokens.sign`).
3. Run the app on macOS:

```bash
CALMLENS_SITE_ID=site_… CALMLENS_UPLOADER_ID=upl_… CALMLENS_TOKEN_URL=https://example.com/calmlens swift run
```

Without `CALMLENS_TOKEN_URL` the thread is read-only. To run it on iOS, add `Sources/NativeComments` and the `CalmLens` package to an iOS app target in Xcode, and set the same values in its scheme's environment.
