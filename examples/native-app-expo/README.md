# Native app (Expo)

An Expo app with [`@calmlens/react-native`](https://calmlens.com/docs/sdk/react-native): the native iOS and Android uploader, media picker, asset view and comment thread, in React Native. Its Upload tab uploads files through an uploader; its Library tab opens the media picker in a sheet and shows the chosen assets with the asset view. It never holds an API key: your server signs upload, picker and author tokens, and the app fetches them.

The views are native, so the app runs as a development build (`expo run:ios`, `expo run:android`), not in Expo Go. A bare React Native app uses the same package once it has Expo modules installed (`npx install-expo-modules`).

## Run it on the demo server

Start the [demo server](../native-app-server) (`bun server.ts` there), then:

```bash
bun install
bun run ios       # or: bun run android
```

The iOS simulator reaches the demo server at `localhost:6480` and the Android emulator at `10.0.2.2:6480` (`EXPO_PUBLIC_CALMLENS_DEMO_SERVER` changes it). The demo has no comments, so the Comments tab appears only against a real project.

## Run it against CalmLens

1. In the portal, turn on your project's **Native apps** setting, and note the project ID and an uploader ID.
2. Serve three endpoints on your server for the signed-in user, each answering `{ "token": "…" }`: `GET /upload` (upload capability, `clientTokens.sign({ upload: { uploaderId } })`), `GET /picker` (read capability, `clientTokens.sign({ read: true })`) and `GET /author` (author capability, `clientTokens.sign({ author: user })`).
3. Set `EXPO_PUBLIC_CALMLENS_PROJECT_ID`, `EXPO_PUBLIC_CALMLENS_UPLOADER_ID` and `EXPO_PUBLIC_CALMLENS_TOKEN_URL` (in `.env.local`, for example), and optionally `EXPO_PUBLIC_CALMLENS_ASSET_URL` and `EXPO_PUBLIC_CALMLENS_THREAD`, then run the app.

## This checkout's SDK

The app builds against `react-native` in this repository rather than the published package: `bun install` copies it into `node_modules` with the Swift sources its pod builds (`scripts/sync-sdk.mjs`; run `bun run sync-sdk` after changing the SDK, then rebuild), and Metro bundles its TypeScript source (`metro.config.js`). On Android, `bun run android` first publishes this repository's Android library into its own build folder (`scripts/local-android-sdk.mjs`), which `plugins/withThisCheckout.js` adds to the app's Gradle build; that needs a JDK 17 or later. An app of your own installs `@calmlens/react-native` and needs none of this.
