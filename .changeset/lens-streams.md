---
"calmlens": minor
---

`CalmLensVideo` and `<calmlens-video>` with a `lens` play that lens's own adaptive stream, and its file until the stream is ready. The first play of each video and lens prepares the stream, billed once as stream encoding where streaming is on; `stream: false` keeps playing the file. `cdn.getAssetUrl` and `cdn.signAssetUrl` take a `lens` with the `hls` and `dash` resources, in every SDK.
