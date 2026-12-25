import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setEnvValues } from "../../src/cli/keys";
import { EXAMPLE_IDS } from "../../src/contract/Ids.js";
import { buildCli } from "./build";

const projectId = EXAMPLE_IDS.proj;
const keyId = EXAMPLE_IDS.key;
let cli: Awaited<ReturnType<typeof buildCli>>;
beforeAll(async () => {
  cli = await buildCli("node");
}, 60_000);
afterAll(() => cli.cleanup());

const setup = async ({ understands = true, deny = false } = {}) => {
  const root = await mkdtemp(join(tmpdir(), "calmlens-keys-"));
  const directory = join(root, "shop");
  const config = join(root, "config");
  await mkdir(directory);
  await mkdir(config);
  const requests: Record<string, string>[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const form = Object.fromEntries(new URLSearchParams(await request.text()));
      if (new URL(request.url).pathname === "/oauth/device/code") {
        requests.push(form);
        return Response.json({
          device_code: "device-1",
          user_code: "BCDF-GHJK",
          verification_uri: "https://calmlens.test/device",
          interval: 0,
          ...(understands && { key_request: true }),
        });
      }
      return deny
        ? Response.json({ error: "access_denied" }, { status: 400 })
        : Response.json({
            access_token: "clsk_new",
            project_id: projectId,
            key_id: keyId,
            key_name: "shop",
          });
    },
  });
  const run = async (args: string[], env: Record<string, string> = {}) => {
    const child = Bun.spawn([...cli.command, "keys", "create", "--no-browser", ...args], {
      cwd: directory,
      env: {
        PATH: Bun.env.PATH ?? "",
        CALMLENS_CONFIG_DIR: config,
        CALMLENS_BASE_URL: `${server.url}v1`,
        ...env,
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
  return {
    directory,
    config,
    requests,
    run,
    close: async () => {
      server.stop(true);
      await rm(root, { recursive: true, force: true });
    },
  };
};

test("env values replace the ones already set and leave everything else", () => {
  const values = { CALMLENS_API_KEY: "new$&", CALMLENS_PROJECT_ID: "proj" };
  expect(setEnvValues("", values)).toBe("CALMLENS_API_KEY=new$&\nCALMLENS_PROJECT_ID=proj\n");
  expect(
    setEnvValues(
      "# CALMLENS_API_KEY=example\nexport CALMLENS_API_KEY=old\nPORT=3000\nCALMLENS_API_KEY=older\nMY_CALMLENS_API_KEY=x",
      values,
    ),
  ).toBe(
    "# CALMLENS_API_KEY=example\nexport CALMLENS_API_KEY=new$&\nPORT=3000\nMY_CALMLENS_API_KEY=x\nCALMLENS_PROJECT_ID=proj\n",
  );
  expect(setEnvValues("PORT=3000\r\n", { A: "1" })).toBe("PORT=3000\r\nA=1\r\n");
});

test("saves an approved key to a private file without showing it", async () => {
  const project = await setup();
  try {
    const saved = await project.run(["--save-to", ".env.local"]);
    expect(saved.exitCode).toBe(0);
    // Named after the folder; with no login, the person chooses the project in the browser.
    expect(project.requests).toEqual([
      { client_id: "calmlens-cli", key_name: "shop", key_preset: "server-integration" },
    ]);
    const file = join(project.directory, ".env.local");
    expect(await Bun.file(file).text()).toBe(
      `CALMLENS_API_KEY=clsk_new\nCALMLENS_PROJECT_ID=${projectId}\n`,
    );
    if (process.platform !== "win32") expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(saved.stdout + saved.stderr).not.toContain("clsk_new");
  } finally {
    await project.close();
  }
}, 30_000);

test("--print gives only the key on stdout, for the project this folder is signed in to", async () => {
  const project = await setup();
  try {
    await Bun.write(join(project.directory, "calmlens.config.json"), '{"project":"Acme"}');
    await Bun.write(
      join(project.config, "credentials-acme.json"),
      JSON.stringify({
        apiKey: "login-key",
        projectId,
        apiUrl: "https://unused.test/v1",
        project: "Acme",
      }),
    );
    const printed = await project.run(["--print", "--preset", "deploy", "--name", "CI"]);
    expect(printed.stdout).toBe(`CALMLENS_API_KEY=clsk_new\nCALMLENS_PROJECT_ID=${projectId}\n`);
    expect(project.requests).toEqual([
      {
        client_id: "calmlens-cli",
        key_name: "CI",
        key_preset: "deploy",
        project_id: projectId,
      },
    ]);
    const json = await project.run(["--print", "--json"]);
    expect(JSON.parse(json.stdout)).toEqual({
      apiKey: "clsk_new",
      projectId,
      keyId,
      name: "shop",
    });
  } finally {
    await project.close();
  }
}, 30_000);

test("asks for nothing when the key has nowhere safe to go", async () => {
  const project = await setup();
  try {
    const refusals: [string[], Record<string, string>?][] = [
      [[]],
      [["--save-to", ".env", "--print"]],
      [["--save-to", "missing/.env"]],
      [["--print", "--preset", "full-access"]],
      [["--print"], { CI: "true" }],
    ];
    for (const [args, env] of refusals) expect((await project.run(args, env)).exitCode).toBe(1);

    const env = join(project.directory, ".env");
    await Bun.write(env, "CALMLENS_API_KEY=old\n");
    const replaces = await project.run(["--save-to", ".env"]);
    expect(replaces.exitCode).toBe(1);
    expect(replaces.stderr).toContain("already has a CALMLENS_API_KEY");
    expect(project.requests).toEqual([]);
    expect(await Bun.file(env).text()).toBe("CALMLENS_API_KEY=old\n");

    expect((await project.run(["--save-to", ".env", "--yes"])).exitCode).toBe(0);
    expect(await Bun.file(env).text()).toContain("CALMLENS_API_KEY=clsk_new");
  } finally {
    await project.close();
  }
}, 30_000);

test.skipIf(!Bun.which("git"))(
  "stops before saving to a file git would commit",
  async () => {
    const project = await setup();
    try {
      Bun.spawnSync(["git", "init", "--quiet"], { cwd: project.directory });
      const exposed = await project.run(["--save-to", ".env.local"]);
      expect(exposed.exitCode).toBe(1);
      expect(exposed.stderr).toContain("Git doesn't ignore .env.local");
      expect(project.requests).toEqual([]);
      await Bun.write(join(project.directory, ".gitignore"), ".env*\n");
      expect((await project.run(["--save-to", ".env.local"])).exitCode).toBe(0);
    } finally {
      await project.close();
    }
  },
  30_000,
);

test("saves nothing when declined, or when the server would sign in instead", async () => {
  for (const options of [{ deny: true }, { understands: false }]) {
    const project = await setup(options);
    try {
      const refused = await project.run(["--save-to", ".env.local"]);
      expect(refused.exitCode).toBe(1);
      expect(await Bun.file(join(project.directory, ".env.local")).exists()).toBe(false);
      // Nobody is asked to approve something the server misunderstood.
      expect(refused.stderr.includes("BCDF-GHJK")).toBe(Boolean(options.deny));
    } finally {
      await project.close();
    }
  }
}, 30_000);
