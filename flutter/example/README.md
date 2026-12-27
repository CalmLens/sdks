# CalmLens Flutter example

Every CalmLens widget on its own screen. The chat, report dialog, photo editor, review queue and the text
and spreadsheet viewers show sample content. The rest need a project of yours.

On a Mac, copy the Swift sources into the plugin first:

```bash
node ../../scripts/vendor-swift.mjs ../ios/calmlens/Sources/calmlens/Vendor
```

Then run the app, with your own IDs for the widgets that need them:

```bash
flutter run \
  --dart-define=CALMLENS_PROJECT_ID=proj_… \
  --dart-define=CALMLENS_UPLOADER_ID=upl_… \
  --dart-define=CALMLENS_ASSET_URL=https://cdn.calmlens.com/v1/assets/proj_…/ast_… \
  --dart-define=CALMLENS_TOKEN_URL=https://your-server.example/api/client-token
```

Turn on **Native apps** in the project's settings to use the comments and reviews on a device.
