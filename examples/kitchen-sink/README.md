# CalmLens kitchen sink

One React app that shows every released CalmLens feature, each on its own page with a short note
on what it does and which SDK calls it uses. Its server is a small set of routes in
[`server/api.ts`](server/api.ts) that call `CalmLensServerClient` from `calmlens/server`; the
browser only ever talks to those routes and to the hosted widgets, so the API key stays on the
server. Every name, comment and picture in it is made up or freely licensed
([`samples/PHOTOS.md`](samples/PHOTOS.md)).

| Page                   | What it shows                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Moderation             | Server uploads of text, an image, a video, audio, a PDF and a website, each clean or as a documented test input CalmLens always blocks, with the decision                            |
| Policies               | The project's policies, assigning a built-in preset and copying one into a policy of your own                                                                                        |
| Review and reports     | Reporting an asset into the review queue, then allowing or blocking it as a reviewer                                                                                                 |
| Events and webhooks    | The project's event feed, and webhook deliveries forwarded by `calmlens listen` and verified with `parseWebhookEvent`                                                                |
| Uploaders and settings | The upload widget (`CalmLensUploader`) on an uploader anyone can use and on one that needs a token from the server, the project's human check, and the project's assets              |
| Delivery and lenses    | `CalmLensImage`, `CalmLensAsset` and `CalmLensVideo`; automatic format and quality, signed transformation URLs, overlays, blur, `/clip` previews, `/preview/time=` stills and lenses |
| Media picker           | `CalmLensMediaPicker` choosing the project's images, with a read-only token from `projects.createPickerToken`                                                                        |
| Versions and trash     | New versions under one external ID, the trash and restoring from it                                                                                                                  |
| Tags and search        | Automatic tags and alt text, your own tags, and keyword and semantic search                                                                                                          |
| Hash lists             | Adding a removed picture to a hash list, so a new upload of it is blocked                                                                                                            |
| Comments               | `CalmLensComments` with single sign-on and email sign-in, reactions, reports, live updates, comment counts, the project's theme and moderating comments from the server              |
| Authors                | Each commenter's status (watched, suspended, banned), strikes and signals                                                                                                            |
| Avatars                | Profile pictures uploaded through an avatar uploader and served through a face-centred lens                                                                                          |
| Data requests          | Exporting a commenter's data and deleting their picture or everything about them                                                                                                     |

Appeals and custom domains aren't released yet, so they aren't shown.

## Run it

### Against a local CalmLens

From the root of this repository, with CalmLens running locally:

```bash
bun scripts/example-local.ts kitchen-sink
```

It creates a **Kitchen sink (local)** project and an API key for it, builds the SDK, starts the app
on http://localhost:6416 and starts `calmlens listen` to forward the project's webhooks to it.

### Against your own project

You need a CalmLens project and an API key that can read, download, create, update, delete and share
assets, read folders, and manage the project (the app configures origins, uploaders and lenses, and
turns on automatic tagging). Build the SDK from this repository, then install and start the app:

```bash
(cd ../../javascript && bun install && bun run build)
bun install
CALMLENS_API_KEY=... CALMLENS_PROJECT_ID=... bun run dev
```

To see webhooks arrive, start the forwarder in a second terminal with the same secret:

```bash
CALMLENS_API_KEY=... CALMLENS_PROJECT_ID=... CALMLENS_WEBHOOK_SECRET=... bunx calmlens listen --forward-to http://localhost:6416/api/webhooks/calmlens
```

Rebuild the SDK and run `bun install` again after changing it, because Bun copies local packages.
Clear `node_modules/.vite` too, or Vite keeps serving the previous build.

| Variable                  | What it's for                                                                  |
| ------------------------- | ------------------------------------------------------------------------------ |
| `CALMLENS_API_KEY`        | Every call to CalmLens; never sent to the browser                              |
| `CALMLENS_PROJECT_ID`     | The project to use                                                             |
| `CALMLENS_TEST_INPUT_KEY` | Optional: the project's test input key, for samples CalmLens always blocks     |
| `CALMLENS_WEBHOOK_SECRET` | Optional: the secret `calmlens listen` signs forwarded webhooks with           |
| `CALMLENS_API_URL`        | Optional: a CalmLens instance other than the hosted one, such as `…/v1`        |
| `CALMLENS_CDN_URL`        | Optional: that instance's CDN                                                  |
| `KITCHEN_SINK_ORIGIN`     | Optional: the address you serve the app from, `http://localhost:6416` if unset |

On its first request the server configures the example project with the app's
address as an origin, three uploaders (one anyone can use, one that needs a token, one for avatars)
and three lenses. Turning the project's human check to **Off** on the Uploaders and settings page lets
scripted tests post without it; leave it on otherwise.

The video and audio samples are made on the fly with `ffmpeg` and, for speech, macOS `say`. Without
them those two samples say which tool is missing and the rest still works. Websites are only
checked in projects with billing set up.

## Check it

```bash
bun run check   # TypeScript and Biome
bun run test    # webhook verification and the sample PDF
bun run build
```
