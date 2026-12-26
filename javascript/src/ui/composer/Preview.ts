import { composerPreviewHtml } from "./View";
import type { ComposerOptions } from "./Widget";

/** The composer until it mounts: empty, or with the text it starts with. */
export const renderComposerPreview = (options: ComposerOptions = {}): string =>
  composerPreviewHtml(options);
