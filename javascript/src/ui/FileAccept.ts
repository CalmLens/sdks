import type { UploadFile, UploadItem } from "./UploadController";

/** Whether a file matches an `accept` list such as `image/*,.pdf`. */
export const isFileAccepted = (
  file: Pick<UploadFile, "name" | "type">,
  accept?: string,
): boolean => {
  const patterns = (accept ?? "")
    .split(",")
    .map((pattern) => pattern.trim().toLowerCase())
    .filter(Boolean);
  if (patterns.length === 0) return true;
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  return patterns.some((pattern) => {
    if (pattern === "*" || pattern === "*/*") return true;
    if (pattern.endsWith("/*")) return type.startsWith(pattern.slice(0, -1));
    if (pattern.startsWith(".")) return name.endsWith(pattern);
    return type === pattern;
  });
};

/**
 * Whether a file is still waiting, uploading or being checked. Its row's remove button then
 * cancels it, keeping the row so it can be retried.
 */
export const isUploadItemBusy = (item: Pick<UploadItem, "stage">): boolean =>
  item.stage === "queued" || item.stage === "uploading" || item.stage === "checking";
