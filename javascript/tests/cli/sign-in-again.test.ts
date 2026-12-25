import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXAMPLE_IDS } from "../../src/contract/Ids.js";
import { buildCli } from "./build";

// `calmlens apply` with a saved login that can't make every change: at a terminal it offers to
// sign in again and carries on; anywhere else it stops.

const projectId = EXAMPLE_IDS.proj;
let cli: Awaited<ReturnType<typeof buildCli>>;
beforeAll(async () => {
  cli = await buildCli("node");
}, 60_000);
afterAll(() => cli.cleanup());

/** A project whose uploaders only the `new-key` login may save, and a folder with an older login. */
const setup = async (issuedProjectId: string = projectId) => {
  const directory = await mkdtemp(join(tmpdir(), "calmlens-sign-in-again-"));
  const device: Record<string, string>[] = [];
  const revoked: string[] = [];
  const writes: { path: string; key: string | null }[] = [];
  let blocking = true;
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      const form = async () => Object.fromEntries(new URLSearchParams(await request.text()));
      if (pathname === "/oauth/device/code") {
        device.push(await form());
        return Response.json({
          device_code: "device-1",
          user_code: "BCDF-GHJK",
          verification_uri: "https://calmlens.test/device",
          interval: 0,
        });
      }
      if (pathname === "/oauth/token")
        return Response.json({
          access_token: "new-key",
          project_id: issuedProjectId,
          scope: "read write configure",
        });
      if (pathname === "/oauth/revoke") {
        revoked.push((await form()).token!);
        return new Response(null, { status: 200 });
      }
      const key = request.headers.get("x-api-key");
      if (pathname.endsWith("/settings")) {
        if (request.method !== "GET") {
          writes.push({ path: "settings", key });
          blocking = false;
        }
        return Response.json({
          projectId,
          revision: 1,
          settings: { blockUnmoderatedAssets: blocking },
        });
      }
      if (request.method !== "GET") {
        if (key !== "new-key")
          return Response.json(
            { code: "auth/permission-denied", message: "This request needs assets:share." },
            { status: 403 },
          );
        writes.push({ path: "uploaders", key });
        return Response.json({ uploaders: [] });
      }
      return Response.json({ items: [], hasMore: false, nextCursor: null });
    },
  });
  const credentials = join(directory, "credentials-acme.json");
  const old = { apiKey: "old-key", projectId, apiUrl: `${server.url}v1`, project: "Acme" };
  await Bun.write(credentials, JSON.stringify(old));
  const config = join(directory, "calmlens.config.json");
  await Bun.write(
    config,
    JSON.stringify({
      project: "Acme",
      settings: { blockUnmoderatedAssets: false },
      uploaders: { images: { name: "Images", visibility: "public" } },
    }),
  );
  return {
    device,
    revoked,
    writes,
    old,
    saved: () => Bun.file(credentials).json(),
    command: [...cli.command, "apply", "--no-browser", "--config", config],
    env: { PATH: Bun.env.PATH ?? "", TERM: "xterm", CALMLENS_CONFIG_DIR: directory },
    close: async () => {
      server.stop(true);
      await rm(directory, { recursive: true, force: true });
    },
  };
};

/** Runs the command in a real terminal, answering its question. */
const atTerminal = async (
  { command, env }: Awaited<ReturnType<typeof setup>>,
  answer: string,
  extra: Record<string, string> = {},
) => {
  let output = "";
  let answered = false;
  const decoder = new TextDecoder();
  const child = Bun.spawn(command, {
    env: { ...env, ...extra },
    terminal: {
      cols: 200,
      rows: 50,
      data(terminal, data) {
        output += decoder.decode(data, { stream: true });
        if (!answered && output.includes("[y/N]")) {
          answered = true;
          terminal.write(`${answer}\r`);
        }
      },
    },
  });
  const exitCode = await child.exited;
  child.terminal?.close();
  return { output: Bun.stripANSI(output), exitCode };
};

// Bun has no pseudo-terminal on Windows.
const terminalTest = test.skipIf(process.platform === "win32");

terminalTest(
  "at a terminal, apply signs in again and makes the rest of the changes",
  async () => {
    const project = await setup();
    try {
      const { output, exitCode } = await atTerminal(project, "y");
      expect(output).toContain("assets:share");
      expect(output).toContain("BCDF-GHJK");
      expect(output).toContain("Applied.");
      expect(exitCode).toBe(0);
      // Saved once each: what the old login managed isn't sent again.
      expect(project.writes).toEqual([
        { path: "settings", key: "old-key" },
        { path: "uploaders", key: "new-key" },
      ]);
      // The project exists, so the sign-in doesn't offer to create it.
      expect(project.device).toEqual([
        { client_id: expect.any(String), scope: "read write configure", account: "true" },
        { client_id: expect.any(String), scope: "read write configure" },
      ]);
      expect(await project.saved()).toEqual({
        ...project.old,
        apiKey: "new-key",
        scopes: ["read", "write", "configure"],
      });
      expect(project.revoked).toEqual(["old-key"]);
    } finally {
      await project.close();
    }
  },
  30_000,
);

terminalTest(
  "declining keeps the login and says how to finish",
  async () => {
    const project = await setup();
    try {
      const { output, exitCode } = await atTerminal(project, "n");
      expect(exitCode).toBe(1);
      expect(output).toContain("calmlens login");
      expect(project.device).toEqual([]);
      expect(await project.saved()).toEqual(project.old);
    } finally {
      await project.close();
    }
  },
  30_000,
);

terminalTest(
  "choosing another project changes nothing there and keeps the login",
  async () => {
    const project = await setup(`${projectId.slice(0, -1)}${projectId.endsWith("a") ? "b" : "a"}`);
    try {
      const { output, exitCode } = await atTerminal(project, "y");
      expect(exitCode).toBe(1);
      expect(output).toContain("Your login wasn't changed.");
      expect(project.writes).toEqual([{ path: "settings", key: "old-key" }]);
      expect(project.revoked).toEqual(["new-key"]);
      expect(await project.saved()).toEqual(project.old);
    } finally {
      await project.close();
    }
  },
  30_000,
);

terminalTest(
  "CI never asks, even with a terminal",
  async () => {
    const project = await setup();
    try {
      const { output, exitCode } = await atTerminal(project, "y", { CI: "true" });
      expect(exitCode).toBe(1);
      expect(output).not.toContain("[y/N]");
      expect(project.device).toEqual([]);
    } finally {
      await project.close();
    }
  },
  30_000,
);

test("without a terminal, apply stops instead of asking", async () => {
  const project = await setup();
  try {
    const child = Bun.spawn([...project.command, "--json"], {
      env: project.env,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    expect(exitCode).toBe(1);
    expect(JSON.parse(stdout).error.code).toBe("auth/permission-denied");
    expect(project.device).toEqual([]);
  } finally {
    await project.close();
  }
}, 30_000);
