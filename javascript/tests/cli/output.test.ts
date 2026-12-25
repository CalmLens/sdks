import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COMPLETION_SHELLS, completionScript } from "../../src/cli/completion";
import { formatPlan } from "../../src/cli/configuration";
import { CLI_COMMANDS, commandHelp } from "../../src/cli/help";
import { createStyle, usesColor } from "../../src/cli/style";
import { closest } from "../../src/cli/suggest";
import { EXAMPLE_IDS } from "../../src/contract/Ids.js";
import { buildCli } from "./build";

const ESCAPE = "\x1b[";
const projectId = EXAMPLE_IDS.proj;
let cli: Awaited<ReturnType<typeof buildCli>>;
let directory: string;
beforeAll(async () => {
  cli = await buildCli("node");
  directory = await mkdtemp(join(tmpdir(), "calmlens-output-test-"));
}, 60_000);
afterAll(async () => {
  await cli.cleanup();
  await rm(directory, { recursive: true, force: true });
});

const run = async (args: string[], env: Record<string, string> = {}) => {
  const child = Bun.spawn([...cli.command, ...args], {
    env: { PATH: Bun.env.PATH ?? "", CALMLENS_CONFIG_DIR: directory, ...env },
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

test("only a terminal gets colour, unless the environment says otherwise", () => {
  const terminal = { isTTY: true };
  expect(usesColor(terminal, { env: {} })).toBe(true);
  expect(usesColor({}, { env: {} })).toBe(false);
  expect(usesColor(terminal, { env: { TERM: "dumb" } })).toBe(false);
  expect(usesColor(terminal, { env: { NO_COLOR: "1" } })).toBe(false);
  // The convention: an empty NO_COLOR isn't set.
  expect(usesColor(terminal, { env: { NO_COLOR: "" } })).toBe(true);
  expect(usesColor({}, { env: { FORCE_COLOR: "1" } })).toBe(true);
  expect(usesColor(terminal, { env: { FORCE_COLOR: "0" } })).toBe(false);
  expect(usesColor({}, { env: { FORCE_COLOR: "1", NO_COLOR: "1" } })).toBe(false);
  expect(usesColor(terminal, { env: { FORCE_COLOR: "1" }, disabled: true })).toBe(false);
});

test("a plan's colours leave its text as it was", () => {
  const plan = {
    changes: [
      { kind: "uploader" as const, action: "create" as const, name: "avatars" },
      { kind: "lens" as const, action: "delete" as const, name: "card" },
    ],
    unchanged: 1,
  };
  const colored = formatPlan(plan, createStyle(true));
  expect(colored).toContain(`${ESCAPE}32m+`);
  expect(colored).toContain(`${ESCAPE}31m-`);
  expect(Bun.stripANSI(colored)).toBe(formatPlan(plan));
});

test("piped output is plain, FORCE_COLOR colours it and --no-color wins", async () => {
  expect((await run(["--help"])).stdout).not.toContain(ESCAPE);
  expect((await run(["--help"], { FORCE_COLOR: "1" })).stdout).toContain(ESCAPE);
  expect((await run(["--help", "--no-color"], { FORCE_COLOR: "1" })).stdout).not.toContain(ESCAPE);
  const failed = await run(["trigger", "nope", "--json"], {
    FORCE_COLOR: "1",
    CALMLENS_API_KEY: "offline-test",
    CALMLENS_PROJECT_ID: projectId,
  });
  expect(failed.stderr).toContain(ESCAPE);
  expect(failed.stdout).not.toContain(ESCAPE);
  expect(JSON.parse(failed.stdout).ok).toBe(false);
}, 30_000);

test("mistyped commands and options name the likely one", async () => {
  expect(closest("aply", CLI_COMMANDS)).toBe("apply");
  expect(closest("plna", CLI_COMMANDS)).toBe("plan");
  expect(closest("deploy-everything", CLI_COMMANDS)).toBeUndefined();
  const command = await run(["aply"]);
  expect(command.exitCode).toBe(1);
  // Said before asking for a login, which wouldn't help.
  expect(command.stderr).toContain('Did you mean "apply"?');
  expect(command.stderr).not.toContain("calmlens login");
  const option = await run(["plan", "--confg", "x.json"]);
  expect(option.exitCode).toBe(1);
  expect(option.stderr).toContain('Did you mean "--config"?');
}, 30_000);

test("an option the command would ignore is refused before anything is sent", async () => {
  const refused = await run(["apply", "--dry-run", "--json"]);
  expect(refused.exitCode).toBe(1);
  expect(JSON.parse(refused.stdout).error).toEqual({
    code: "cli/invalid-arguments",
    message: expect.stringContaining("calmlens plan"),
  });
}, 30_000);

test("every command has help, and completion scripts that their shells can read", async () => {
  for (const command of CLI_COMMANDS) expect(commandHelp(command)).toContain("Usage");
  for (const shell of COMPLETION_SHELLS) {
    const script = completionScript(shell);
    for (const command of CLI_COMMANDS) expect(script).toContain(command);
    if (!Bun.which(shell)) continue;
    const file = join(directory, `completion.${shell}`);
    await Bun.write(file, script);
    const checked = Bun.spawnSync([shell, "-n", file]);
    expect(checked.stderr.toString()).toBe("");
    expect(checked.exitCode).toBe(0);
  }
  if (Bun.which("bash")) {
    const completed = Bun.spawnSync([
      "bash",
      "-c",
      `${completionScript("bash")}\nCOMP_WORDS=(calmlens apply --pru); COMP_CWORD=2; _calmlens; echo "\${COMPREPLY[*]}"`,
    ]);
    expect(completed.stdout.toString()).toBe("--prune\n");
  }
  expect((await run(["completion", "tcsh"])).exitCode).toBe(1);
}, 30_000);

test("whoami shows the project and where to copy the server's values, never the key", async () => {
  let status = 200;
  const server = Bun.serve({
    port: 0,
    fetch: () =>
      status === 200
        ? Response.json({ items: [], hasMore: false, nextCursor: null, excludedTypes: [] })
        : Response.json({ code: "auth/unauthenticated", message: "Invalid API key" }, { status }),
  });
  const env = {
    CALMLENS_API_KEY: "offline-secret",
    CALMLENS_PROJECT_ID: projectId,
    CALMLENS_BASE_URL: `${server.url}v1`,
  };
  try {
    const shown = await run(["whoami"], env);
    expect(shown.exitCode).toBe(0);
    expect(shown.stdout).toContain(projectId);
    expect(shown.stdout).not.toContain("offline-secret");
    const json = await run(["whoami", "--json"], env);
    expect(JSON.parse(json.stdout)).toEqual({
      account: null,
      projectId,
      keySource: "CALMLENS_API_KEY",
      profile: null,
      apiUrl: env.CALMLENS_BASE_URL,
      apiKeysUrl: `https://calmlens.com/portal/${projectId}/api-keys`,
      webhooksUrl: `https://calmlens.com/portal/${projectId}/connectors`,
    });
    status = 401;
    expect((await run(["whoami"], env)).exitCode).toBe(1);
  } finally {
    server.stop(true);
  }
}, 30_000);

test("an apply refused partway says what was saved and what the login lacks", async () => {
  const settings = { projectId, revision: 1, settings: { blockUnmoderatedAssets: true } };
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname.endsWith("/settings")) return Response.json(settings);
      if (request.method !== "GET")
        return Response.json(
          { code: "auth/permission-denied", message: "This request needs assets:share." },
          { status: 403 },
        );
      return Response.json({ items: [], hasMore: false, nextCursor: null });
    },
  });
  try {
    const file = join(directory, "calmlens.config.json");
    await Bun.write(
      file,
      JSON.stringify({
        settings: { blockUnmoderatedAssets: false },
        uploaders: { images: { name: "Images", visibility: "public" } },
      }),
    );
    const login = async (scopes?: string[]) => {
      await Bun.write(
        join(directory, "credentials.json"),
        JSON.stringify({ apiKey: "offline-test", projectId, apiUrl: `${server.url}v1`, scopes }),
      );
      return run(["apply", "--config", file]);
    };
    const old = await login();
    expect(old.exitCode).toBe(1);
    expect(old.stdout).toContain("Saved the project settings.");
    expect(old.stdout).not.toContain("Applied.");
    expect(old.stderr).toContain("were saved");
    expect(old.stderr).toContain("Run `calmlens login`");
    // Signing in the same way again wouldn't help a login that already has the scope.
    const configured = await login(["read", "write", "configure"]);
    expect(configured.stderr).not.toContain("Run `calmlens login`");
    expect(configured.stderr).toContain("Configurator role");
  } finally {
    server.stop(true);
  }
}, 30_000);
