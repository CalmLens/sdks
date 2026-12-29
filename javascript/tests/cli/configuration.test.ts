import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyConfiguration,
  ConfigurationError,
  type ConfigurationFile,
  formatPlan,
  parseConfiguration,
  planConfiguration,
  readConfigurationState,
} from "../../src/cli/configuration";
import { EXAMPLE_IDS } from "../../src/contract/Ids.js";
import { CalmLensError } from "../../src/server";
import { createMockApiKey, MockCalmLensServerClient } from "../../src/testing";

const newClient = async () => {
  const client = new MockCalmLensServerClient({
    apiKey: createMockApiKey(),
    projectId: EXAMPLE_IDS.proj,
  });
  return { client };
};

const configFor = (): ConfigurationFile => ({
  policies: { "Kids section": { presetId: "children-platform" } },
  policy: "Kids section",
  uploaders: {
    avatars: {
      name: "Avatars",
      allowedContentTypes: ["image/*"],
      policy: "Kids section",
    },
    feedback: { name: "Feedback", access: "anyone", dailyUploadLimit: 20 },
  },
  lenses: { card: { name: "Card", transform: { width: 640, format: "webp" } } },
  metadataFields: {
    userId: { title: "User", type: "string", icon: "user", color: "#2563eb" },
  },
  settings: { blockUnmoderatedAssets: false },
});

const apply = async (client: MockCalmLensServerClient, file: ConfigurationFile, prune = false) => {
  const state = await readConfigurationState(client, file);
  const plan = planConfiguration(file, state, { prune });
  await applyConfiguration(client, file, state, plan);
  return plan;
};

test("a file names its project with text CalmLens accepts as a name", () => {
  expect(parseConfiguration('{"project":" Acme "}').project).toBe("Acme");
  for (const project of [1, "", "  ", "a".repeat(101)])
    expect(() => parseConfiguration(JSON.stringify({ project }))).toThrow(ConfigurationError);
});

test("apply makes what the file lists, then plan finds nothing to change", async () => {
  const { client } = await newClient();
  const config = configFor();
  const first = planConfiguration(config, await readConfigurationState(client, config));
  expect(first.changes.map(({ kind, action, name }) => `${action} ${kind} ${name}`)).toEqual([
    "create policy Kids section",
    "update assignment Kids section",
    "create metadataField userId",
    "update settings settings",
    "create lens card",
    "create uploader avatars",
    "create uploader feedback",
  ]);

  await apply(client, config);

  const kids = (await client.policies.retrieveAssigned()).id;
  expect((await client.policies.retrieveAssigned()).name).toBe("Kids section");
  const presets = (await client.uploaders.list()).items;
  expect(presets.map(({ key, policyId }) => [key, policyId])).toEqual([
    ["avatars", kids],
    ["feedback", null],
  ]);
  expect((await client.lenses.list()).items.map(({ identifier }) => identifier)).toEqual(["card"]);
  expect((await client.metadataFields.list()).fields.map(({ id }) => id)).toEqual(["userId"]);
  expect((await client.projects.retrieveSettings()).settings.blockUnmoderatedAssets).toBe(false);

  const again = planConfiguration(config, await readConfigurationState(client, config));
  expect(again.changes).toEqual([]);
  expect(again.unchanged).toBe(7);
});

test("a changed file updates only what differs, and prune deletes only when asked", async () => {
  const { client } = await newClient();
  const config = configFor();
  await apply(client, config);
  const changed: ConfigurationFile = {
    ...config,
    uploaders: { avatars: { ...config.uploaders!.avatars!, name: "Profile pictures" } },
    lenses: {},
  };

  const kept = await apply(client, changed);
  expect(
    kept.changes.map(({ action, kind, name, fields }) => [action, kind, name, fields]),
  ).toEqual([["update", "uploader", "avatars", ["name"]]]);
  expect((await client.uploaders.list()).items.map(({ key }) => key)).toEqual([
    "avatars",
    "feedback",
  ]);
  expect((await client.uploaders.list()).items[0]).toMatchObject({
    name: "Profile pictures",
    revision: 2,
  });

  await apply(client, changed, true);
  expect((await client.uploaders.list()).items.map(({ key }) => key)).toEqual(["avatars"]);
  expect((await client.lenses.list()).items).toEqual([]);
  // Policies are never pruned: other projects may use them.
  expect((await client.policies.list()).items.map(({ name }) => name)).toContain("Kids section");
});

test("a lens's renderOnUpload is applied when the file sets it and otherwise left alone", async () => {
  const { client } = await newClient();
  const withLens = (lens: { renderOnUpload?: boolean }): ConfigurationFile => ({
    lenses: { card: { name: "Card", ...lens } },
  });
  await apply(client, withLens({ renderOnUpload: true }));
  expect((await client.lenses.list()).items[0]?.renderOnUpload).toBe(true);
  expect((await apply(client, withLens({}))).changes).toEqual([]);
  expect(
    (await apply(client, withLens({ renderOnUpload: false }))).changes.map(({ fields }) => fields),
  ).toEqual([["renderOnUpload"]]);
  expect((await client.lenses.list()).items[0]?.renderOnUpload).toBe(false);
});

