import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";

const CLI = join(import.meta.dir, "../../src/cli/index.ts");

// A stub API whose health check reports a different server total each time.
const totals = [1, 3, 2];
const received: { path: string; apiKey: string | null }[] = [];
const server = Bun.serve({
  port: 0,
  fetch(request) {
    received.push({
      path: new URL(request.url).pathname,
      apiKey: request.headers.get("x-api-key"),
    });
    if (new URL(request.url).pathname.startsWith("/broken/")) {
      return new Response("Unavailable", { status: 503 });
    }
    const total = totals[(received.length - 1) % totals.length];
    return new Response("OK", {
      headers: { "server-timing": `total;dur=${total};desc="1", db;dur=0.5` },
    });
  },
});
afterAll(() => server.stop(true));

const run = async (args: string[]) => {
  const child = Bun.spawn([process.execPath, CLI, ...args], {
    // No key, project or login: ping needs none.
    env: {
      ...Object.fromEntries(
        Object.entries(Bun.env).filter(([key]) => !key.startsWith("CALMLENS_")),
      ),
      HOME: "/nonexistent-calmlens-home",
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
};

test("ping times health checks without a key and reports round trips and the server's total", async () => {
  received.length = 0;
  const { stdout, exitCode } = await run([
    "ping",
    "--count",
    "3",
    "--json",
    "--api-url",
    `${server.url}v1/`,
  ]);
  expect(exitCode).toBe(0);
  const result = JSON.parse(stdout);
  expect(received).toEqual(
    Array.from({ length: 3 }, () => ({ path: "/v1/health-check", apiKey: null })),
  );
  expect(result.url).toBe(`${server.url}v1/health-check`);
  expect(result.serverTotal).toEqual({ minMs: 1, medianMs: 2, maxMs: 3 });
  expect(result.attempts.map((attempt: { serverTiming: unknown }) => attempt.serverTiming)).toEqual(
    totals.map((totalMs) => ({ totalMs, phases: { db: 0.5 }, cold: false })),
  );
  const trips = result.attempts.map((attempt: { roundTripMs: number }) => attempt.roundTripMs);
  expect(result.roundTrip).toEqual({
    minMs: Math.min(...trips),
    medianMs: [...trips].sort((a, b) => a - b)[1],
    maxMs: Math.max(...trips),
  });
  result.attempts.forEach(
    (attempt: { roundTripMs: number; clientOverheadMs: number }, index: number) => {
      expect(attempt.clientOverheadMs).toBeCloseTo(
        Math.max(0, attempt.roundTripMs - totals[index]!),
        1,
      );
    },
  );
});

test("ping prints a line per round trip, then the summary", async () => {
  const { stdout, exitCode } = await run(["ping", "--count", "2", "--api-url", `${server.url}v1`]);
  expect(exitCode).toBe(0);
  expect(stdout).toContain(`${server.url}v1/health-check`);
  expect(stdout.split("\n").filter((line) => /^ {2}[12] {2}/.test(line))).toHaveLength(2);
});

test("ping fails when the health check fails", async () => {
  const { exitCode, stderr } = await run([
    "ping",
    "--count",
    "2",
    "--api-url",
    `${server.url}broken/v1`,
  ]);
  expect(exitCode).toBe(1);
  expect(stderr).toContain("503");
});

test("ping refuses a count it can't use", async () => {
  expect((await run(["ping", "--count", "0", "--api-url", `${server.url}v1`])).exitCode).toBe(1);
});
