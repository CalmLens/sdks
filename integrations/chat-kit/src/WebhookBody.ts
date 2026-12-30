// Webhook envelopes contain metadata. Keep both compressed and decoded bodies bounded,
// and leave the provider-specific signature input unchanged.
const limit = 5 * 1024 * 1024;
const tooLarge = () => new Response(null, { status: 413 });

async function collect(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        return tooLarge();
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } finally {
    reader.releaseLock();
  }
}

export async function webhookBody(request: Request, gzip = false) {
  if (Number(request.headers.get("content-length")) > limit) {
    void request.body?.cancel().catch(() => {});
    return tooLarge();
  }
  try {
    const raw = request.body ? await collect(request.body) : Buffer.alloc(0);
    if (raw instanceof Response || !gzip) return raw;
    return await collect(new Response(raw).body!.pipeThrough(new DecompressionStream("gzip")));
  } catch {
    return new Response(null, { status: 400 });
  }
}
