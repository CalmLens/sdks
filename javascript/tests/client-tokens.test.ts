import { describe, expect, it } from "bun:test";
import { decodeClientToken, verifyClientTokenSignature } from "../src/contract/ClientToken.js";
import { sha256Hex } from "../src/contract/CryptoUtils.js";
import { CalmLensServerClient } from "../src/server";
import { MockCalmLensServerClient } from "../src/testing";

const UPLOADER_ID = "upl_4Lk8Qw2Xm9Rt5Vb3Nc7P";
const API_KEY = "clsk_use_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHabcdef";

describe("clientTokens.sign", () => {
  it("refuses uploader options", () => {
    expect(
      () =>
        new CalmLensServerClient({
          uploaderId: UPLOADER_ID,
          token: "clct_token",
        } as never),
    ).toThrow(expect.objectContaining({ code: "sdk/invalid-config" }));
  });

  it("signs a token the backend can verify against the key's stored hash", async () => {
    const client = new CalmLensServerClient({ apiKey: API_KEY, projectId: "project-1" });
    const before = Date.now();
    const { token, expiresAt } = await client.clientTokens.sign({
      upload: {
        uploaderId: UPLOADER_ID,
        externalId: "post-42",
      },
      expiresIn: 120,
    });

    const decoded = decodeClientToken(token);
    expect(decoded?.claims).toMatchObject({
      v: 1,
      p: "project-1",
      k: "clsk_use_abcd",
      e: expiresAt,
      u: {
        u: UPLOADER_ID,
        x: "post-42",
      },
    });
    expect(expiresAt - before).toBeGreaterThanOrEqual(120_000);
    expect(expiresAt - before).toBeLessThan(121_000);
    const keyHash = await sha256Hex(API_KEY);
    expect(await verifyClientTokenSignature(decoded!.body, decoded!.signature, keyHash)).toBe(true);
    expect(
      await verifyClientTokenSignature(decoded!.body, decoded!.signature, await sha256Hex("other")),
    ).toBe(false);
  });

  it("signs a page pass for one thread, and refuses a page that isn't an origin", async () => {
    const client = new CalmLensServerClient({ apiKey: API_KEY, projectId: "project-1" });
    const { token } = await client.clientTokens.sign({
      thread: { key: "wall", origin: "https://customer.example" },
    });
    expect(decodeClientToken(token)?.claims.t).toEqual({
      k: "wall",
      o: "https://customer.example",
    });
    for (const thread of [
      { key: "", origin: "https://customer.example" },
      { key: "wall", origin: "https://customer.example/party" },
      { key: "wall", origin: "customer.example" },
      { key: "wall" },
    ]) {
      await expect(
        (async () => client.clientTokens.sign({ thread } as never))(),
      ).rejects.toMatchObject({ code: "sdk/invalid-argument" });
    }
  });

  it("refuses to let a token change files it can't read", async () => {
    const client = new CalmLensServerClient({ apiKey: API_KEY, projectId: "project-1" });
    const refused = expect.objectContaining({ code: "sdk/invalid-argument" });
    for (const options of [
      { update: true },
      { delete: true },
      { upload: { uploaderId: UPLOADER_ID }, delete: true },
      { read: true, update: "yes" },
      { read: { includeUnavailable: 1 } },
    ]) {
      await expect((async () => client.clientTokens.sign(options as never))()).rejects.toEqual(
        refused,
      );
    }
    const { token } = await client.clientTokens.sign({ read: true, update: false, delete: false });
    expect(decodeClientToken(token)?.claims).not.toContainAnyKeys(["w", "d"]);
  });

  it("gives every single-use upload token its own nonce and omits it when reusable", async () => {
    const client = new CalmLensServerClient({ apiKey: API_KEY, projectId: "project-1" });
    const first = await client.clientTokens.sign({ upload: { uploaderId: UPLOADER_ID } });
    const second = await client.clientTokens.sign({ upload: { uploaderId: UPLOADER_ID } });
    expect(decodeClientToken(first.token)?.claims.u?.n).not.toBe(
      decodeClientToken(second.token)?.claims.u?.n,
    );

    const reusable = await client.clientTokens.sign({
      upload: { uploaderId: UPLOADER_ID, singleUse: false },
    });
    expect(decodeClientToken(reusable.token)?.claims.u?.n).toBeUndefined();
  });

  it("supports combined read, upload, and author capabilities", async () => {
    const client = new CalmLensServerClient({ apiKey: API_KEY, projectId: "project-1" });
    const { token } = await client.clientTokens.sign({
      read: { folderId: "fldr_7Nc4Wq2Lm8Xt5Rk9Bv3P", accept: "image/*" },
      upload: { uploaderId: UPLOADER_ID },
      author: {
        id: "user-7",
        name: "Ada",
        avatarUrl: "https://example.com/ada.png",
        email: "ada@example.com",
      },
    });
    expect(decodeClientToken(token)?.claims).toMatchObject({
      p: "project-1",
      r: { f: "fldr_7Nc4Wq2Lm8Xt5Rk9Bv3P", t: "image/*" },
      u: { u: UPLOADER_ID },
      a: { u: "user-7", n: "Ada", a: "https://example.com/ada.png", m: "ada@example.com" },
    });
  });

  it("signs the same verifiable tokens in the mock client, at the mock's time and without a request", async () => {
    const mock = new MockCalmLensServerClient({
      apiKey: API_KEY,
      projectId: "project-1",
      mockOptions: { now: () => 1_700_000_000_000 },
    });
    const { token, expiresAt } = await mock.clientTokens.sign({
      upload: { uploaderId: UPLOADER_ID },
      expiresIn: 60,
    });
    const decoded = decodeClientToken(token)!;
    expect(
      await verifyClientTokenSignature(decoded.body, decoded.signature, await sha256Hex(API_KEY)),
    ).toBe(true);
    expect(expiresAt).toBe(1_700_000_060_000);
    expect(decoded.claims.u?.n).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(mock.calls).toEqual([]);
  });
});
