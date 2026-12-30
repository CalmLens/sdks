import { constantTimeEqual, hmacSha256Hex, webhookBody } from "@calmlens/chat-kit";

/** How old a signed request may be, as Slack advises: older ones may be replays. */
const TOLERANCE_SECONDS = 5 * 60;

/** An event Slack delivers, in its envelope. */
export interface EventEnvelope {
  type: "event_callback";
  team_id: string;
  event_id: string;
  /** When it happened, in seconds since the Unix epoch. */
  event_time: number;
  event: { type: string; [key: string]: unknown };
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/**
 * Reads a request to the app's Events API URL. Returns the event to handle, after answering it
 * with 200, or the answer itself: a refusal of one Slack didn't sign, or the reply to the check
 * Slack makes when the URL is set.
 */
export const receiveEvent = async (
  request: Request,
  signingSecret: string,
  now = Date.now(),
): Promise<EventEnvelope | Response> => {
  const raw = await webhookBody(request);
  if (raw instanceof Response) return raw;
  const timestamp = request.headers.get("x-slack-request-timestamp") ?? "";
  const fresh =
    /^\d+$/.test(timestamp) && Math.abs(now / 1000 - Number(timestamp)) <= TOLERANCE_SECONDS;
  const expected = `v0=${hmacSha256Hex(signingSecret, Buffer.concat([Buffer.from(`v0:${timestamp}:`), raw]))}`;
  if (!fresh || !constantTimeEqual(request.headers.get("x-slack-signature") ?? "", expected)) {
    return json({ error: "invalid signature" }, 401);
  }
  let payload: { type?: string; challenge?: string };
  try {
    payload = JSON.parse(new TextDecoder().decode(raw)) as typeof payload;
  } catch {
    return json({ error: "invalid JSON" }, 400);
  }
  if (payload.type === "url_verification") return json({ challenge: payload.challenge });
  if (payload.type !== "event_callback") return json({});
  return payload as EventEnvelope;
};
