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

const tooLarge = (limitBytes: number) =>
  Response.json(
    {
      code: PUBLIC_ERROR_CODES.UPLOAD_TOO_LARGE.getId(),
      message: "The file is larger than allowed.",
      details: { limitBytes, source: "plan" },
    },
    { status: 413 },
  );

describe("upload size limits", () => {
  test("are the API's: content over a limit is sent and the API's refusal raised", async () => {
    const sent: string[] = [];
    const client = new CalmLensServerClient({
      apiKey: "key",
      projectId,
      maxRetries: 0,
      uploadFetch: async (url) => {
        sent.push(String(url));
        return tooLarge(50 * MIB);
      },
    });
    // A stream can't be split into parts, so it goes in one request.
    const error = await client.assets
      .create({
        name: "big",
        content: { type: "video/mp4", data: new ReadableStream(), sizeInBytes: 50 * MIB + 1 },
      } as never)
      .catch((error: unknown) => error);
    expect(error).toMatchObject({
      code: PUBLIC_ERROR_CODES.UPLOAD_TOO_LARGE.getId(),
      status: 413,
      details: { limitBytes: 50 * MIB },
    });
    expect(sent).toHaveLength(1);
    expect(new URL(sent[0]!).searchParams.get("sizeInBytes")).toBe(String(50 * MIB + 1));
  });

  test("send larger bytes in parts", async () => {
    const sent: string[] = [];
    const client = new CalmLensServerClient({
      apiKey: "key",
      projectId,
      uploadFetch: async (url) => {
        sent.push(String(url));
        return Response.json(asset);
      },
    });
    await client.assets.create({
      name: "x.png",
      content: { type: "image/png", uint8Array: new Uint8Array(10 * MIB + 1) },
    });
    expect(sent.map((url) => new URL(url).searchParams.get("partNumber"))).toEqual(["1", "2"]);
  });
});
