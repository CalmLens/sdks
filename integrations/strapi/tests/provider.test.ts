import { describe, expect, test } from "bun:test";
import { Readable } from "node:stream";
import { createProvider, type StrapiFile } from "../src/provider/index";
import { createClient } from "./FakeStrapi";

const file = (text: string, hash = "notes_abc123"): StrapiFile => ({
  name: `${hash}.txt`,
  hash,
  ext: ".txt",
  mime: "text/plain",
  buffer: Buffer.from(text),
});

const setup = (options: { ageRestricted?: "show" | "hold" } = {}) => {
  const client = createClient();
  const provider = createProvider(
    { apiKey: "", projectId: "", client, ...options },
    (message, details) => Object.assign(new Error(message), { details }),
  );
  return { client, provider };
};

describe("upload", () => {
  test("an allowed file is stored in CalmLens and served from its CDN", async () => {
    const { client, provider } = setup();
    const upload = file("Meeting notes");
    await provider.upload(upload);
    const assetId = upload.provider_metadata?.assetId as string;
    const asset = await client.assets.retrieve({ assetId });
    expect(asset.classification.moderation.decision).toBe("allowed");
    expect(upload.url).toBe(client.cdn.getAssetUrl({ assetId, resource: "original" }));
  });

  test("a streamed file is stored like a buffered one", async () => {
    const { client, provider } = setup();
    const upload: StrapiFile = {
      ...file("Streamed notes"),
      buffer: undefined,
      stream: Readable.from([Buffer.from("Streamed notes")]),
    };
    await provider.uploadStream(upload);
    const asset = await client.assets.retrieve({
      assetId: upload.provider_metadata?.assetId as string,
    });
    expect(asset.content?.sizeInBytes).toBe(Buffer.byteLength("Streamed notes"));
  });

  test("a file CalmLens blocks is refused and not kept", async () => {
    const { client, provider } = setup();
    const upload = file("a forbidden file");
    const error = await provider.upload(upload).catch((e) => e);
    expect(
      (error as { details: { calmlens: { decision: string } } }).details.calmlens.decision,
    ).toBe("blocked");
    expect(upload.url).toBeUndefined();
    expect(client.callsTo("assets.delete")).toHaveLength(1);
  });

  test("age-restricted media is refused unless ageRestricted is show", async () => {
    for (const ageRestricted of ["hold", "show"] as const) {
      const { provider } = setup({ ageRestricted });
      const accepted = await provider
        .upload(file("mature content"))
        .then(() => true)
        .catch(() => false);
      expect(accepted).toBe(ageRestricted === "show");
    }
  });

  test("a generated format reuses its original's asset, resized by the CDN", async () => {
    const { client, provider } = setup();
    const original = file("Original");
    await provider.upload(original);
    const thumbnail: StrapiFile = {
      ...file("Thumb", `thumbnail_${original.hash}`),
      width: 156,
      height: 100,
    };
    await provider.upload(thumbnail);
    const assetId = original.provider_metadata?.assetId as string;
    expect(client.callsTo("assets.create")).toHaveLength(1);
    expect(thumbnail.provider_metadata).toEqual({ assetId, format: true });
    expect(thumbnail.url).toBe(
      client.cdn.getAssetUrl({
        assetId,
        resource: "rendered",
        transform: { fit: "scale-down", width: 156, height: 100 },
      }),
    );
  });
});

describe("delete", () => {
  test("deleting a file deletes its asset, but not for a format", async () => {
    const { client, provider } = setup();
    const original = file("Original");
    await provider.upload(original);
    const thumbnail = file("Thumb", `thumbnail_${original.hash}`);
    await provider.upload(thumbnail);
    await provider.delete(thumbnail);
    expect(client.callsTo("assets.delete")).toHaveLength(0);
    await provider.delete(original);
    await expect(
      client.assets.retrieve({ assetId: original.provider_metadata?.assetId as string }),
    ).rejects.toMatchObject({ code: "asset/not-found" });
  });

  test("a file whose asset is already gone deletes without error", async () => {
    const { client, provider } = setup();
    const upload = file("Original");
    await provider.upload(upload);
    await client.assets.delete({ assetId: upload.provider_metadata?.assetId as string });
    await expect(provider.delete(upload)).resolves.toBeUndefined();
  });
});
