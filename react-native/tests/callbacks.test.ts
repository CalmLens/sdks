import { describe, expect, it } from "bun:test";
import { given, type ResolveCall, runCallback } from "../src/callbacks";

const run = async (callbacks: Parameters<typeof runCallback>[1], name = "onSend") => {
  const answers: Parameters<ResolveCall>[] = [];
  await runCallback(
    { requestId: "r1", name, payload: { text: "Hi" } },
    callbacks,
    async (...answer) => {
      answers.push(answer);
    },
  );
  return answers;
};

describe("a native view's call to an app callback", () => {
  it("passes the payload and answers with what the callback resolves to", async () => {
    const answers = await run({ onSend: async ({ text }: { text: string }) => ({ echoed: text }) });
    expect(answers).toEqual([["r1", '{"echoed":"Hi"}', false, null]]);
  });

  it("answers null when the callback resolves to nothing", async () => {
    expect(await run({ onSend: () => undefined })).toEqual([["r1", "null", false, null]]);
  });

  it("answers with the error's message, thrown or rejected", async () => {
    const refuse = () => {
      throw new Error("Sam has left");
    };
    expect(await run({ onSend: refuse })).toEqual([["r1", null, true, "Sam has left"]]);
    expect(await run({ onSend: async () => refuse() })).toEqual([
      ["r1", null, true, "Sam has left"],
    ]);
  });

  it("answers a failure without a message as one, for the view to use its own words", async () => {
    expect(await run({ onSend: () => Promise.reject("nope") })).toEqual([["r1", null, true, null]]);
  });

  it("names only the callbacks the app gave", () => {
    expect(given({ onSend: () => {}, onReport: undefined })).toEqual(["onSend"]);
  });
});
