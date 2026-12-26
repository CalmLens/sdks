---
"calmlens": minor
---

Add widgets for editing media: `CalmLensWaveform` and `CalmLensFilmstrip` control your own `<audio>` or `<video>` and trim a clip, `CalmLensCropper` crops, turns and mirrors an image without uploading it again (`cropTransform` makes its CDN transform), and `CalmLensPageStrip` reorders and leaves out a PDF's pages. Each has an element and an `attach` widget. The waveform in `CalmLensAudio` is now its player. `icons` works in the audio player and the uploader's crop step, and takes `{ path, viewBox, filled }` as well as a path.
