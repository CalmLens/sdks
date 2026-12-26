import { type MediaPickerOptions, pickerPreviewHtml } from "./Widget";

/** The picker's `initialPage`, or that it's loading, until it mounts. */
export const renderPickerPreview = (options: Partial<MediaPickerOptions>): string =>
  pickerPreviewHtml(options);
