const DIRECT_LIMIT = 10 * 1024 * 1024;

export function imageDownload(response: Response, type: string) {
  if (!response.body) throw new Error("Missing image body");
  // A compressed Content-Length describes the wire representation, not the decoded body.
  const length = response.headers.has("content-encoding")
    ? 0
    : Number(response.headers.get("content-length"));
  return {
    data: response.body,
    type,
    sizeInBytes: Number.isSafeInteger(length) && length > 0 ? length : undefined,
  };
}

// A non-seekable stream cannot use the SDK's automatic slicing. Each half of a
// supported image (20 MiB maximum) fits in a 10 MiB request. Retain at most
// the remainder of the chunk crossing the boundary.
export async function* imageParts(data: ReadableStream<Uint8Array>, size: number) {
  const reader = data.getReader();
  let pending: Uint8Array | undefined;
  try {
    for (let offset = 0; offset < size; offset += DIRECT_LIMIT) {
      const sizeInBytes = Math.min(DIRECT_LIMIT, size - offset);
      const isFinal = offset + sizeInBytes === size;
      let remaining = sizeInBytes;
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const chunk = pending ?? (await reader.read()).value;
          if (!chunk) throw new Error("Truncated image download");
          const count = Math.min(remaining, chunk.byteLength);
          controller.enqueue(chunk.subarray(0, count));
          pending = count < chunk.byteLength ? chunk.subarray(count) : undefined;
          remaining -= count;
          if (!remaining) {
            if (isFinal && (pending || !(await reader.read()).done))
              throw new Error("Image exceeds declared size");
            controller.close();
          }
        },
        cancel: (reason) => reader.cancel(reason),
      });
      yield { data: stream, sizeInBytes, isFinal, partNumber: offset / DIRECT_LIMIT + 1 };
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export const needsParts = (size?: number): size is number =>
  size !== undefined && size > DIRECT_LIMIT;
