import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { version } from "../../package.json";
import { CLASSIFICATION_CATEGORIES } from "../contract/ModerationCategories.js";
import { CalmLensError, CalmLensServerClient } from "../server";
import { generateTestTextCode, TEST_INPUT_KEY_PATTERN } from "../testing";
import {
  COMMENT_IMPORT_SOURCES,
  type CommentImportSource,
  convertComments,
  type DiscussionImportResult,
  importStatePath,
  sendCommentImport,
} from "./comments";
import {
  applyConfiguration,
  ConfigurationError,
  type ConfigurationFile,
  formatPlan,
  newProjectPlan,
  parseConfiguration,
  planConfiguration,
  readConfigurationState,
} from "./configuration";
import { commandHelp, globalHelp, isCliCommand } from "./help";
import {
  createLocalSigningSecret,
  describeEventTypes,
  describeSigningSecret,
  listen,
  unavailableWarning,
} from "./listen";
import {
  credentialsPath,
  DEFAULT_API_URL,
  login,
  logout,
  PROFILE_PATTERN,
  projectProfile,
  readCredentials,
} from "./login";
import {
  clientTarget,
  cloudinarySource,
  countMediaFolders,
  listSource,
  MEDIA_IMPORT_SOURCES,
  MEDIA_VISIBILITIES,
  type MediaImportItem,
  type MediaImportSource,
  type MediaVisibility,
  mediaImportStatePath,
  parseMediaList,
  readCloudinaryCredentials,
  scopeMediaSource,
  sendMediaImport,
} from "./media";
import { DEFAULT_PING_COUNT, formatPingAttempt, formatPingSummary, ping } from "./ping";
import {
  canUpgradeItself,
  currentInstallation,
  isNewer,
  latestVersion,
  runUpgrade,
} from "./upgrade";

const TRIGGER_KINDS = [...CLASSIFICATION_CATEGORIES, "clean"] as const;

let jsonOutput = process.argv.slice(2).includes("--json");

const printJson = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`);

const errorCode = (error: unknown): string => {
  if (error instanceof CalmLensError) return error.code;
  if (error instanceof ConfigurationError) return "cli/configuration-error";
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof (error as { code: unknown }).code === "string"
  ) {
    return (error as { code: string }).code;
  }
  return "cli/error";
};

const fail = (message: string, code = "cli/error"): never => {
  if (jsonOutput) {
    printJson({ ok: false, error: { code, message } });
  }
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

const LOG_LEVELS = ["off", "info", "debug"] as const;
type CliLogLevel = (typeof LOG_LEVELS)[number];

/** API request logs go to stderr, so stdout stays the command's output (and `--json`'s). */
const stderrLogger = {
  debug: (message: string) => process.stderr.write(`${message}\n`),
  info: (message: string) => process.stderr.write(`${message}\n`),
};

/** Fails an interrupted import, saying how to resume only when it saved progress to resume. */
const importStopped = async (error: unknown, statePath: string): Promise<never> => {
  const saved = await readFile(statePath).then(
    () => true,
    () => false,
  );
  // A refused key or request needs fixing first; a timeout or outage only needs another run.
  const retry = !(error instanceof CalmLensError) || error.isRetryable();
  return fail(
    `Import stopped: ${describeError(error)}${saved ? `\n${retry ? "Run the same command again" : "Fix that, then run the same command again"} to carry on from ${statePath}.` : ""}`,
    errorCode(error),
  );
};

const describeError = (error: unknown) => {
  if (error instanceof CalmLensError) {
    const issues = Array.isArray(error.details?.issues) ? error.details.issues : [];
    const issueLines = issues.map((issue) => {
      const { path, code, message } = (issue ?? {}) as {
        path?: unknown;
        code?: unknown;
        message?: unknown;
      };
      const at =
        typeof path === "string" && path
          ? path
          : Array.isArray(path) && path.length
            ? path.join(".")
            : "(request)";
      return `\n  ${at}: ${typeof message === "string" ? message : ""}${typeof code === "string" ? ` (${code})` : ""}`;
    });
    return `${error.message.replace(/^\[calmlens\] /, "")} (${error.code})${issueLines.join("")}`;
  }
  return error instanceof Error ? error.message : String(error);
};

/** The configuration file `plan` and `apply` read, checked before anything is signed in to. */
const readConfiguration = async (path = "calmlens.config.json"): Promise<ConfigurationFile> => {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch {
    return fail(`Couldn't read ${path}. Pass --config <path> to use another file.`);
  }
  try {
    return parseConfiguration(text, path);
  } catch (error) {
    return fail(describeError(error), errorCode(error));
  }
};

