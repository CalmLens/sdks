import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { version } from "../../package.json";
import { CLASSIFICATION_CATEGORIES } from "../contract/ModerationCategories.js";
import { CalmLensError, CalmLensServerClient } from "../server";
import { generateTestTextCode, TEST_INPUT_KEY_PATTERN } from "../testing";
import { type Account, chooseProject, createProject, fetchAccount } from "./account";
import {
  COMMENT_IMPORT_SOURCES,
  type CommentImportSource,
  convertComments,
  type DiscussionImportResult,
  importStatePath,
  sendCommentImport,
} from "./comments";
import { COMPLETION_SHELLS, type CompletionShell, completionScript } from "./completion";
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
import { CLI_COMMANDS, commandHelp, commandOptions, globalHelp, isCliCommand } from "./help";
import { createKey, inspectEnvFile, KEY_PRESETS, type KeyPreset, saveKey } from "./keys";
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
  type StoredCredentials,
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
import { createStyle, usesColor } from "./style";
import { didYouMean } from "./suggest";
import {
  canUpgradeItself,
  currentInstallation,
  isNewer,
  latestVersion,
  runUpgrade,
} from "./upgrade";

const TRIGGER_KINDS = [...CLASSIFICATION_CATEGORIES, "clean"] as const;

let jsonOutput = process.argv.slice(2).includes("--json");
const noColor = process.argv.slice(2).includes("--no-color");
/** Styles for each stream: one can be a terminal while the other is piped. */
const outStyle = createStyle(usesColor(process.stdout, { disabled: noColor }));
const errStyle = createStyle(usesColor(process.stderr, { disabled: noColor }));

// Output piped to a command that stops reading (`calmlens --help | head`) ends quietly.
for (const stream of [process.stdout, process.stderr])
  stream.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") process.exit(0);
    throw error;
  });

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
  process.stderr.write(`${errStyle.bold(errStyle.red("Error:"))} ${message}\n`);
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

const ALL_OPTIONS = [...new Set(CLI_COMMANDS.flatMap((name) => commandOptions(name)))].map(
  ({ name }) => `--${name}`,
);

/** What's wrong with the arguments, without `parseArgs`' advice about positional ones. */
const describeArgumentError = (error: unknown): string => {
  const message = describeError(error);
  const unknown = /^Unknown option '(-[^' ]*)/.exec(message)?.[1];
  if (unknown)
    return `Unknown option "${unknown}".${didYouMean(unknown, ALL_OPTIONS)} Run \`calmlens help <command>\` to see a command's options.`;
  return message;
};

const unknownCommand = (command: string): never =>
  fail(
    `Unknown command "${command}".${didYouMean(command, CLI_COMMANDS)} Run \`calmlens --help\` to see every command.`,
  );

/** Whether there's a person at a terminal to ask. */
const canAsk = () => !process.env.CI && process.stdin.isTTY && process.stderr.isTTY;

/** Asks a question, which only `canAsk` allows. */
const ask = async (question: string): Promise<string> => {
  const prompt = createInterface({ input: process.stdin, output: process.stderr });
  // Ctrl+C or Ctrl+D is no answer.
  const answer = await new Promise<string>((resolve) => {
    prompt.once("close", () => resolve(""));
    prompt.once("SIGINT", () => prompt.close());
    prompt.question(question).then(resolve, () => resolve(""));
  });
  prompt.close();
  return answer.trim();
};

const confirm = async (question: string): Promise<boolean> =>
  /^y(es)?$/i.test(await ask(`${question} [y/N] `));

/** What this folder's configuration file says about its project, for commands that don't apply it. */
const folderProject = async (): Promise<Pick<ConfigurationFile, "project" | "projectId">> => {
  const text = await readFile("calmlens.config.json", "utf8").catch(() => undefined);
  if (text === undefined) return {};
  try {
    const { project, projectId } = parseConfiguration(text, "calmlens.config.json");
    return { project, projectId };
  } catch (error) {
    // Guessing another project could change the wrong one.
    return fail(describeError(error), errorCode(error));
  }
};

/**
 * The login to use: the named profile's, else the account's, which reaches every project, else an
 * older login for one project, the configuration file's own before the default.
 */
const findLogin = async (
  profile: string | undefined,
  project: string | undefined,
): Promise<{ credentials?: StoredCredentials; profile?: string }> => {
  if (profile !== undefined) return { credentials: await readCredentials(profile), profile };
  const main = await readCredentials();
  if (main?.account || project === undefined) return { credentials: main };
  const named = projectProfile(project);
  const own = await readCredentials(named);
  if (own?.project === project) return { credentials: own, profile: named };
  return { credentials: main };
};

