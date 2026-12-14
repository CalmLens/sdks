/** Whether a drag event carries actual files (and not selected text or links). */
export const hasDroppedFiles = (dataTransfer: DataTransfer | null | undefined): boolean => {
  if (!dataTransfer) return false;
  const types = dataTransfer.types;
  if (!types) return false;
  for (let i = 0; i < types.length; i++) {
    if (types[i] === "Files") return true;
  }
  return false;
};

/** Marks a dragover/dragenter event as a file copy when files are dragged. */
export const handleFileDragOver = (event: DragEvent, disabled?: boolean): boolean => {
  if (!hasDroppedFiles(event.dataTransfer)) return false;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = disabled ? "none" : "copy";
  return !disabled;
};

/**
 * Extracts dropped files and detects whether any dropped entry was a directory
 * (which browsers otherwise expose as a 0-byte file that fails to upload).
 */
export const extractDroppedFiles = (
  dataTransfer: DataTransfer | null | undefined,
): { files: File[]; hasDirectory: boolean } => {
  if (!dataTransfer) return { files: [], hasDirectory: false };
  const items = dataTransfer.items;
  if (items && items.length > 0) {
    const files: File[] = [];
    let hasDirectory = false;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item?.kind !== "file") continue;
      const entry = (
        item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }
      ).webkitGetAsEntry?.();
      if (entry?.isDirectory) {
        hasDirectory = true;
        continue;
      }
      const file = item.getAsFile();
      if (file) files.push(file);
    }
    if (files.length > 0 || hasDirectory) return { files, hasDirectory };
  }
  return { files: Array.from(dataTransfer.files ?? []), hasDirectory: false };
};
