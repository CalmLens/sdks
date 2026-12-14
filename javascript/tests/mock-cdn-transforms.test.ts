import { expect, test } from "bun:test";
import { assetUrlOf } from "../src/client/CalmLensCdn";
import { createMockApiKey, MockCalmLensServerClient } from "../src/testing";

// A 1×1 PNG.
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAQH/kGqUkwAAAABJRU5ErkJggg==",
  ),
  (character) => character.charCodeAt(0),
);

test("the mock CDN refuses unknown lenses and unsigned transforms as the CDN does", async () => {
  const client = new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    projectId: "proj_8fK2mQx7Lp4NvB3tRz9Y",
  });
  const asset = await client.assets.classify({
    name: "photo.png",
    content: { uint8Array: PNG, type: "image/png" },
    visibility: "public",
  });
  await client.lenses.ensure({
    lenses: [
      { identifier: "card", name: "Card", transform: { width: 400, height: 400, fit: "cover" } },
    ],
  });
  const at = (transform?: string, lens?: string) =>
    client.cdn.getAssetUrl({ assetId: asset.id, resource: "rendered", lens, transform });
  const code = async (url: string) => {
    const response = await client.fetchCdn(url);
    return [
      response.status,
      response.ok ? null : ((await response.json()) as { code: string }).code,
    ];
  };

  expect(await code(await at("width=auto"))).toEqual([403, "transform/signature-required"]);
  expect(await code(await at("width=640"))).toEqual([403, "transform/signature-required"]);
  expect(await code(await at("dpr=2,format=webp"))).toEqual([200, null]);
  expect(await code(await at("dpr=2,format=webp", "card"))).toEqual([200, null]);
  expect(await code(await at(undefined, "sm"))).toEqual([200, null]);
  expect(await code(await at(undefined, "avatar"))).toEqual([200, null]);
  await expect(
    client.lenses.create({ identifier: "avatar", name: "Custom", transform: { width: 128 } }),
  ).rejects.toMatchObject({ code: "lens/identifier-reserved" });
  expect(await code(await at(undefined, "thumbnail"))).toEqual([200, null]);
  expect(await code(await at(undefined, "missing"))).toEqual([404, "lens/not-found"]);
  expect(await code(await at("width=1000"))).toEqual([403, "transform/signature-required"]);
  expect(await code(await at("flip=h"))).toEqual([403, "transform/signature-required"]);
  expect(await code(await at("dpr=4"))).toEqual([400, "transform-options/invalid"]);
  const signed = await client.cdn.signTransformUrl({
    assetId: asset.id,
    resource: "rendered",
    transform: "width=1000",
  });
  expect(await code(signed)).toEqual([200, null]);
  expect(await code(signed.replace("width=1000", "format=webp,width=1000,dpr=2"))).toEqual([
    200,
    null,
  ]);
  expect(await code(signed.replace("width=1000", "width=1001"))).toEqual([
    403,
    "transform/signature-invalid",
  ]);
});

test("signAssetUrl binds transform options into the grant so overlays cannot be stripped", async () => {
  const client = new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    projectId: "proj_8fK2mQx7Lp4NvB3tRz9Y",
  });
  const asset = await client.assets.classify({
    name: "private.png",
    content: { uint8Array: PNG, type: "image/png" },
    visibility: "private",
  });
  const signed = await client.cdn.signAssetUrl({
    assetId: asset.id,
    resource: "rendered",
    transform: "width=640,overlays.0.text=Sample,format=avif",
  });
  const code = async (url: string) => {
    const response = await client.fetchCdn(url);
    return [
      response.status,
      response.ok ? null : ((await response.json()) as { code: string }).code,
    ];
  };
  const assetBase = assetUrlOf(signed.url);

  expect(await code(signed.url)).toEqual([200, null]);
  expect(await code(signed.url.replace("format=avif", "format=webp,dpr=2"))).toEqual([200, null]);
  expect(await code(`${assetBase}/info`)).toEqual([200, null]);
  expect(await code(signed.url.replace(",overlays.0.text=Sample", ""))).toEqual([
    403,
    "signed-url/not-granted",
  ]);
  expect(await code(`${assetBase}/rendered`)).toEqual([403, "signed-url/not-granted"]);
  expect(await code(`${assetBase}/rendered/@sm`)).toEqual([403, "signed-url/not-granted"]);
  expect(await code(`${assetBase}/original`)).toEqual([403, "signed-url/not-granted"]);
  expect(await code(signed.url.replace("/rendered/", "/preview/"))).toEqual([
    403,
    "signed-url/not-granted",
  ]);
});
