import { expect, test } from "bun:test";
import { CalmLensError, SDK_ERROR_CODES } from "../src/client/CalmLensError";
import { createMockApiKey, MockCalmLensServerClient } from "../src/testing";

const original = new TextEncoder().encode("original image");
const resized = new TextEncoder().encode("resized image");
const keep = { retainContent: true };

/** `hash` with its first `bits` bits (a multiple of 4) inverted. */
const flip = (hash: string, bits: number) =>
  [...hash]
    .map((digit, i) => (i < bits / 4 ? (15 - Number.parseInt(digit, 16)).toString(16) : digit))
    .join("");

/** A mock whose block list holds `original`, and the listed hash. */
const listed = async () => {
  const mock = new MockCalmLensServerClient({
    apiKey: createMockApiKey([]),
    projectId: "proj_8fK2mQx7Lp4NvB3tRz9Y",
  });
  const asset = await mock.assets.classify({
    name: "original.png",
    content: { buffer: original.buffer, type: "image/png" },
    processingOptions: keep,
  });
  const list = await mock.hashLists.create({ name: "Removed images", action: "block" });
  const entry = await mock.hashLists.addEntry({ hashListId: list.id, assetId: asset.id });
  return { mock, list, entry, hash: asset.content.perceptualHash! };
};

const upload = (mock: MockCalmLensServerClient) =>
  mock.assets.classify({
    name: "resized.png",
    content: { buffer: resized.buffer, type: "image/png" },
    processingOptions: keep,
  });

test("a copy declared a few bits from a listed hash is a near match, blocked by a block list", async () => {
  const { mock, list, entry, hash } = await listed();
  mock.setPerceptualHash(resized, flip(hash, 12));
  const copy = await upload(mock);
  expect(copy.content.perceptualHash).toBe(flip(hash, 12));
  expect(copy.classification.moderation.decision).toBe("blocked");
  expect(copy.classification.moderation.automated).toMatchObject({
    decision: "blocked",
    source: "hash-list",
  });
  expect(copy.classification.moderation.raw?.hashMatches).toEqual([
    {
      source: "hash-list",
      hashListId: list.id,
      hashListEntryId: entry.id,
      distance: 12,
      action: "block",
    },
  ]);
});

test("a block list only flags a looser match, and ignores one more than 31 bits away", async () => {
  const { mock, hash } = await listed();
  mock.setPerceptualHash(resized, flip(hash, 20));
  const flagged = await upload(mock);
  expect(flagged.classification.moderation.decision).toBe("allowed");
  expect(
    flagged.classification.moderation.raw?.hashMatches.map((match) => [
      match.distance,
      match.action,
    ]),
  ).toEqual([[20, "flag"]]);

  mock.setPerceptualHash(resized, flip(hash, 32));
  const unmatched = await upload(mock);
  expect(unmatched.classification.moderation.raw?.hashMatches).toEqual([]);
});

test("a declared hash below quality 50 matches nothing", async () => {
  const { mock, hash } = await listed();
  mock.setPerceptualHash(resized, hash, 40);
  const copy = await upload(mock);
  expect(copy.content.perceptualHashQuality).toBe(40);
  expect(copy.classification.moderation.raw?.hashMatches).toEqual([]);
});

test("refuses a hash that isn't 64 hexadecimal characters, or a quality outside 0 to 100", () => {
  const mock = new MockCalmLensServerClient({
    apiKey: createMockApiKey([]),
    projectId: "proj_8fK2mQx7Lp4NvB3tRz9Y",
  });
  for (const [hash, quality] of [
    ["abc", 100],
    ["0".repeat(64), 101],
  ] as const) {
    const error = (() => {
      try {
        mock.setPerceptualHash(resized, hash, quality);
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toBeInstanceOf(CalmLensError);
    expect((error as CalmLensError).code).toBe(SDK_ERROR_CODES.INVALID_ARGUMENT);
  }
});
