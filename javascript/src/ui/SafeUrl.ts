/** Whether `url` uses an explicit `http:` or `https:` scheme. */
export const isSafeHttpUrl = (url: string | null | undefined): url is string => {
  if (!url) return false;
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
};

/** Whether `url` uses an explicit `https:` scheme (for loading external assets like font CSS). */
export const isSafeHttpsUrl = (url: string | null | undefined): url is string => {
  if (!url) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
};

/**
 * Whether `url` is safe to assign to `<img src>` or `<video src>` (`http:`, `https:`, `blob:`,
 * or a raster `data:image/*` URL, excluding SVG/HTML). Relative URLs resolve against the current page.
 */
export const isSafeMediaUrl = (url: string | null | undefined): url is string => {
  if (!url) return false;
  const trimmed = url.trim();
  if (/^data:/i.test(trimmed)) {
    return /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);/i.test(trimmed);
  }
  try {
    const base =
      typeof location !== "undefined" &&
      (location.protocol === "https:" || location.protocol === "http:")
        ? location.href
        : "https://calmlens.invalid";
    const { protocol } = new URL(trimmed, base);
    return protocol === "https:" || protocol === "http:" || protocol === "blob:";
  } catch {
    return false;
  }
};

/** Whether an upload file preview URI (`file.uri`) is a safe local or media URI. */
export const isSafePreviewUri = (uri: string | null | undefined): uri is string => {
  if (!uri) return false;
  if (isSafeMediaUrl(uri)) return true;
  try {
    const { protocol } = new URL(uri, "https://calmlens.invalid");
    return (
      protocol === "file:" ||
      protocol === "content:" ||
      protocol === "ph:" ||
      protocol === "assets-library:"
    );
  } catch {
    return false;
  }
};