const main = async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "forward-to": { type: "string" },
      events: { type: "string" },
      secret: { type: "string" },
      "api-key": { type: "string" },
      "project-id": { type: "string" },
      "test-key": { type: "string" },
      "env-file": { type: "string" },
      interval: { type: "string" },
      "api-url": { type: "string" },
      "read-only": { type: "boolean" },
      configure: { type: "boolean" },
      config: { type: "string" },
      prune: { type: "boolean" },
      "no-browser": { type: "boolean" },
      profile: { type: "string" },
      json: { type: "boolean" },
      "detailed-exitcode": { type: "boolean" },
      "log-level": { type: "string" },
      count: { type: "string" },
      check: { type: "boolean" },
      from: { type: "string" },
      classify: { type: "boolean" },
      update: { type: "boolean" },
      truncate: { type: "boolean" },
      strict: { type: "boolean" },
      namespace: { type: "string" },
      folder: { type: "string" },
      visibility: { type: "string" },
      "dry-run": { type: "boolean" },
      concurrency: { type: "string" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  if (values.version) {
    process.stdout.write(`${version}\n`);
    return;
  }
  const [command, argument] = positionals;

  // `calmlens <command> --help` and `calmlens help <command>` print that command's help.
  const helpFor = command === "help" ? argument : values.help ? command : undefined;
  if (helpFor !== undefined) {
    if (!isCliCommand(helpFor)) fail(`Unknown command "${helpFor}".\n\n${globalHelp()}`);
    process.stdout.write(commandHelp(helpFor as Parameters<typeof commandHelp>[0]));
    return;
  }
  if (values.help || !command || command === "help") {
    process.stdout.write(globalHelp());
    return;
  }
  if (values["env-file"]) {
    try {
      process.loadEnvFile(values["env-file"]);
    } catch {
      fail(`Couldn't read ${values["env-file"]}.`);
    }
  }

  const json = Boolean(values.json);
  jsonOutput = json;
  // Human-readable messages go to stderr with --json, so stdout holds only JSON.
  const say = (text: string) => (json ? process.stderr : process.stdout).write(text);
  let profile = values.profile ?? (process.env.CALMLENS_PROFILE?.trim() || undefined);
  if (profile !== undefined && !PROFILE_PATTERN.test(profile)) {
    fail(`"${profile}" isn't a profile name: use letters, digits, - and _, up to 64 characters.`);
  }
  const logLevel = (values["log-level"] ?? process.env.CALMLENS_LOG?.trim().toLowerCase()) as
    | CliLogLevel
    | undefined;
  if (logLevel !== undefined && !LOG_LEVELS.includes(logLevel)) {
    fail(`--log-level must be one of ${LOG_LEVELS.join(", ")}.`);
  }

  if (command === "login") {
    if (values["read-only"] && values.configure) fail("Use --read-only or --configure, not both.");
    try {
      const credentials = await login({
        profile,
        apiUrl: values["api-url"] ?? process.env.CALMLENS_BASE_URL ?? DEFAULT_API_URL,
        readOnly: Boolean(values["read-only"]),
        configure: Boolean(values.configure),
        openBrowser: !values["no-browser"],
        write: (text) => process.stdout.write(text),
      });
      process.stdout.write(
        `Signed in to project ${credentials.projectId}. Saved to ${credentialsPath(profile)}.\n`,
      );
    } catch (error) {
      fail(`Sign-in failed: ${describeError(error)}`, errorCode(error));
    }
    return;
  }
  if (command === "logout") {
    const result = await logout(profile);
    process.stdout.write(
      result === "revoked"
        ? "Signed out and revoked the key.\n"
        : result === "forgotten"
          ? "Signed out here, but CalmLens couldn't be reached: revoke the key in the portal under API keys.\n"
          : "You're not signed in.\n",
    );
    return;
  }

  if (command === "upgrade") {
    try {
      const installation = await currentInstallation();
      const latest = await latestVersion(installation.method);
      const available = isNewer(latest, version);
      const upgrade = available && !values.check && canUpgradeItself(installation);
      if (!available) say(`CalmLens CLI ${version} is the latest version.\n`);
      else if (upgrade) {
        say(`Upgrading CalmLens CLI ${version} to ${latest}: ${installation.command}\n`);
        await runUpgrade(installation, latest, { quiet: json });
        say("Upgraded. Check it with `calmlens --version`.\n");
      } else
        say(
          `CalmLens CLI ${latest} is available (this is ${version}). To upgrade: ${values.check && canUpgradeItself(installation) ? "calmlens upgrade" : installation.command}\n`,
        );
      if (json)
        printJson({
          current: version,
          latest,
          available,
          upgraded: upgrade,
          method: installation.method,
          command: installation.command,
        });
    } catch (error) {
      fail(`Upgrade failed: ${describeError(error)}`, errorCode(error));
    }
    return;
  }

  if (command === "ping") {
    const count = Number(values.count ?? DEFAULT_PING_COUNT);
    if (!Number.isInteger(count) || count < 1 || count > 100)
      fail("--count must be a whole number from 1 to 100.");
    const stored =
      values["api-url"] || process.env.CALMLENS_BASE_URL
        ? undefined
        : await readCredentials(profile);
    const baseUrl =
      values["api-url"] ?? process.env.CALMLENS_BASE_URL ?? stored?.apiUrl ?? DEFAULT_API_URL;
    say(`Pinging ${baseUrl.replace(/\/+$/, "")}/health-check ${count} times\n`);
    try {
      const result = await ping({
        baseUrl,
        count,
        onAttempt: (attempt, index) => say(formatPingAttempt(attempt, index)),
      });
      if (json) printJson(result);
      else say(formatPingSummary(result));
    } catch (error) {
      fail(`Ping failed: ${describeError(error)}`, errorCode(error));
    }
    return;
  }

  // An explicit key or project wins; otherwise the login's key, project and API URL go together.
  const explicitKey = values["api-key"] ?? process.env.CALMLENS_API_KEY;
  const explicitProject = values["project-id"] ?? process.env.CALMLENS_PROJECT_ID;
  const configuration =
    command === "plan" || command === "apply" ? await readConfiguration(values.config) : undefined;
  // A file that names its project uses that project's own login, never whichever is the default.
  const fileProject = explicitKey || explicitProject ? undefined : configuration?.project;
  const chosenProfile = profile;
  if (fileProject !== undefined) profile ??= projectProfile(fileProject);
  let stored = explicitKey || explicitProject ? undefined : await readCredentials(profile);
  if (fileProject !== undefined) {
    if (stored && !chosenProfile && stored.project !== fileProject)
      fail(
        `The "${profile}" login wasn't made for project "${fileProject}". Pass --profile <name> to choose the login to use, or run \`calmlens logout --profile ${profile}\` first.`,
      );
    if (!stored && command === "plan") {
      const plan = newProjectPlan(fileProject);
      say(formatPlan(plan));
      say(
        `You aren't signed in to "${fileProject}", so nothing else is compared yet. \`calmlens apply\` opens your browser to create it, or to choose it if it exists.\n`,
      );
      if (json) printJson({ ...plan, applied: false });
      if (values["detailed-exitcode"]) process.exitCode = 2;
      return;
    }
    if (!stored) {
      if (process.env.CI)
        fail(
          "Set CALMLENS_API_KEY and CALMLENS_PROJECT_ID to apply from CI: creating a project needs someone to approve it in a browser.",
        );
      say(`Sign in to create project "${fileProject}", or to choose it if it exists.\n`);
      try {
        stored = await login({
          profile,
          project: fileProject,
          configure: true,
          apiUrl: values["api-url"] ?? process.env.CALMLENS_BASE_URL ?? DEFAULT_API_URL,
          readOnly: false,
          openBrowser: !values["no-browser"],
          write: say,
        });
      } catch (error) {
        fail(`Sign-in failed: ${describeError(error)}`, errorCode(error));
      }
      say(
        `Signed in to project ${stored?.projectId}. Use --profile ${profile} for other commands in this project.\n`,
      );
    }
  }
  if (profile !== undefined && !stored && !(explicitKey && explicitProject)) {
    fail(`No login for profile "${profile}". Run \`calmlens login --profile ${profile}\`.`);
  }
  const dryRunMediaImport = command === "media" && Boolean(values["dry-run"]);
  const apiKey = explicitKey ?? stored?.apiKey;
  const projectId = explicitProject ?? stored?.projectId;
  const requireClient = (): CalmLensServerClient => {
    if (!apiKey || !projectId) {
      fail(
        "Run `calmlens login`, or set CALMLENS_API_KEY and CALMLENS_PROJECT_ID (or pass --api-key and --project-id).\n" +
          "Both are on the Developer → API Keys page of the CalmLens portal.",
      );
    }
    const baseUrl = values["api-url"] ?? process.env.CALMLENS_BASE_URL ?? stored?.apiUrl;
    return new CalmLensServerClient({
      apiKey: apiKey as string,
      projectId: projectId as string,
      ...(baseUrl ? { baseUrl } : {}),
      logLevel: logLevel ?? "off",
      logger: stderrLogger,
    });
  };
  const client = dryRunMediaImport
    ? (undefined as unknown as CalmLensServerClient)
    : requireClient();

  if (command === "listen") {
    const forwardTo = values["forward-to"];
    if (!forwardTo)
      fail("listen needs --forward-to <url>, e.g. http://localhost:3000/api/webhooks/calmlens");
    const intervalSeconds = Number(values.interval ?? 2);
    if (!Number.isFinite(intervalSeconds) || intervalSeconds < 1)
      fail("--interval must be at least 1 second.");

    const configuredSecret = values.secret ?? process.env.CALMLENS_WEBHOOK_SECRET;
    const secret = configuredSecret ?? createLocalSigningSecret();
    const eventTypes = values.events
      ?.split(",")
      .map((type) => type.trim())
      .filter(Boolean);

    const controller = new AbortController();
    process.once("SIGINT", () => controller.abort());
    process.once("SIGTERM", () => controller.abort());

    try {
      await listen({
        client,
        forwardTo: forwardTo as string,
        secret,
        eventTypes,
        intervalMs: intervalSeconds * 1000,
        signal: controller.signal,
        ...(json && {
          // Each attempt is a JSON line on stdout; the readable lines move to stderr.
          log: (line: string) => process.stderr.write(`${line}\n`),
          onDelivery: printJson,
        }),
        // Printed only once CalmLens has accepted the key, so a bad key fails without it.
        onReady: ({ unavailableTypes }) => {
          if (json) printJson({ type: "ready", projectId, forwardTo, unavailableTypes });
          say(
            [
              `Forwarding CalmLens events for project ${projectId} to ${forwardTo}`,
              describeSigningSecret({
                fromFlag: Boolean(values.secret),
                fromEnv: Boolean(process.env.CALMLENS_WEBHOOK_SECRET),
                secret,
              }),
              describeEventTypes(eventTypes, unavailableTypes),
              "Upload something (or run `calmlens trigger`) to see events. Press Ctrl+C to stop.",
              "",
            ].join("\n"),
          );
          if (unavailableTypes.length) process.stderr.write(unavailableWarning(unavailableTypes));
        },
      });
    } catch (error) {
      fail(
        error instanceof CalmLensError
          ? `CalmLens rejected the request: ${describeError(error)}`
          : `Couldn't reach CalmLens: ${describeError(error)}`,
        errorCode(error),
      );
    }
    return;
  }

  if (command === "trigger") {
    const kind = (argument ?? "harassment") as (typeof TRIGGER_KINDS)[number];
    if (!TRIGGER_KINDS.includes(kind))
      fail(`Unknown trigger "${kind}". Use one of: ${TRIGGER_KINDS.join(", ")}.`);
    let text = "Hello from the CalmLens CLI";
    if (kind !== "clean") {
      const testInputKey = (values["test-key"] ?? process.env.CALMLENS_TEST_INPUT_KEY)?.trim();
      if (!testInputKey)
        fail(
          `trigger ${kind} needs your project's test input key: pass --test-key <key> or set CALMLENS_TEST_INPUT_KEY.\n` +
            "Copy it from the API keys page in the CalmLens portal (https://calmlens.com/portal); see https://calmlens.com/docs/guides/testing.",
        );
      if (!TEST_INPUT_KEY_PATTERN.test(testInputKey as string))
        fail(
          `"${testInputKey}" isn't a test input key: it is 32 lowercase hexadecimal characters.\n` +
            "Copy it from the API keys page in the CalmLens portal (https://calmlens.com/portal); see https://calmlens.com/docs/guides/testing.",
        );
      text = await generateTestTextCode(kind, testInputKey as string);
    }
    try {
      const asset = await client.assets.classify({
        name: `cli-trigger-${kind}`,
        content: { plainText: text, type: "text/plain" },
      });
      if (json) printJson(asset);
      else
        process.stdout.write(
          `Created asset ${asset.id}: ${asset.classification.moderation.decision}.\n`,
        );
    } catch (error) {
      fail(`Trigger failed: ${describeError(error)}`, errorCode(error));
    }
    return;
  }

  if (configuration) {
    const config = configuration;
    try {
      const state = await readConfigurationState(client, config);
      const plan = planConfiguration(config, state, { prune: Boolean(values.prune) });
      say(formatPlan(plan));
      const applying = command === "apply" && plan.changes.length > 0;
      if (applying) {
        await applyConfiguration(client, config, state, plan, (line) => say(`${line}\n`));
        say("Applied.\n");
      }
      if (json) printJson({ changes: plan.changes, unchanged: plan.unchanged, applied: applying });
      // As Terraform's -detailed-exitcode: 2 says the plan has changes.
      if (command === "plan" && values["detailed-exitcode"] && plan.changes.length) {
        process.exitCode = 2;
      }
    } catch (error) {
      if (error instanceof CalmLensError && error.code.endsWith("/revision-conflict"))
        fail(
          `${describeError(error)}\nSomething changed since it was read. Run \`calmlens ${command}\` again to see the latest differences.`,
          errorCode(error),
        );
      if (error instanceof CalmLensError && error.status === 403 && stored)
        fail(
          `${describeError(error)}\nThis login can't read or change everything the file lists. Run \`calmlens login --configure${profile ? ` --profile ${profile}` : ""}\`, or ask the project's owner for the Configurator role.`,
          errorCode(error),
        );
      fail(
        error instanceof ConfigurationError
          ? error.message
          : `${command === "apply" ? "Apply" : "Plan"} failed: ${describeError(error)}`,
        errorCode(error),
      );
    }
    return;
  }

  if (command === "comments") {
    if (argument !== "import")
      fail(`Unknown comments command "${argument ?? ""}". Use \`calmlens comments import\`.`);
    const from = values.from as CommentImportSource;
    if (!COMMENT_IMPORT_SOURCES.includes(from))
      fail(`comments import needs --from ${COMMENT_IMPORT_SOURCES.join("|")}.`);
    const namespace = values.namespace === undefined ? undefined : values.namespace.trim();
    if (namespace !== undefined && (namespace.length < 1 || namespace.length > 64))
      fail("--namespace must be 1 to 64 characters.");
    const files = positionals.slice(2);
    if (!files.length) fail("comments import needs the export file to read.");
    const texts: string[] = [];
    for (const file of files) {
      try {
        texts.push(await readFile(file, "utf8"));
      } catch {
        fail(`Couldn't read ${file}.`);
      }
    }
    let conversion: ReturnType<typeof convertComments>;
    try {
      conversion = convertComments(from, texts, {
        truncate: Boolean(values.truncate),
        ...(namespace ? { namespace } : {}),
      });
    } catch (error) {
      return fail(`Couldn't convert the export: ${describeError(error)}`, errorCode(error));
    }
    say(
      `Read ${conversion.lines.length} comments${conversion.skipped ? ` (left out ${conversion.skipped}: pingbacks, spam and replies to it, or entries without an ID, page or time)` : ""}${conversion.orphans ? `; ${conversion.orphans} replies to comments missing from the export become top-level comments` : ""}.\n`,
    );
    for (const warning of conversion.warnings) say(`Warning: ${warning}\n`);
    if (values.strict && conversion.skipped > 0)
      fail(
        `The export reader left out ${conversion.skipped} entries. Nothing was sent. Review the export or run without --strict to import the readable comments.`,
        "cli/comments-left-out",
      );
    if (conversion.empty)
      say(
        `${conversion.empty} comments have no text: they become deleted placeholders, so their replies keep their place.\n`,
      );
    if (conversion.tooLong.length) {
      const listed = conversion.tooLong.slice(0, 10).join(", ");
      const more =
        conversion.tooLong.length > 10 ? ` and ${conversion.tooLong.length - 10} more` : "";
      if (!values.truncate)
        return fail(
          `${conversion.tooLong.length} comments are over the 5,000 characters a comment may have: ${listed}${more}. Shorten them in the export, or pass --truncate to cut them to 5,000. Nothing was sent.`,
        );
      say(`Cut ${conversion.tooLong.length} comments to 5,000 characters: ${listed}${more}.\n`);
    }
    const statePath = importStatePath(files[0] as string);
    try {
      const result = await sendCommentImport({
        project: projectId as string,
        from,
        ...(namespace ? { namespace } : {}),
        lines: conversion.lines,
        classify: Boolean(values.classify),
        update: Boolean(values.update),
        statePath,
        send: async (body) =>
          (await client.request<DiscussionImportResult>(
            "POST",
            `/projects/${encodeURIComponent(projectId as string)}/discussion-imports`,
            { body },
          )) as DiscussionImportResult,
        onBatch: ({ done, total }) => say(`Sent ${done} of ${total}\n`),
      });
      if (result.resumedAt) say(`Resumed after the first ${result.resumedAt} comments.\n`);
      for (const failure of result.failed) say(`Couldn't import ${failure.id}: ${failure.code}\n`);
      say(
        `Imported ${result.imported}, ${values.update ? `updated ${result.updated}, ` : ""}skipped ${result.skipped} already there, ${result.failed.length} failed.\n`,
      );
      if (json)
        printJson({
          ...result,
          read: conversion.lines.length,
          leftOut: conversion.skipped,
          empty: conversion.empty,
          truncated: values.truncate ? conversion.tooLong : [],
          warnings: conversion.warnings,
        });
      if (result.failed.length) process.exitCode = 1;
    } catch (error) {
      await importStopped(error, statePath);
    }
    return;
  }

  if (command === "media") {
    if (argument !== "import")
      fail(`Unknown media command "${argument ?? ""}". Use \`calmlens media import\`.`);
    const from = values.from as MediaImportSource;
    if (!MEDIA_IMPORT_SOURCES.includes(from))
      fail(`media import needs --from ${MEDIA_IMPORT_SOURCES.join("|")}.`);
    const visibility = values.visibility as MediaVisibility | undefined;
    if (visibility !== undefined && !MEDIA_VISIBILITIES.includes(visibility)) {
      fail(`--visibility must be ${MEDIA_VISIBILITIES.join(" or ")}.`);
    }
    const dryRun = Boolean(values["dry-run"]);
    const concurrency = Number(values.concurrency ?? 8);
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 32)
      fail("--concurrency must be a whole number from 1 to 32.");
    const batchSize = 100;
    const files = positionals.slice(2);
    const folderId = values.folder?.trim() || null;
    let source: Parameters<typeof sendMediaImport>[0]["source"];
    let statePath: string;
    const parsedItems: MediaImportItem[] = [];
    if (files.length) {
      let leftOut = 0;
      for (const file of files) {
        let text = "";
        try {
          text = await readFile(file, "utf8");
        } catch {
          fail(`Couldn't read ${file}.`);
        }
        try {
          const list = parseMediaList(text);
          parsedItems.push(...list.items);
          leftOut += list.skipped;
        } catch (error) {
          fail(`Couldn't read ${file}: ${describeError(error)}`, errorCode(error));
        }
      }
      say(
        `Read ${parsedItems.length} assets${leftOut ? ` (left out ${leftOut} lines that aren't HTTP or HTTPS URLs)` : ""}.\n`,
      );
      source = listSource(from, parsedItems, batchSize);
      statePath = mediaImportStatePath(files[0] as string);
    } else {
      const credentials = readCloudinaryCredentials(process.env);
      if (!credentials)
        return fail(
          "media import needs a URL list or CSV file, or CLOUDINARY_URL (or CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET) to list the account through Cloudinary's Admin API.",
        );
      say(`Listing ${credentials.cloudName} through Cloudinary's Admin API.\n`);
      source = cloudinarySource({ credentials, batchSize });
      statePath = mediaImportStatePath(`cloudinary-${credentials.cloudName}`);
    }
    if (dryRun) {
      let itemCount = parsedItems.length;
      let folderCount = countMediaFolders(parsedItems);
      if (!files.length) {
        const listed: MediaImportItem[] = [];
        for await (const page of source.pages(null)) listed.push(...page.items);
        itemCount = listed.length;
        folderCount = countMediaFolders(listed);
      }
      say(
        `Dry run: would import ${itemCount} assets across ${folderCount} folders (no API calls or progress file written).\n`,
      );
      if (json) {
        printJson({
          dryRun: true,
          items: itemCount,
          folders: folderCount,
          folder: folderId,
          visibility: visibility ?? null,
        });
      }
      return;
    }
    try {
      const result = await sendMediaImport({
        source: scopeMediaSource(source, { projectId, folderId, visibility }),
        target: clientTarget(client!, { rootFolderId: folderId, visibility }),
        statePath,
        concurrency,
        onBatch: ({ sent }) => say(`Sent ${sent}\n`),
      });
      if (result.resumed) say("Resumed from the saved progress.\n");
      for (const failure of result.failed)
        say(`Couldn't import ${failure.publicId}: ${failure.code}\n`);
      say(
        `Imported ${result.imported}, skipped ${result.skipped} already there, ${result.failed.length} failed.\n`,
      );
      if (result.failed.length)
        say(`Run the same command again to retry the ones that failed, from ${statePath}.\n`);
      if (json) printJson(result);
      if (result.failed.length) process.exitCode = 1;
    } catch (error) {
      await importStopped(error, statePath);
    }
    return;
  }

  fail(`Unknown command "${command}".\n\n${globalHelp()}`);
};

main().catch((error) => fail(describeError(error), errorCode(error)));
