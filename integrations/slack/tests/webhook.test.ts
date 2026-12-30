import { describe, expect, test } from "bun:test";
import { hmacSha256Hex } from "@calmlens/chat-kit";
import { receiveEvent } from "../src/webhook.ts";

const SECRET = "signing-secret";
const NOW = 1_700_000_000_000;

const signed = (payload: unknown, { secret = SECRET, at = NOW } = {}) => {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(at / 1000));
  return new Request("https://bot.example.com/slack/events", {
    method: "POST",
    headers: {
      "x-slack-request-timestamp": timestamp,
      "x-slack-signature": `v0=${hmacSha256Hex(secret, `v0:${timestamp}:${body}`)}`,
    },
    body,
  });
};

const statusOf = async (request: Request) => {
  const answer = await receiveEvent(request, SECRET, NOW);
  return answer instanceof Response ? answer.status : "event";
};

describe("Slack events", () => {
  const event = {
    type: "event_callback",
    team_id: "T1",
    event_id: "Ev1",
    event: { type: "message" },
  };

  test("accepts only fresh requests Slack signed", async () => {
    expect(await receiveEvent(signed(event), SECRET, NOW)).toEqual(event as never);
    // Text decoding strips a UTF-8 BOM. An unsigned prefix must still invalidate the signature.
    const original = signed(event);
    expect(
      await statusOf(
        new Request(original.url, {
          method: "POST",
          headers: original.headers,
          body: `\uFEFF${JSON.stringify(event)}`,
        }),
      ),
    ).toBe(401);
    expect(await statusOf(signed(event, { secret: "someone-else" }))).toBe(401);
    expect(await statusOf(signed(event, { at: NOW - 6 * 60_000 }))).toBe(401);
    expect(
      await statusOf(
        new Request("https://bot.example.com/slack/events", {
          method: "POST",
          body: JSON.stringify(event),
        }),
      ),
    ).toBe(401);
  });

  test("answers the check Slack makes of the URL", async () => {
    const answer = await receiveEvent(
      signed({ type: "url_verification", challenge: "abc" }),
      SECRET,
      NOW,
    );
    expect(await (answer as Response).json()).toEqual({ challenge: "abc" });
  });
});
