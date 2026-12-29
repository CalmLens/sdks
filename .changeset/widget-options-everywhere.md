---
"calmlens": patch
---

The options 0.79.0 added now work in every UI library. Its notes said they did, but several only worked in the custom elements, or in Solid and Angular.

- **Uploader.** React, Vue and Svelte take `resize`, `resumable`, `modal`, `triggerLabel`, `locale` and `classNames`. In 0.79.0 they ignored `resumable={false}`, so they still saved unfinished uploads in `localStorage`. With `modal`, `openModal()` and `closeModal()` on the component open and close its dialog.
- **Uploader dialog.** Cropping and the human check show in the open dialog. They opened behind it, where nobody could use them.
- **Video.** `CalmLensVideo` takes `controls="custom"`, with `thumbnails`, `keyboardShortcuts`, `icons`, `classNames` and `locale`, in React, Vue, Svelte, Solid and Angular.
- **Languages.** The asset component, audio, document, text and spreadsheet viewers, waveform, filmstrip, photo editor, report dialog, review queue, page strip, and Vue's composer and media picker take `locale`.
- **Classes.** The asset component, document, text and spreadsheet viewers, waveform, filmstrip, and Vue's composer and media picker take `classNames`.
- **Providers.** `setCalmLensContext` in Svelte and `CalmLensProvider` in Solid give `locale` and `classNames` to the components inside them. Vue's composer, media picker, uploader and asset take them from `provideCalmLens`.