test("a type's own settings are applied, compared and rejected by name", async () => {
  const { client } = await newClient();
  const withLimit = (maxSizeInBytes: number): ConfigurationFile => ({
    uploaders: { files: { name: "Files", byType: { video: { maxSizeInBytes } } } },
  });
  await apply(client, withLimit(1024));
  expect((await client.uploaders.list()).items[0]?.byType).toEqual({
    video: { maxSizeInBytes: 1024 },
  });
  expect((await apply(client, withLimit(1024))).changes).toEqual([]);
  expect((await apply(client, withLimit(2048))).changes.map(({ fields }) => fields)).toEqual([
    ["byType"],
  ]);
  for (const byType of [{ movie: { maxSizeInBytes: 1 } }, { video: { maxSize: 1 } }])
    expect(() =>
      parseConfiguration(JSON.stringify({ uploaders: { files: { name: "Files", byType } } })),
    ).toThrow(ConfigurationError);
});

test("prune treats a stored avatar lens and customer uploaders like any other configuration", async () => {
  const { client } = await newClient();
  const config = configFor();
  await apply(client, config);
  const pruning: ConfigurationFile = { uploaders: {}, lenses: {} };
  const state = await readConfigurationState(client, pruning);
  // A stored lens from a site created before avatar became a built-in.
  state.lenses.unshift({ ...state.lenses[0]!, id: "lens_existingAvatar", identifier: "avatar" });

  expect(
    planConfiguration(pruning, state, { prune: true }).changes.map(
      ({ action, kind, name }) => `${action} ${kind} ${name}`,
    ),
  ).toEqual([
    "delete lens avatar",
    "delete lens card",
    "delete uploader avatars",
    "delete uploader feedback",
  ]);
});

test("apply refuses a change made after the project was read", async () => {
  const { client } = await newClient();
  await apply(client, configFor());
  const changed: ConfigurationFile = {
    uploaders: { avatars: { name: "From the file" } },
    settings: { blockUnmoderatedAssets: true },
  };
  const state = await readConfigurationState(client, changed);
  const plan = planConfiguration(changed, state);
  // Someone saves in the meantime.
  await client.uploaders.ensure({
    uploaders: [{ key: "avatars", name: "From the portal" }],
  });

  const error = await applyConfiguration(client, changed, state, plan).catch((caught) => caught);
  expect(error).toBeInstanceOf(CalmLensError);
  expect((error as CalmLensError).code).toBe("uploader/revision-conflict");
  expect((await client.uploaders.list()).items[0]?.name).toBe("From the portal");
});

test("the file must name known sections and policies", async () => {
  expect(() => parseConfiguration('{"presets": {}}')).toThrow(ConfigurationError);
  expect(() => parseConfiguration("[]")).toThrow(ConfigurationError);
  expect(() => parseConfiguration('{"policies": {"Empty": {}}}')).toThrow(ConfigurationError);
  const file = {
    uploaders: { avatars: { name: "A", policy: "Missing" } },
  };
  const state = await readConfigurationState((await newClient()).client, file);
  expect(() => planConfiguration(file, state)).toThrow(ConfigurationError);
});

test("plan refuses a lens identifier the CDN can't name, saying which lens", () => {
  expect(() =>
    parseConfiguration(
      '{"lenses": {"product-card": {"name": "Card"}, "padded_square": {"name": "Pad"}}}',
    ),
  ).toThrow(/"padded_square".*"padded-square"/);
});

test("parseConfiguration rejects metadataFields missing required properties", () => {
  expect(() => parseConfiguration('{"metadataFields": {"sku": {"title": "SKU"}}}')).toThrow(
    ConfigurationError,
  );
  expect(() => parseConfiguration('{"metadataFields": {"sku": {"title": "SKU"}}}')).toThrow(
    /"sku".*"type"/,
  );
});

test("parseConfiguration and planConfiguration validate metadata field icon against allowed values", async () => {
  for (const icon of ["tag", "hash", "user", "folder", "layers", "photo", "link"] as const) {
    expect(() =>
      parseConfiguration(
        JSON.stringify({ metadataFields: { sku: { title: "SKU", type: "string", icon } } }),
      ),
    ).not.toThrow();
  }
  expect(() =>
    parseConfiguration(
      JSON.stringify({ metadataFields: { sku: { title: "SKU", type: "string", icon: "star" } } }),
    ),
  ).toThrow(ConfigurationError);

  const file = {
    metadataFields: {
      sku: { title: "SKU", type: "string" as const, icon: "star" as never },
    },
  };
  const state = await readConfigurationState((await newClient()).client, file);
  expect(() => planConfiguration(file, state)).toThrow(ConfigurationError);
});

