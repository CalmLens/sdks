import { createHmac } from "node:crypto";
import { createMockApiKey, MockCalmLensServerClient } from "calmlens/testing";

/** A mock CalmLens that blocks content containing "blocked" and leaves "pending" undecided. */
export const mockCalmLens = () =>
  new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    mockOptions: {
      moderate: ({ content }) => {
        const text = content.text ?? new TextDecoder().decode(content.bytes ?? new Uint8Array());
        return text.includes("blocked")
          ? "blocked"
          : text.includes("pending")
            ? "pending"
            : "allowed";
      },
    },
  });

/** The plugin's record store, in memory. */
export class MemoryStore {
  records = new Map();
  assets = new Map();
  async get(item) {
    return this.records.get(item) ?? null;
  }
  async set(item, record) {
    this.records.set(item, record);
    for (const { assetId } of Object.values(record.parts)) this.assets.set(assetId, item);
  }
  async move(from, to) {
    await this.set(to, this.records.get(from));
    this.records.delete(from);
  }
  async itemOf(assetId) {
    return this.assets.get(assetId) ?? null;
  }
}

/** A board that records what it was asked to hold and release. */
export const recordingBoard = () => {
  const actions = [];
  return {
    actions,
    hold: async (item) => void actions.push(["hold", item]),
    release: async (item) => void actions.push(["release", item]),
  };
};

/** Headers CalmLens signs a webhook delivery with. */
export const signedHeaders = (body, secret, now = Date.now()) => {
  const timestamp = String(Math.floor(now / 1000));
  const signature = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return { "x-calmlens-signature": `v1=${signature}`, "x-calmlens-timestamp": timestamp };
};

export const statusEvent = (type, assetId, facts = []) =>
  JSON.stringify({
    id: "evt_1",
    projectId: "project-1",
    type,
    createdAt: 1,
    resource: { kind: "asset", id: assetId, sequence: 3 },
    facts,
  });
