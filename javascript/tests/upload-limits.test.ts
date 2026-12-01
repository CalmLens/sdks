import { describe, expect, test } from "bun:test";
import { PUBLIC_ERROR_CODES } from "../src/contract/PublicErrorCodes.js";
import { CalmLensServerClient } from "../src/server";

const MIB = 1024 * 1024;
const projectId = "proj_8fK2mQx7Lp4NvB3tRz9Y";
const asset = {
  id: "asset",
  upload: { status: "completed" },
  classification: { status: "processing", moderation: { decision: null } },
};

const client = (sent: string[]) =>
  new CalmLensServerClient({
    apiKey: "key",
    projectId,
    uploadFetch: async (url) => {
      sent.push(String(url));
      return Response.json(asset);
    },
  });

describe("one-request upload size limits", () => {
  test("refuse content over its type's limit before sending any of it", async () => {
    const sent: string[] = [];
    const uploads = [
      // A stream can't be split into parts, so it goes in one request.
      { type: "image/png", data: new ReadableStream(), sizeInBytes: 10 * MIB + 1 },
      { type: "video/mp4", data: new ReadableStream(), sizeInBytes: 50 * MIB + 1 },
      { type: "application/pdf", data: new ReadableStream(), sizeInBytes: 2000 * MIB + 1 },
      {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        data: new ReadableStream(),
        sizeInBytes: 50 * MIB + 1,
      },
      { type: "text/plain", data: new ReadableStream(), sizeInBytes: 5000 * MIB + 1 },
    ];
    for (const content of uploads) {
      const error = await client(sent)
        .assets.create({ name: "big", content } as never)
        .catch((error: unknown) => error);
      expect(error, content.type).toMatchObject({
        code: PUBLIC_ERROR_CODES.UPLOAD_TOO_LARGE.getId(),
      });
    }
    expect(sent).toEqual([]);
  });

  test("refuse a document over its limit when sent in parts", async () => {
    const sent: string[] = [];
    for (const [type, limit] of [
      ["application/pdf", 2000 * MIB],
      ["application/vnd.ms-excel", 50 * MIB],
    ] as const) {
      const error = await client(sent)
        .assets.create({
          name: "big",
          part: { type, uint8Array: new Uint8Array(8), partNumber: 1, isFinal: false },
          totalSizeInBytes: limit + 1,
        } as never)
        .catch((error: unknown) => error);
      expect(error, type).toMatchObject({
        code: PUBLIC_ERROR_CODES.UPLOAD_TOO_LARGE.getId(),
        details: { limitBytes: limit },
      });
    }
    expect(sent).toEqual([]);
  });

  test("send documents and other files at their limits", async () => {
    const sent: string[] = [];
    for (const [type, sizeInBytes] of [
      ["application/pdf; charset=binary", 2000 * MIB],
      ["application/vnd.oasis.opendocument.text", 50 * MIB],
      ["text/plain", 50 * MIB + 1],
    ] as const) {
      await client(sent).assets.create({
        name: "doc",
        content: { type, data: new ReadableStream(), sizeInBytes },
      } as never);
    }
    expect(sent).toHaveLength(3);
  });

  test("send content at the limit", async () => {
    const sent: string[] = [];
    await client(sent).assets.create({
      name: "x.png",
      content: {
        type: "image/png",
        data: new Response(new Uint8Array(10 * MIB)).body!,
        sizeInBytes: 10 * MIB,
      },
    });
    expect(sent).toHaveLength(1);
  });

  test("send larger bytes in parts", async () => {
    const sent: string[] = [];
    await client(sent).assets.create({
      name: "x.png",
      content: { type: "image/png", uint8Array: new Uint8Array(10 * MIB + 1) },
    });
    expect(sent.map((url) => new URL(url).searchParams.get("partNumber"))).toEqual(["1", "2"]);
  });
});
