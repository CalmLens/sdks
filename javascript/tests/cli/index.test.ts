import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "../../package.json";
import { CLI_COMMANDS } from "../../src/cli/help";
import { EXAMPLE_IDS } from "../../src/contract/Ids.js";
import { createMockApiKey, detectTestTrigger, MockCalmLensServerClient } from "../../src/testing";
import { buildCli } from "./build";

// Both builds: the npm entry under Node.js, and the standalone executable.
for (const kind of ["node", "binary"] as const) {
  test(`the ${kind} build supports help, version, environment files and real HTTP uploads`, async () => {
    const { command, cleanup } = await buildCli(kind);
    const run = async (args: string[]) => {
      const process = Bun.spawn([...command, ...args], {
        env: Object.fromEntries(
          Object.entries(Bun.env).filter(([key]) => !key.startsWith("CALMLENS_")),
        ),
        stdout: "pipe",
        stderr: "pipe",
      });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(process.stdout).text(),
        new Response(process.stderr).text(),
        process.exited,
      ]);
      return { stdout, stderr, exitCode };
    };
    expect(await run(["--version"])).toEqual({ stdout: `${version}\n`, stderr: "", exitCode: 0 });
    const globalHelp = await run(["--help"]);
    expect(globalHelp.stdout).toContain("Forward your project's events");
    // Each command has its own help, the same through `--help` and `help <command>`.
    for (const name of CLI_COMMANDS) {
      const viaFlag = await run([name, "--help"]);
      expect(viaFlag.exitCode).toBe(0);
      expect(viaFlag.stdout).not.toBe(globalHelp.stdout);
      expect(await run(["help", name])).toEqual(viaFlag);
    }
    // A command's help lists its own options, not another command's.
    const listenHelp = (await run(["listen", "--help"])).stdout;
    expect(listenHelp).toContain("--forward-to");
    expect(listenHelp).not.toContain("--detailed-exitcode");
    const planHelp = (await run(["help", "plan"])).stdout;
    expect(planHelp).toContain("--detailed-exitcode");
    expect(planHelp).not.toContain("--forward-to");
    const commentsHelp = (await run(["comments", "--help"])).stdout;
    expect(commentsHelp).toContain("--namespace");
    const mediaHelp = (await run(["media", "--help"])).stdout;
    expect(mediaHelp).toContain("--visibility");
    expect(mediaHelp).toContain("--dry-run");
    expect((await run(["help", "unknown"])).exitCode).toBe(1);
    const directory = await mkdtemp(join(tmpdir(), "calmlens-cli-test-"));
    const projectId = EXAMPLE_IDS.proj;
    const mock = new MockCalmLensServerClient({ apiKey: createMockApiKey(), projectId });
    const asset = await mock.assets.classify({
      name: "text",
      content: { plainText: "Hello", type: "text/plain" },
    });
    let received:
      | { path: string; upload: string | null; body: unknown; key: string | null }
      | undefined;
    const server = Bun.serve({
      port: 0,
      async fetch(request) {
        received = {
          path: new URL(request.url).pathname,
          upload: request.headers.get("x-calmlens-upload"),
          body: await request.json(),
          key: request.headers.get("x-api-key"),
        };
        return Response.json(asset);
      },
    });
    try {
      const envFile = join(directory, ".env");
      await Bun.write(
        envFile,
        `CALMLENS_API_KEY=offline-test\nCALMLENS_PROJECT_ID=${projectId}\nCALMLENS_BASE_URL=${server.url}v1\n`,
      );
      const file = join(directory, "disqus.xml");
      const args = [
        "comments",
        "import",
        "--from",
        "disqus",
        file,
        "--env-file",
        envFile,
        "--json",
      ];
      const post =
        '<post dsq:id="p"><createdAt>2026-01-10T12:00:00Z</createdAt><thread>t</thread></post>';
      const thread = '<thread dsq:id="t"><id>article</id></thread>';
      await Bun.write(file, `<disqus>${thread}${post}</disqus>`);
      const skipped = await run(args);
      expect(skipped.exitCode).toBe(0);
      expect(JSON.parse(skipped.stdout)).toMatchObject({
        read: 0,
        leftOut: 1,
        imported: 0,
        warnings: [expect.stringContaining("dsq:id")],
      });
      const allSkipped = await run([...args, "--strict"]);
      expect(allSkipped.exitCode).toBe(1);
      expect(JSON.parse(allSkipped.stdout).error.code).toBe("cli/comments-left-out");
      const valid = post
        .replace('dsq:id="p"', 'dsq:id="q"')
        .replace("<thread>t</thread>", '<thread dsq:id="t"/>');
      await Bun.write(file, `<disqus>${thread}${post}${valid}</disqus>`);
      const strict = await run([...args, "--strict"]);
      expect(strict.exitCode).toBe(1);
      expect(JSON.parse(strict.stdout).error.code).toBe("cli/comments-left-out");
      await Bun.write(file, "<disqus/>");
      const empty = await run([...args, "--strict"]);
      expect(empty.exitCode).toBe(0);
      expect(JSON.parse(empty.stdout)).toMatchObject({ read: 0, leftOut: 0, warnings: [] });
      expect(received).toBeUndefined();
      // Exercise the runtime's environment-file loader as well as the SDK transport.
      const result = await run(["trigger", "clean", "--env-file", envFile]);
      expect(result.stderr).toBe("");
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain(asset.id);
      expect(result.stdout).toContain(asset.classification.moderation.decision);
      expect(received).toEqual({
        path: `/v1/projects/${projectId}/assets`,
        // Text goes as a JSON body, never as raw bytes with its fields in the URL.
        upload: null,
        body: {
          name: expect.any(String),
          content: { plainText: "Hello from the CalmLens CLI", type: "text/plain" },
        },
        key: "offline-test",
      });
      const invalid = await run([
        "trigger",
        "unknown",
        "--api-key",
        "offline-test",
        "--project-id",
        projectId,
      ]);
      expect(invalid.exitCode).toBe(1);
      expect(invalid.stderr).toContain("Unknown trigger");

      const credentials = ["--api-key", "offline-test", "--project-id", projectId];
      // Test codes carry the project's secret key, never its ID.
      const missingKey = await run(["trigger", "hate", ...credentials]);
      expect(missingKey.exitCode).toBe(1);
      expect(missingKey.stderr).toContain("--test-key");
      expect(missingKey.stderr).toContain("CALMLENS_TEST_INPUT_KEY");
      const badKey = await run(["trigger", "hate", "--test-key", projectId, ...credentials]);
      expect(badKey.exitCode).toBe(1);
      expect(badKey.stderr).toContain(projectId);

      received = undefined;
      const keyed = await run([
        "trigger",
        "hate",
        "--test-key",
        "5e1f0c2a5e1f0c2a5e1f0c2a5e1f0c2a",
        "--env-file",
        envFile,
      ]);
      expect(keyed.exitCode).toBe(0);
      // `received` is set by the server callback, which TypeScript can't see.
      const keyedBody =
        (received as { body: { content?: { plainText?: string } } } | undefined)?.body.content
          ?.plainText ?? "";
      // The upload is a test input for this key only.
      expect(await detectTestTrigger(keyedBody, "5e1f0c2a5e1f0c2a5e1f0c2a5e1f0c2a")).toEqual({
        instances: [{ category: "hate", qualifiers: [] }],
      });
      expect(await detectTestTrigger(keyedBody, projectId.slice(-8))).toBeUndefined();

      // --json writes valid { ok: false, error: { code, message } } JSON to stdout on CLI failures.
      const jsonCliFail = await run(["trigger", "unknown", "--json", ...credentials]);
      expect(jsonCliFail.exitCode).toBe(1);
      expect(JSON.parse(jsonCliFail.stdout)).toEqual({
        ok: false,
        error: { code: "cli/error", message: expect.stringContaining("Unknown trigger") },
      });

      // media import --dry-run counts items & folders without API calls or a progress file.
      const dryCsv = join(directory, "dry.csv");
      await Bun.write(
        dryCsv,
        [
          "public_id,format,asset_folder,secure_url",
          "a,jpg,Shop/Shoes,https://example.com/a.jpg",
          "b,png,Shop/Hats,https://example.com/b.png",
        ].join("\n"),
      );
      const dryRunResult = await run([
        "media",
        "import",
        "--from",
        "cloudinary",
        dryCsv,
        "--visibility",
        "private",
        "--dry-run",
        "--json",
      ]);
      expect(dryRunResult.exitCode).toBe(0);
      expect(JSON.parse(dryRunResult.stdout)).toEqual({
        dryRun: true,
        items: 2,
        folders: 3,
        folder: null,
        visibility: "private",
      });
      expect(await Bun.file(`${dryCsv}.calmlens-media-import.json`).exists()).toBe(false);

      const badVisibility = await run([
        "media",
        "import",
        "--from",
        "cloudinary",
        dryCsv,
        "--visibility",
        "internal",
        ...credentials,
      ]);
      expect(badVisibility.exitCode).toBe(1);
      expect(badVisibility.stderr).toContain("--visibility");

      // --json writes API error codes when a request is rejected (including importStopped).
      const rejectServer = Bun.serve({
        port: 0,
        fetch() {
          return Response.json(
            { code: "auth/unauthenticated", message: "Invalid API key" },
            { status: 401 },
          );
        },
      });
      try {
        const apiFail = await run([
          "trigger",
          "clean",
          "--json",
          "--api-key",
          "bad-key",
          "--project-id",
          projectId,
          "--api-url",
          `${rejectServer.url}v1`,
        ]);
        expect(apiFail.exitCode).toBe(1);
        expect(JSON.parse(apiFail.stdout)).toEqual({
          ok: false,
          error: {
            code: "auth/unauthenticated",
            message: expect.stringContaining("auth/unauthenticated"),
          },
        });

        const urlsFile = join(directory, "urls.txt");
        await Bun.write(urlsFile, "https://example.com/photo.jpg\n");
        const importFail = await run([
          "media",
          "import",
          "--from",
          "cloudinary",
          urlsFile,
          "--json",
          "--api-key",
          "bad-key",
          "--project-id",
          projectId,
          "--api-url",
          `${rejectServer.url}v1`,
        ]);
        expect(importFail.exitCode).toBe(1);
        expect(JSON.parse(importFail.stdout)).toEqual({
          ok: false,
          error: {
            code: "auth/unauthenticated",
            message: expect.stringContaining("Import stopped:"),
          },
        });
      } finally {
        rejectServer.stop(true);
      }
    } finally {
      server.stop(true);
      await rm(directory, { recursive: true, force: true });
      await cleanup();
    }
  }, 60_000);
}
