import { expect, it } from "bun:test";
import { applyMockConfiguration, createMockApiKey, MockCalmLensServerClient } from "../src/testing";

const config = {
  policies: { Avatars: { presetId: "general-community" } },
  uploaders: {
    avatars: { name: "Avatars", access: "anyone", dailyUploadLimit: 20, policy: "Avatars" },
  },
  lenses: {
    "avatar-small": {
      name: "Small avatar",
      type: "image",
      transform: { width: 64, height: 64, fit: "cover", format: "webp" },
    },
  },
  metadataFields: {},
};

it("gives a mock project what the configuration file holds, once", async () => {
  const client = new MockCalmLensServerClient({ apiKey: createMockApiKey() });
  const before = structuredClone(config);
  await applyMockConfiguration(client, config);
  await applyMockConfiguration(client, JSON.stringify(config));
  expect(config).toEqual(before);

  const { items: lenses } = await client.lenses.list();
  expect(lenses.filter(({ identifier }) => identifier === "avatar-small")).toEqual([
    expect.objectContaining({ transform: config.lenses["avatar-small"].transform }),
  ]);
  const { items: uploaders } = await client.uploaders.list();
  expect(uploaders.map(({ key }) => key)).toEqual(["avatars"]);
  const { items: policies } = await client.policies.list();
  const policy = policies.find(({ name }) => name === "Avatars");
  expect(uploaders[0]?.policyId).toBe(policy!.id);
});

it("refuses a configuration calmlens apply would refuse", async () => {
  const client = new MockCalmLensServerClient({ apiKey: createMockApiKey() });
  await expect(applyMockConfiguration(client, { lens: {} })).rejects.toThrow(/"lens"/);
});
