import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chooseProject } from "../../src/cli/account";
import { EXAMPLE_IDS } from "../../src/contract/Ids.js";
import { createMockApiKey, MockCalmLensServerClient } from "../../src/testing";
import { buildCli } from "./build";

// `calmlens login` to an account: one key for every project the person can open, with each folder's
// configuration file saying which project its commands use.

let cli: Awaited<ReturnType<typeof buildCli>>;
beforeAll(async () => {
  cli = await buildCli("node");
}, 60_000);
afterAll(() => cli.cleanup());

const shop = { id: "proj_shop", name: "Shop", orgId: "org_1" };
const blog = { id: "proj_blog", name: "Blog", orgId: "org_1" };

const setup = async (projects = [shop, blog]) => {
  const root = await mkdtemp(join(tmpdir(), "calmlens-account-"));
  const config = join(root, "config");
  const folder = join(root, "folder");
  await mkdir(config);
  await mkdir(folder);
  const account = {
    email: "ada@example.com",
    scopes: ["read", "write", "configure"],
    expiresAt: null,
    projects: [...projects],
    organisations: [{ id: "org_1", name: "Ada's organisation" }],
  };
  const device: Record<string, string>[] = [];
  const revoked: string[] = [];
  const created: unknown[] = [];
  const calls: { method: string; path: string; key: string | null; project: string | null }[] = [];
  let issued = 0;
  const asset = await new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    projectId: EXAMPLE_IDS.proj,
  }).assets.classify({ name: "text", content: { plainText: "Hello", type: "text/plain" } });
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
          account: true,
        });
      }
      if (pathname === "/oauth/token")
        return Response.json({
          access_token: `account-key-${++issued}`,
          scope: account.scopes.join(" "),
          account: true,
        });
      if (pathname === "/oauth/revoke") {
        revoked.push((await form()).token!);
        return new Response(null, { status: 200 });
      }
      const key = request.headers.get("x-api-key");
      if (pathname === "/v1/account")
        return key?.startsWith("account-key")
          ? Response.json(account)
          : Response.json({ code: "auth/unauthenticated" }, { status: 401 });
      if (pathname === "/v1/account/projects") {
        const body = (await request.json()) as { name: string; orgId: string };
        created.push(body);
        const project = { id: "proj_new", ...body };
        account.projects.push(project);
        return Response.json(project, { status: 201 });
      }
      calls.push({
        method: request.method,
        path: pathname,
        key,
        project: request.headers.get("x-calmlens-project"),
      });
      if (key === "old-key" && request.method !== "GET")
        return Response.json({ code: "auth/permission-denied", message: "No." }, { status: 403 });
      if (request.method === "POST" && pathname.endsWith("/assets")) return Response.json(asset);
      return Response.json({ items: [], uploaders: [], hasMore: false, nextCursor: null });
    },
  });
  const apiUrl = `${server.url}v1`;
  const env = {
    PATH: Bun.env.PATH ?? "",
    TERM: "xterm",
    CALMLENS_CONFIG_DIR: config,
    CALMLENS_BASE_URL: apiUrl,
  };
  const run = async (args: string[], extra: Record<string, string> = {}) => {
    const child = Bun.spawn([...cli.command, ...args], {
      cwd: folder,
      env: { ...env, ...extra },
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
    account,
    device,
    revoked,
    created,
    calls,
    apiUrl,
    env,
    folder,
    run,
    file: (value: unknown) =>
      Bun.write(join(folder, "calmlens.config.json"), JSON.stringify(value)),
    credentials: (name = "credentials.json") => Bun.file(join(config, name)),
    close: async () => {
      server.stop(true);
      await rm(root, { recursive: true, force: true });
    },
  };
};

test("the folder's file chooses the project, by ID before name", () => {
  const twin = { ...blog, id: "proj_twin" };
  const projects = [shop, blog, twin];
  expect(chooseProject({ projects }, { project: "Shop" }, blog.id)).toEqual(shop);
  expect(chooseProject({ projects }, { project: "Blog", projectId: twin.id })).toEqual(twin);
  // Two of the name: choosing either could change the wrong one.
  expect(() => chooseProject({ projects }, { project: "Blog" })).toThrow(blog.id);
  expect(() => chooseProject({ projects }, { projectId: "proj_gone" })).toThrow("proj_gone");
  // A name that isn't there never falls back to another project.
  expect(chooseProject({ projects: [shop] }, { project: "New" }, shop.id)).toBeUndefined();
  expect(chooseProject({ projects }, {}, blog.id)).toEqual(blog);
  expect(chooseProject({ projects }, {})).toBeUndefined();
  expect(chooseProject({ projects: [shop] }, {})).toEqual(shop);
});

test("one sign-in works in each folder's own project", async () => {
  const person = await setup();
  try {
    expect((await person.run(["login", "--no-browser"])).exitCode).toBe(0);
    expect(person.device).toEqual([
      { client_id: "calmlens-cli", scope: "read write configure", account: "true" },
    ]);
    const saved = await person.credentials().json();
    expect(saved).toMatchObject({ apiKey: "account-key-1", account: true });
    expect(saved.projectId).toBeUndefined();

    // Nothing says which of two projects, so nothing is guessed.
    const unclear = await person.run(["trigger", "clean", "--json"]);
    expect(unclear.exitCode).toBe(1);
    expect(JSON.parse(unclear.stdout).error.code).toBe("cli/project-required");
    expect(person.calls).toEqual([]);
    const nowhere = JSON.parse((await person.run(["whoami", "--json"])).stdout);
    expect(nowhere).toMatchObject({ account: "ada@example.com", projectId: null });

    for (const { id, name } of [shop, blog]) {
      await person.file({ project: name });
      const { stdout } = await person.run(["whoami", "--json"]);
      expect(JSON.parse(stdout)).toMatchObject({ projectId: id, keySource: "login" });
      expect(await person.run(["trigger", "clean"])).toMatchObject({ exitCode: 0, stderr: "" });
      expect(person.calls.at(-1)).toMatchObject({
        path: `/v1/projects/${id}/assets`,
        key: "account-key-1",
      });
    }
    await person.run(["trigger", "clean", "--project-id", shop.id]);
    expect(person.calls.at(-1)?.path).toBe(`/v1/projects/${shop.id}/assets`);

    const listed = JSON.parse((await person.run(["projects", "--json"])).stdout);
    expect(listed).toEqual({ projects: [shop, blog], currentProjectId: blog.id });

    // Policies name the project in a header, as their paths don't.
    await person.file({ project: "Shop", policies: { Strict: { presetId: "strict" } } });
    await person.run(["plan"]);
    const policies = person.calls.filter(({ path }) => path === "/v1/policies");
    expect(policies.length).toBeGreaterThan(0);
    expect(policies.every(({ project }) => project === shop.id)).toBe(true);

    // Signing in again leaves no old key working.
    await person.run(["login", "--no-browser"]);
    expect(person.revoked).toEqual(["account-key-1"]);
  } finally {
    await person.close();
  }
}, 60_000);

test("login --project-id sets the login's own project, only if the account can open it", async () => {
  const person = await setup();
  try {
    const refused = await person.run(["login", "--no-browser", "--project-id", "proj_other"]);
    expect(refused.exitCode).toBe(1);
    expect(person.revoked).toEqual(["account-key-1"]);
    expect(await person.credentials().exists()).toBe(false);

    expect((await person.run(["login", "--no-browser", "--project-id", blog.id])).exitCode).toBe(0);
    const { stdout } = await person.run(["whoami", "--json"]);
    expect(JSON.parse(stdout).projectId).toBe(blog.id);
  } finally {
    await person.close();
  }
}, 30_000);

test("apply creates a missing project only when told to", async () => {
  const person = await setup();
  try {
    await person.run(["login", "--no-browser"]);
    await person.file({ project: "Forum", uploaders: {} });
    const planned = await person.run(["plan", "--json", "--detailed-exitcode"]);
    expect(planned.exitCode).toBe(2);
    expect(JSON.parse(planned.stdout).changes).toEqual([
      { kind: "project", action: "create", name: "Forum" },
    ]);
    const asked = await person.run(["apply", "--json"]);
    expect(asked.exitCode).toBe(1);
    expect(JSON.parse(asked.stdout).error.code).toBe("cli/needs-confirmation");
    expect(person.created).toEqual([]);

    expect((await person.run(["apply", "--yes"])).exitCode).toBe(0);
    expect(person.created).toEqual([{ name: "Forum", orgId: "org_1" }]);
    expect(person.calls.at(-1)?.path).toBe("/v1/projects/proj_new/uploaders");
    // It exists now, so it isn't made twice.
    expect((await person.run(["apply", "--yes"])).exitCode).toBe(0);
    expect(person.created).toHaveLength(1);
  } finally {
    await person.close();
  }
}, 30_000);

// Bun has no pseudo-terminal on Windows.
test.skipIf(process.platform === "win32")(
  "an account sign-in takes over from an older login, for the same project only",
  async () => {
    const person = await setup();
    try {
      await person.file({
        project: "Shop",
        uploaders: { images: { name: "Images", visibility: "private" } },
      });
      const old = () => person.credentials("credentials-shop.json");
      const applyWith = async (projectId: string) => {
        await Bun.write(
          old(),
          JSON.stringify({ apiKey: "old-key", projectId, apiUrl: person.apiUrl, project: "Shop" }),
        );
        let output = "";
        let answered = false;
        const child = Bun.spawn([...cli.command, "apply", "--no-browser"], {
          cwd: person.folder,
          env: person.env,
          terminal: {
            cols: 200,
            rows: 50,
            data(terminal, data) {
              output += new TextDecoder().decode(data);
              if (!answered && output.includes("[y/N]")) {
                answered = true;
                terminal.write("y\r");
              }
            },
          },
        });
        const exitCode = await child.exited;
        child.terminal?.close();
        return exitCode;
      };
      // Signed in as someone who can't open the login's project: the old login stays.
      expect(await applyWith("proj_elsewhere")).toBe(1);
      expect(person.revoked).toEqual(["account-key-1"]);
      expect(await old().exists()).toBe(true);
      expect(await person.credentials().exists()).toBe(false);

      expect(await applyWith(shop.id)).toBe(0);
      expect(person.calls.at(-1)).toMatchObject({
        path: `/v1/projects/${shop.id}/uploaders`,
        key: "account-key-2",
      });
      expect(person.revoked).toEqual(["account-key-1", "old-key"]);
      expect(await old().exists()).toBe(false);
      expect(await person.credentials().json()).toMatchObject({ account: true });
    } finally {
      await person.close();
    }
  },
  30_000,
);