const parseCliArguments = () =>
  parseArgs({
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
      yes: { type: "boolean", short: "y" },
      "save-to": { type: "string" },
      print: { type: "boolean" },
      preset: { type: "string" },
      name: { type: "string" },
      "no-color": { type: "boolean" },
    },
  });

const main = async () => {
  let parsed: ReturnType<typeof parseCliArguments>;
  try {
    parsed = parseCliArguments();
  } catch (error) {
    return fail(describeArgumentError(error), "cli/invalid-arguments");
  }
  const { values, positionals } = parsed;
  if (values.version) {
    process.stdout.write(`${version}\n`);
    return;
  }
  const [command, argument] = positionals;

  // `calmlens <command> --help` and `calmlens help <command>` print that command's help.
  const helpFor = command === "help" ? argument : values.help ? command : undefined;
  if (helpFor !== undefined) {
    if (!isCliCommand(helpFor)) return unknownCommand(helpFor);
    process.stdout.write(commandHelp(helpFor, outStyle));
    return;
  }
  if (values.help || !command || command === "help") {
    process.stdout.write(globalHelp(outStyle));
    return;
  }
  if (!isCliCommand(command)) return unknownCommand(command);
  // An option the command ignores could mislead: `apply --dry-run` would make the changes.
  const accepted = commandOptions(command).map(({ name }) => name);
  for (const name of Object.keys(values))
    if (!accepted.includes(name))
      fail(
        `${command} doesn't take --${name}.${name === "dry-run" && command === "apply" ? " To see the changes without making them, run `calmlens plan`." : ` Run \`calmlens help ${command}\` to see its options.`}`,
        "cli/invalid-arguments",
      );
  if (command === "completion") {
    if (!(COMPLETION_SHELLS as readonly (string | undefined)[]).includes(argument))
      fail(`completion needs a shell: ${COMPLETION_SHELLS.join(", ")}.`);
    process.stdout.write(completionScript(argument as CompletionShell));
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
  const style = json ? errStyle : outStyle;
  const profile = values.profile ?? (process.env.CALMLENS_PROFILE?.trim() || undefined);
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
        projectId: values["project-id"],
        apiUrl: values["api-url"] ?? process.env.CALMLENS_BASE_URL ?? DEFAULT_API_URL,
        readOnly: Boolean(values["read-only"]),
        openBrowser: !values["no-browser"],
        write: say,
        style,
      });
      process.stdout.write(
        `${style.green("Signed in")} to ${credentials.account ? "your CalmLens account" : `project ${credentials.projectId}`}. Saved to ${credentialsPath(profile)}.\n`,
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
        say(`${style.green("Upgraded.")} Check it with \`calmlens --version\`.\n`);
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

  if (command === "keys") {
    if (argument !== "create")
      fail(`Unknown keys command "${argument ?? ""}". Use \`calmlens keys create\`.`);
    const saveTo = values["save-to"];
    if (Boolean(saveTo) === Boolean(values.print))
      fail(
        "Say where the key goes: --save-to <path> for an env file such as .env.local, or --print.",
      );
    const preset = (values.preset ?? "server-integration") as KeyPreset;
    if (!KEY_PRESETS.includes(preset))
      fail(
        `--preset must be one of ${KEY_PRESETS.join(", ")}.${values.preset === "full-access" ? " Create a full access key in the portal." : didYouMean(preset, KEY_PRESETS)}`,
      );
    const name = (values.name ?? (basename(process.cwd()) || "Server")).trim().slice(0, 101);
    if (!name || name.length > 100) fail("--name must be 1 to 100 characters.");
    if (process.env.CI)
      fail(
        "Creating a key needs someone to approve it in a browser, so it can't run in CI. Add CALMLENS_API_KEY to your CI's secrets instead.",
      );
    if (saveTo) {
      const env = await inspectEnvFile(saveTo).catch((error) =>
        fail(`Couldn't write to ${saveTo}: ${describeError(error)}`, errorCode(error)),
      );
      // Settled before anyone is asked to approve, so no key is made that has nowhere to go.
      const concerns = [
        ...(env.hasKey ? [`${saveTo} already has a CALMLENS_API_KEY, which this replaces.`] : []),
        ...(env.committable
          ? [`Git doesn't ignore ${saveTo}, so the key could be committed.`]
          : []),
      ];
      if (concerns.length && !values.yes) {
        for (const concern of concerns)
          process.stderr.write(`${errStyle.yellow("Warning:")} ${concern}\n`);
        if (!canAsk())
          fail("Nothing was created. Pass --yes to go ahead anyway.", "cli/needs-confirmation");
        if (!(await confirm("Go ahead?"))) fail("Nothing was created.", "cli/cancelled");
      }
    }
    // The project here: named outright, or the login's for this folder's configuration file.
    const explicit = values["project-id"] ?? process.env.CALMLENS_PROJECT_ID?.trim();
    const folder = explicit ? {} : await folderProject();
    const login = explicit ? undefined : (await findLogin(profile, folder.project)).credentials;
    const accountProject = login?.account
      ? await fetchAccount(login)
          .then((account) => chooseProject(account, folder, login.projectId))
          .catch((error) => fail(describeError(error), errorCode(error)))
      : undefined;
    if (!explicit && profile !== undefined && !login)
      fail(`No login for profile "${profile}". Run \`calmlens login --profile ${profile}\`.`);
    // Only the key goes to stdout with --print, so it can be piped.
    process.stderr.write(`Asking for a ${errStyle.bold(preset)} key named "${name}".\n`);
    try {
      const created = await createKey({
        apiUrl:
          values["api-url"] ?? process.env.CALMLENS_BASE_URL ?? login?.apiUrl ?? DEFAULT_API_URL,
        openBrowser: !values["no-browser"],
        write: (text) => process.stderr.write(text),
        style: errStyle,
        name,
        preset,
        // With none, the person chooses it in the browser.
        projectId:
          explicit ||
          (login?.account ? accountProject?.id : (folder.projectId ?? login?.projectId)),
      });
      if (saveTo)
        await saveKey(saveTo, created).catch((error) =>
          fail(
            `The key was created but couldn't be saved to ${saveTo}: ${describeError(error)}\nRevoke ${created.keyId} on the API keys page (https://calmlens.com/portal/${encodeURIComponent(created.projectId)}/api-keys), then try again.`,
            errorCode(error),
          ),
        );
      const { apiKey, ...shown } = created;
      if (json) printJson({ ...shown, ...(saveTo ? { savedTo: saveTo } : { apiKey }) });
      else if (saveTo)
        say(
          `${style.green("Created")} "${created.name}" for project ${created.projectId}. Saved CALMLENS_API_KEY and CALMLENS_PROJECT_ID to ${saveTo}.\n`,
        );
      else
        process.stdout.write(
          `CALMLENS_API_KEY=${apiKey}\nCALMLENS_PROJECT_ID=${created.projectId}\n`,
        );
    } catch (error) {
      fail(`No key was created: ${describeError(error)}`, errorCode(error));
    }
    return;
  }

  // An explicit key wins over a login, and an explicit project over the folder's.
  const explicitKey = values["api-key"] ?? process.env.CALMLENS_API_KEY;
  const explicitProject = values["project-id"] ?? process.env.CALMLENS_PROJECT_ID;
  const configuration =
    command === "plan" || command === "apply" ? await readConfiguration(values.config) : undefined;
  const file = explicitProject ? {} : (configuration ?? (await folderProject()));
  const signIn = async (options: Partial<Parameters<typeof login>[0]> = {}) =>
    login({
      profile,
      project: file.project,
      ...(file.project !== undefined && {
        projectProfile: profile ?? projectProfile(file.project),
      }),
      apiUrl: values["api-url"] ?? process.env.CALMLENS_BASE_URL ?? DEFAULT_API_URL,
      readOnly: false,
      openBrowser: !values["no-browser"],
      write: say,
      style,
      ...options,
    }).catch((error) => fail(`Sign-in failed: ${describeError(error)}`, errorCode(error)));

  const found = explicitKey ? {} : await findLogin(profile, file.project);
  let stored = found.credentials;
  if (profile !== undefined && !stored && !explicitKey)
    fail(`No login for profile "${profile}". Run \`calmlens login --profile ${profile}\`.`);
  // An older login is for one project, so it's never used for another.
  if (
    stored &&
    !stored.account &&
    ((explicitProject && stored.projectId !== explicitProject) ||
      (file.projectId && stored.projectId !== file.projectId) ||
      (configuration &&
        profile === undefined &&
        file.project !== undefined &&
        !file.projectId &&
        stored.project !== file.project))
  )
    stored = undefined;
  if (configuration && !stored && !explicitKey && !explicitProject) {
    if (command === "plan" && file.project !== undefined) {
      const plan = newProjectPlan(file.project);
      say(formatPlan(plan, style));
      say(
        `You aren't signed in, so nothing else is compared yet. Run \`calmlens login\` to compare it with "${file.project}", if that exists.\n`,
      );
      if (json) printJson({ ...plan, applied: false });
      if (values["detailed-exitcode"]) process.exitCode = 2;
      return;
    }
    if (command === "apply" && file.project !== undefined) {
      if (process.env.CI)
        fail(
          "Set CALMLENS_API_KEY and CALMLENS_PROJECT_ID to apply from CI: signing in needs someone to approve it in a browser.",
        );
      say("Sign in to CalmLens to apply this file.\n");
      stored = await signIn();
      say(`${style.green("Signed in.")}\n`);
    }
  }

  /** What the account login can open, when there is one to ask. */
  let account: Account | undefined;
  let projectId = explicitProject ?? (explicitKey ? file.projectId : undefined);
  if (stored?.account && (command === "projects" || command === "whoami" || !projectId)) {
    const signedIn = stored;
    try {
      account = await fetchAccount(signedIn);
      projectId ??= chooseProject(account, file, signedIn.projectId)?.id;
    } catch (error) {
      fail(describeError(error), errorCode(error));
    }
  } else if (stored && !stored.account) projectId ??= stored.projectId;

  if (command === "projects") {
    if (!account)
      return fail(
        stored
          ? "This login is for one project. Run `calmlens login` to sign in to your account."
          : "Run `calmlens login` to sign in to your account.",
        "cli/not-signed-in",
      );
    if (json) printJson({ projects: account.projects, currentProjectId: projectId ?? null });
    else if (!account.projects.length) say("You have no projects yet.\n");
    else
      for (const { id, name } of account.projects)
        say(`${id === projectId ? style.green("*") : " "} ${id}  ${style.bold(name)}\n`);
    return;
  }

  if (configuration && account && !projectId && file.project !== undefined) {
    // Nothing in the account has the file's name.
    const plan = newProjectPlan(file.project);
    if (command === "plan") {
      say(formatPlan(plan, style));
      say(`You have no project named "${file.project}". \`calmlens apply\` creates it.\n`);
      if (json) printJson({ ...plan, applied: false });
      if (values["detailed-exitcode"]) process.exitCode = 2;
      return;
    }
    if (!stored?.scopes?.includes("configure"))
      fail(
        `You have no project named "${file.project}", and this login can't create one. Run \`calmlens login\` and allow it to configure.`,
        "auth/permission-denied",
      );
    const { organisations } = account;
    if (!organisations.length)
      fail(
        `You have no project named "${file.project}", and only an organisation's owner can create one. Ask them to add you to it.`,
        "cli/project-not-found",
      );
    if (!values.yes && !canAsk())
      fail(
        `You have no project named "${file.project}". Pass --yes to create it.`,
        "cli/needs-confirmation",
      );
    let organisation = organisations[0]!;
    if (organisations.length > 1) {
      if (!canAsk())
        fail(
          `You own ${organisations.length} organisations. Create "${file.project}" in the portal, or run this at a terminal to choose one.`,
          "cli/needs-confirmation",
        );
      say(
        `You have no project named "${file.project}". Create it in:\n${organisations.map(({ name }, index) => `  ${index + 1}. ${name}`).join("\n")}\n`,
      );
      const answer = await ask(`Organisation (1-${organisations.length}), or Enter to stop: `);
      const chosen = /^\d+$/.test(answer) ? organisations[Number(answer) - 1] : undefined;
      organisation = chosen ?? fail("Nothing was changed.", "cli/cancelled");
    } else if (
      !values.yes &&
      !(await confirm(
        `You have no project named "${file.project}". Create it in ${organisation.name}?`,
      ))
    )
      fail("Nothing was changed.", "cli/cancelled");
    try {
      const created = await createProject(stored!, { name: file.project, orgId: organisation.id });
      projectId = created.id;
      say(`${style.green("Created")} project "${created.name}" (${created.id}).\n`);
    } catch (error) {
      fail(`The project wasn't created: ${describeError(error)}`, errorCode(error));
    }
  }
  if (stored && !projectId && command !== "whoami" && !(command === "media" && values["dry-run"]))
    fail(
      file.project !== undefined
        ? `You have no project named "${file.project}". \`calmlens apply\` creates it, or \`calmlens projects\` lists yours.`
        : 'Say which project to use: pass --project-id, or add "project" to calmlens.config.json. `calmlens projects` lists yours.',
      "cli/project-required",
    );
  const dryRunMediaImport = command === "media" && Boolean(values["dry-run"]);
  const apiKey = explicitKey ?? stored?.apiKey;
  const newClient = (key: string, project: string): CalmLensServerClient => {
    const baseUrl = values["api-url"] ?? process.env.CALMLENS_BASE_URL ?? stored?.apiUrl;
    return new CalmLensServerClient({
      apiKey: key,
      projectId: project,
      ...(baseUrl ? { baseUrl } : {}),
      logLevel: logLevel ?? "off",
      logger: stderrLogger,
    });
  };
  const requireClient = (): CalmLensServerClient => {
    if (!apiKey || !projectId) {
      fail(
        "Run `calmlens login`, or set CALMLENS_API_KEY and CALMLENS_PROJECT_ID (or pass --api-key and --project-id).\n" +
          "Both are on the Developer → API Keys page of the CalmLens portal.",
      );
    }
    return newClient(apiKey as string, projectId as string);
  };
  // Signed in, but nothing says which project: whoami says so rather than failing.
  const noProject = command === "whoami" && Boolean(account) && !projectId;
  const client =
    dryRunMediaImport || noProject
      ? (undefined as unknown as CalmLensServerClient)
      : requireClient();

  if (command === "whoami") {
    // The events feed answers any key that can read, and refuses one that is wrong or revoked.
    try {
      if (!noProject) await client.events.list({ since: Date.now(), pageSize: 1 });
    } catch (error) {
      // The key is good, but can't read events.
      if (!(error instanceof CalmLensError && error.status === 403))
        fail(`This login doesn't work: ${describeError(error)}`, errorCode(error));
    }
    const source = values["api-key"]
      ? "--api-key"
      : process.env.CALMLENS_API_KEY
        ? "CALMLENS_API_KEY"
        : "login";
    const portal = noProject
      ? undefined
      : `https://calmlens.com/portal/${encodeURIComponent(projectId as string)}`;
    const result = {
      account: account?.email ?? null,
      projectId: projectId ?? null,
      keySource: source,
      profile: source === "login" ? (found.profile ?? null) : null,
      apiUrl:
        values["api-url"] ?? process.env.CALMLENS_BASE_URL ?? stored?.apiUrl ?? DEFAULT_API_URL,
      apiKeysUrl: portal ? `${portal}/api-keys` : null,
      webhooksUrl: portal ? `${portal}/connectors` : null,
    };
    const row = (label: string, value: string) => `${style.bold(label.padEnd(16))}${value}\n`;
    say(
      (result.account ? row("Account", result.account) : "") +
        row("Project ID", result.projectId ?? "none chosen (see `calmlens projects`)") +
        row(
          "Signed in with",
          source === "login"
            ? `the ${found.profile ? `"${found.profile}"` : "default"} login`
            : source,
        ) +
        row("API", result.apiUrl) +
        (result.apiKeysUrl && result.webhooksUrl
          ? "\nFor your own server, run `calmlens keys create`, or copy these from the portal:\n" +
            row("API key", result.apiKeysUrl) +
            row("Webhook secret", result.webhooksUrl)
          : ""),
    );
    if (json) printJson(result);
    return;
  }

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
        style,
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
          if (unavailableTypes.length)
            process.stderr.write(errStyle.yellow(unavailableWarning(unavailableTypes)));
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
    const colorDecision = (decision: string) =>
      (decision === "allowed" ? style.green : decision === "blocked" ? style.red : style.yellow)(
        decision,
      );
    try {
      const asset = await client.assets.classify({
        name: `cli-trigger-${kind}`,
        content: { plainText: text, type: "text/plain" },
      });
      if (json) printJson(asset);
      else
        process.stdout.write(
          `Created asset ${asset.id}: ${colorDecision(asset.classification.moderation.decision ?? "pending")}.\n`,
        );
    } catch (error) {
      fail(`Trigger failed: ${describeError(error)}`, errorCode(error));
    }
    return;
  }

  if (configuration) {
    const config = configuration;
    let saved = 0;
    /** The whole plan, when signing in again leaves only the rest of it to make. */
    let firstPlan: ReturnType<typeof planConfiguration> | undefined;
    /** Deletions already agreed to, which aren't asked about again. */
    const agreed = new Set<string>();
    const run = async (client: CalmLensServerClient) => {
      const state = await readConfigurationState(client, config);
      const plan = planConfiguration(config, state, { prune: Boolean(values.prune) });
      firstPlan ??= plan;
      say(formatPlan(plan, style));
      const deletions = plan.changes
        .filter(({ action }) => action === "delete")
        .map(({ kind, name }) => `${kind}:${name}`);
      const deletes = deletions.length;
      const applying = command === "apply" && plan.changes.length > 0;
      if (
        applying &&
        deletions.some((deletion) => !agreed.has(deletion)) &&
        !values.yes &&
        canAsk() &&
        !(await confirm(`Delete ${deletes} item${deletes === 1 ? "" : "s"} from the project?`))
      )
        fail(saved ? "The rest wasn't changed." : "Nothing was changed.", "cli/cancelled");
      for (const deletion of deletions) agreed.add(deletion);
      if (applying) {
        await applyConfiguration(client, config, state, plan, (line) => {
          saved++;
          say(`${line}\n`);
        });
        say(`${style.green("Applied.")}\n`);
      }
      if (json)
        printJson({
          changes: firstPlan.changes,
          unchanged: firstPlan.unchanged,
          applied: applying || saved > 0,
        });
      // As Terraform's -detailed-exitcode: 2 says the plan has changes.
      if (command === "plan" && values["detailed-exitcode"] && plan.changes.length) {
        process.exitCode = 2;
      }
    };
    /** Offers a login that can configure the project in place of one that can't. */
    const signInAgain = async (error: unknown): Promise<CalmLensServerClient | undefined> => {
      if (
        command !== "apply" ||
        !stored ||
        stored.scopes?.includes("configure") ||
        !(error instanceof CalmLensError && error.code === "auth/permission-denied") ||
        !canAsk()
      )
        return undefined;
      say(`${style.yellow("This login can't make every change:")} ${describeError(error)}\n`);
      if (!(await confirm("Sign in again with access to configure the project?"))) return undefined;
      const previous = stored;
      stored = await signIn({
        // The project being applied, which the new login has to reach too.
        replaces: { credentials: { ...previous, projectId }, profile: found.profile },
        ...(previous.account
          ? { profile: found.profile }
          : { projectProfile: found.profile ?? "" }),
        apiUrl: values["api-url"] ?? process.env.CALMLENS_BASE_URL ?? previous.apiUrl,
      });
      say(`${style.green("Signed in")} again. Carrying on.\n`);
      return newClient(stored.apiKey, projectId as string);
    };
    try {
      try {
        await run(client);
      } catch (error) {
        const replacement = await signInAgain(error);
        if (!replacement) throw error;
        await run(replacement);
      }
    } catch (error) {
      // Each change is saved on its own, so the ones before a refusal stay.
      const rest = saved
        ? "\nThe changes listed above were saved. Run `calmlens apply` again once that's fixed to make the rest."
        : "";
      if (error instanceof CalmLensError && error.code.endsWith("/revision-conflict"))
        fail(
          `${describeError(error)}\nSomething changed since it was read. Run \`calmlens ${command}\` again to see the latest differences.${rest}`,
          errorCode(error),
        );
      if (error instanceof CalmLensError && error.status === 403 && stored)
        fail(
          `${describeError(error)}\n${
            stored.scopes?.includes("configure")
              ? "Your role in the project doesn't include that. Ask the project's owner for the Configurator role, or set CALMLENS_API_KEY and CALMLENS_PROJECT_ID to use an API key made with the Deploy preset."
              : `This login can't read or change everything the file lists. Run \`calmlens login${profile ? ` --profile ${profile}` : ""}\` and allow it to configure, or ask the project's owner for the Configurator role.`
          }${rest}`,
          errorCode(error),
        );
      fail(
        error instanceof ConfigurationError
          ? error.message
          : `${command === "apply" ? "Apply" : "Plan"} failed: ${describeError(error)}${rest}`,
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
    for (const warning of conversion.warnings) say(`${style.yellow("Warning:")} ${warning}\n`);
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
      for (const failure of result.failed)
        say(`${style.red("Couldn't import")} ${failure.id}: ${failure.code}\n`);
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
        say(`${style.red("Couldn't import")} ${failure.publicId}: ${failure.code}\n`);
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
};

main().catch((error) => fail(describeError(error), errorCode(error)));