test("parseConfiguration and planConfiguration reject unknown keys in uploaders, lenses, metadataFields, policies, and settings", async () => {
  expect(() =>
    parseConfiguration(
      JSON.stringify({
        uploaders: { avatars: { name: "Avatars", maxFileSizeBytes: 1024 } },
      }),
    ),
  ).toThrow(/uploader "avatars".*"maxFileSizeBytes"/);

  expect(() =>
    parseConfiguration(
      JSON.stringify({
        uploaders: {
          avatars: {
            name: "Avatars",
            processingOptions: { features: { ocr: { enabled: true, extra: 1 } } },
          },
        },
      }),
    ),
  ).toThrow(/processingOptions\.features\.ocr.*"extra"/);

  expect(() =>
    parseConfiguration(JSON.stringify({ lenses: { card: { name: "Card", width: 640 } } })),
  ).toThrow(/lens "card".*"width"/);

  expect(() =>
    parseConfiguration(
      JSON.stringify({
        metadataFields: { sku: { title: "SKU", type: "string", unknownProp: true } },
      }),
    ),
  ).toThrow(/metadata field "sku".*"unknownProp"/);

  expect(() =>
    parseConfiguration(
      JSON.stringify({ policies: { Rules: { presetId: "general-community", extra: true } } }),
    ),
  ).toThrow(/policy "Rules".*"extra"/);

  expect(() => parseConfiguration(JSON.stringify({ settings: { retentionDays: 30 } }))).toThrow(
    /settings.*"retentionDays"/,
  );

  expect(() =>
    parseConfiguration(JSON.stringify({ settings: { discussions: { unknownFlag: true } } })),
  ).toThrow(/settings\.discussions.*"unknownFlag"/);

  const file = {
    uploaders: { avatars: { name: "Avatars", maxFileSizeBytes: 1024 } as never },
  };
  const state = await readConfigurationState((await newClient()).client, file);
  expect(() => planConfiguration(file, state)).toThrow(/uploader "avatars".*"maxFileSizeBytes"/);
});

test("the CLI's plan prints the differences and changes nothing", async () => {
  const { buildCli } = await import("./build");
  const { command, cleanup } = await buildCli("node");
  const directory = await mkdtemp(join(tmpdir(), "calmlens-plan-test-"));
  const requests: string[] = [];
  const settings = {
    projectId: EXAMPLE_IDS.proj,
    revision: 1,
    settings: { blockUnmoderatedAssets: true },
  };
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      requests.push(`${request.method} ${pathname}`);
      if (pathname.endsWith("/settings")) return Response.json(settings);
      if (pathname.endsWith("/metadata-fields"))
        return Response.json({ projectId: EXAMPLE_IDS.proj, revision: 1, fields: [] });
      if (pathname.endsWith("/policy")) return Response.json({ id: "pol_1", name: "General" });
      return Response.json({ items: [], hasMore: false, nextCursor: null });
    },
  });
  try {
    const file = join(directory, "calmlens.config.json");
    await Bun.write(file, JSON.stringify({ settings: { blockUnmoderatedAssets: false } }));
    const process = Bun.spawn([...command, "plan", "--config", file], {
      env: {
        PATH: Bun.env.PATH ?? "",
        CALMLENS_API_KEY: "offline-test",
        CALMLENS_PROJECT_ID: EXAMPLE_IDS.proj,
        CALMLENS_BASE_URL: `${server.url}v1`,
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, exitCode] = await Promise.all([
      new Response(process.stdout).text(),
      process.exited,
    ]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("project settings (blockUnmoderatedAssets)");
    // A file listing only settings reads and changes nothing else, so a narrow key is enough.
    expect(requests).toEqual([`GET /v1/projects/${EXAMPLE_IDS.proj}/settings`]);

    // --json prints the plan as JSON on stdout; --detailed-exitcode exits 2 for changes.
    const detailed = Bun.spawn(
      [...command, "plan", "--config", file, "--json", "--detailed-exitcode"],
      {
        env: {
          PATH: Bun.env.PATH ?? "",
          CALMLENS_API_KEY: "offline-test",
          CALMLENS_PROJECT_ID: EXAMPLE_IDS.proj,
          CALMLENS_BASE_URL: `${server.url}v1`,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [json, text, detailedExit] = await Promise.all([
      new Response(detailed.stdout).text(),
      new Response(detailed.stderr).text(),
      detailed.exited,
    ]);
    expect(detailedExit).toBe(2);
    expect(JSON.parse(json)).toEqual({
      changes: [
        {
          kind: "settings",
          action: "update",
          name: "settings",
          fields: ["blockUnmoderatedAssets"],
        },
      ],
      unchanged: 0,
      applied: false,
    });
    expect(text).toContain("project settings (blockUnmoderatedAssets)");
  } finally {
    server.stop(true);
    await rm(directory, { recursive: true, force: true });
    await cleanup();
  }
}, 120_000);

test("formatPlan uses singular 'matches' for 1 unchanged item and 'match' otherwise", () => {
  expect(formatPlan({ changes: [], unchanged: 0 })).toBe(
    "No changes: 0 items already match the file.\n",
  );
  expect(formatPlan({ changes: [], unchanged: 1 })).toBe(
    "No changes: 1 item already matches the file.\n",
  );
  expect(formatPlan({ changes: [], unchanged: 2 })).toBe(
    "No changes: 2 items already match the file.\n",
  );
});
