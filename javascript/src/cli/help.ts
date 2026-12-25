// The CLI's help: the global usage, and each command's own (`calmlens <command> --help` or
// `calmlens help <command>`), both written from one table of commands and options.

export const CLI_COMMANDS = [
  "login",
  "logout",
  "listen",
  "trigger",
  "plan",
  "apply",
  "ping",
  "comments",
  "media",
  "upgrade",
] as const;
export type CliCommand = (typeof CLI_COMMANDS)[number];

/** Commands that call the API with a project's key. */
const PROJECT_COMMANDS = ["listen", "trigger", "plan", "apply", "comments", "media"] as const;
/** Commands whose output `--json` turns into JSON. */
const JSON_COMMANDS = [
  "listen",
  "trigger",
  "plan",
  "apply",
  "ping",
  "comments",
  "media",
  "upgrade",
] as const;

const COMMANDS: Record<CliCommand, { usage: string; description: string }> = {
  login: {
    usage: "calmlens login [--read-only | --configure] [--no-browser] [--profile <name>]",
    description: `Sign in through your browser and choose a project. The CLI keeps the key it
receives, so listen and trigger need no API key or project ID. plan and apply
need --configure, unless the file names its project.`,
  },
  logout: {
    usage: "calmlens logout [--profile <name>]",
    description: "Revoke and forget the key from login.",
  },
  listen: {
    usage: "calmlens listen --forward-to <url> [options]",
    description: `Forward your project's events to a local webhook handler with the same flat
body (id, projectId, actor, type, severity, title, description, resource,
facts, createdAt) and headers (x-calmlens-delivery,
x-calmlens-timestamp, x-calmlens-signature: v1=...) as real deliveries. No
public URL needed. Like real deliveries, network errors, timeouts, 408, 425, 429
and 5xx responses are retried, up to 7 attempts with the same delivery ID, here
after 1, 2, 4, 8, 15 and 30 seconds (longer if Retry-After asks, up to 60).`,
  },
  trigger: {
    usage:
      "calmlens trigger [sexual|violence|self-harm|harassment|hate|criminal-activity|clean] [options]",
    description: `Moderate a harmless test comment so CalmLens creates real events. Every kind
but clean is a test input signed with the project's test input key, which is
free: it isn't billed and uses none of your free uploads. clean sends ordinary
text, moderated and billed as one upload. Copy the key from the API keys page
in the portal; see https://calmlens.com/docs/guides/testing. Without a kind, it
triggers harassment.`,
  },
  plan: {
    usage: "calmlens plan [--config <path>] [--prune] [--detailed-exitcode]",
    description: `Compare calmlens.config.json with the project: its policies (by name, with the
project's policy), uploaders (by key), lenses (by identifier), metadata
fields (by ID) and settings. Prints what apply would change and changes nothing.
A file with a "project" name uses that project's own login.`,
  },
  apply: {
    usage: "calmlens apply [--config <path>] [--prune]",
    description: `Make the changes plan prints. Each is sent with the revision just read, so a
change made meanwhile in the portal or by another deploy is refused, not lost.
If the file names a "project" you haven't signed in to, your browser opens to
create it, or to choose it if it exists.
See https://calmlens.com/docs/guides/configuration-as-code.`,
  },
  ping: {
    usage: "calmlens ping [--count <n>] [--api-url <url>]",
    description: `Time round trips to the API's health check, which needs no API key, and
print each one's time, the server's own time (from Server-Timing) and the
rest, spent outside CalmLens: a baseline for your network.`,
  },
  comments: {
    usage:
      "calmlens comments import --from openweb|disqus|wordpress <file>... [--namespace <name>] [--classify] [--update] [--truncate] [--strict]",
    description: `Import comments into a CalmLens project from an OpenWeb export (CSV; give
each export window's file), a Disqus export (XML) or a WordPress export (WXR),
parents before replies, in batches of up to 1,000 (100 with --classify). Pass
--namespace to import into a thread namespace instead of default. Comments the
project already has are skipped, or corrected with --update. A comment over
5,000 characters stops the import before anything is sent, unless --truncate cuts
it to fit; a comment with no text becomes a deleted placeholder. Progress is
saved beside the first file, so running the same command again after an
interruption carries on where it stopped.`,
  },
  media: {
    usage:
      "calmlens media import --from cloudinary [<file>...] [--folder <folderId>] [--visibility public|private] [--concurrency <n>] [--dry-run]",
    description: `Copy a Cloudinary media library into the project. Give a URL list (one URL a
line) or a CSV with a secure_url or url column, such as a media library export;
with no file, the account is listed through Cloudinary's Admin API, using
CLOUDINARY_URL (or CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and
CLOUDINARY_API_SECRET) from the environment for this run only. Each asset keeps
its folder, its public ID as externalId and its tags, and is moderated like any
upload. Assets the project already has are skipped. Progress is saved after
each batch, so running the same command again carries on where it stopped.`,
  },
  upgrade: {
    usage: "calmlens upgrade [--check]",
    description: `Move the CLI to the latest release the way it was installed: Homebrew, the
install script, or a global npm, pnpm, Yarn or Bun install. In a project's
node_modules, or on Windows without a global package, it prints the command to
run instead.`,
  },
};

interface CliOption {
  flag: string;
  description: string;
  /** The commands that take it; every command when absent. */
  commands?: readonly CliCommand[];
  /** For a command's own help, when it differs from the global description. */
  per?: Partial<Record<CliCommand, string>>;
}

const OPTIONS: CliOption[] = [
  {
    flag: "--forward-to <url>",
    description: "Local webhook URL, e.g. http://localhost:3000/api/webhooks/calmlens",
    commands: ["listen"],
  },
  {
    flag: "--events <types>",
    description: "Comma-separated event types to forward (default: all)",
    commands: ["listen"],
  },
  {
    flag: "--secret <secret>",
    description: "Signing secret (default: $CALMLENS_WEBHOOK_SECRET, or a generated one)",
    commands: ["listen"],
  },
  {
    flag: "--api-key <key>",
    description: "Project API key (default: $CALMLENS_API_KEY, then your login)",
    commands: PROJECT_COMMANDS,
  },
  {
    flag: "--project-id <id>",
    description: "Project ID (default: $CALMLENS_PROJECT_ID, then your login)",
    commands: PROJECT_COMMANDS,
  },
  {
    flag: "--read-only",
    description: "Only allow the CLI to read",
    commands: ["login"],
  },
  {
    flag: "--configure",
    description: "Also ask to change the project's configuration, as plan and apply need",
    commands: ["login"],
  },
  {
    flag: "--no-browser",
    description: "Print the link instead of opening it",
    commands: ["login", "apply"],
  },
  {
    flag: "--test-key <key>",
    description: "Project's test input key (default: $CALMLENS_TEST_INPUT_KEY)",
    commands: ["trigger"],
  },
  {
    flag: "--from <source>",
    description:
      "Where to import from: openweb, disqus or wordpress for comments; cloudinary for media",
    commands: ["comments", "media"],
    per: {
      comments: "The export's format: openweb, disqus or wordpress",
      media: "Where the media comes from: cloudinary",
    },
  },
  {
    flag: "--folder <folderId>",
    description: "The folder to import into (default: the project root)",
    commands: ["media"],
  },
  {
    flag: "--visibility <level>",
    description: "Visibility for imported assets: public or private (default: project default)",
    commands: ["media"],
  },
  {
    flag: "--concurrency <n>",
    description: "Uploads to send at once, 1 to 32 (default: 8)",
    commands: ["media"],
  },
  {
    flag: "--dry-run",
    description: "Parse and count items and folders without calling the API or saving progress",
    commands: ["media"],
  },
  {
    flag: "--namespace <name>",
    description: "Thread namespace to import into (default: default)",
    commands: ["comments"],
  },
  {
    flag: "--classify",
    description:
      "Moderate each imported comment as an upload, billed as one (default: keep each comment's status)",
    commands: ["comments"],
  },
  {
    flag: "--update",
    description:
      "Apply the export's text and status to comments imported before (default: skip them). It never brings back a comment that is down",
    commands: ["comments"],
  },
  {
    flag: "--strict",
    description:
      "Stop before sending if the reader leaves out any entries, including spam or pingbacks. Comments already imported are safe to repeat.",
    commands: ["comments"],
  },
  {
    flag: "--truncate",
    description: "Cut comments over 5,000 characters to fit (default: stop and list them)",
    commands: ["comments"],
  },
  {
    flag: "--env-file <path>",
    description: "Load environment variables from a file, e.g. .env.local",
  },
  {
    flag: "--interval <seconds>",
    description: "Seconds between checks for new events (default: 2)",
    commands: ["listen"],
  },
  {
    flag: "--config <path>",
    description: "The configuration file (default: calmlens.config.json)",
    commands: ["plan", "apply"],
  },
  {
    flag: "--prune",
    description:
      "Also delete uploaders, lenses and metadata fields the file doesn't list (never policies, or a site's avatar uploader and lens)",
    commands: ["plan", "apply"],
  },
  {
    flag: "--api-url <url>",
    description: "API base URL (default: $CALMLENS_BASE_URL or https://api.calmlens.com/v1)",
    commands: ["login", ...PROJECT_COMMANDS, "ping"],
  },
  {
    flag: "--profile <name>",
    description:
      "Use, or sign in to, a named login, so several projects can be signed in at once (default: $CALMLENS_PROFILE, else the default login)",
  },
  {
    flag: "--json",
    description: "Print JSON on stdout and messages on stderr",
    commands: JSON_COMMANDS,
    per: {
      listen: "Print one JSON line per delivery attempt on stdout and messages on stderr",
    },
  },
  {
    flag: "--check",
    description: "Say whether there's a newer version, without installing it",
    commands: ["upgrade"],
  },
  {
    flag: "--count <n>",
    description: "How many round trips (default: 5, up to 100)",
    commands: ["ping"],
  },
  {
    flag: "--detailed-exitcode",
    description: "Exit 0 with no changes, 2 with changes and 1 on an error",
    commands: ["plan"],
  },
  {
    flag: "--log-level <level>",
    description:
      "Log the CLI's API requests to stderr: off, info (retries and failures) or debug (every request) (default: $CALMLENS_LOG, else off)",
    commands: PROJECT_COMMANDS,
  },
  { flag: "-v, --version", description: "Show the CLI version", commands: [] },
  { flag: "-h, --help", description: "Show this help" },
];

const WIDTH = 96;
const FLAG_WIDTH = 23;

/** `text` wrapped to the help's width, each line after the first indented by `indent`. */
const wrap = (text: string, indent: number) => {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && indent + line.length + 1 + word.length > WIDTH) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  lines.push(line);
  return lines.join(`\n${" ".repeat(indent)}`);
};

const listCommands = (commands: readonly CliCommand[]) =>
  commands.length === 1
    ? commands[0]
    : `${commands.slice(0, -1).join(", ")} and ${commands.at(-1)}`;

/** Lowercases a description's first letter, but not an acronym's ("API base URL"). */
const lowerFirst = (text: string) =>
  /^[A-Z][a-z]/.test(text) ? `${text[0].toLowerCase()}${text.slice(1)}` : text;

const optionLine = (flag: string, description: string) =>
  `  ${flag.padEnd(FLAG_WIDTH)}${wrap(description, FLAG_WIDTH + 2)}`;

const indent = (text: string, spaces: number) =>
  text
    .split("\n")
    .map((line) => " ".repeat(spaces) + line)
    .join("\n");

/** The global usage: every command and option. */
export const globalHelp = () =>
  [
    "CalmLens CLI",
    "",
    "Usage:",
    ...CLI_COMMANDS.map((command) => `  ${COMMANDS[command].usage}`),
    "",
    "In a JavaScript project, add it with `npm install --save-dev calmlens` and run it with",
    "`npx calmlens`, so it stays at your project's SDK version. To install it for your whole",
    "machine instead, use `brew install calmlens/sdks/calmlens` (after `brew tap calmlens/sdks",
    "https://github.com/CalmLens/sdks`), the install script at https://calmlens.com/install.sh,",
    "a download from https://github.com/CalmLens/sdks/releases, or `npm install -g calmlens`.",
    "See https://calmlens.com/docs/guides/local-development.",
    "",
    "Commands:",
    ...CLI_COMMANDS.map(
      (command) =>
        `  ${command.padEnd(10)}${indent(COMMANDS[command].description, 12).trimStart()}`,
    ),
    "",
    "Options:",
    ...OPTIONS.map(({ flag, description, commands }) =>
      optionLine(
        flag,
        commands?.length && commands.length < CLI_COMMANDS.length
          ? `For ${listCommands(commands)}: ${lowerFirst(description)}`
          : description,
      ),
    ),
    "",
    "Run `calmlens help <command>` or `calmlens <command> --help` for one command's options.",
    "",
  ].join("\n");

/** One command's usage, description and the options it takes. */
export const commandHelp = (command: CliCommand) =>
  [
    `Usage: ${COMMANDS[command].usage}`,
    "",
    COMMANDS[command].description,
    "",
    "Options:",
    ...OPTIONS.filter(({ commands }) => !commands || commands.includes(command)).map(
      ({ flag, description, per }) => optionLine(flag, per?.[command] ?? description),
    ),
    "",
  ].join("\n");

export const isCliCommand = (value: string | undefined): value is CliCommand =>
  (CLI_COMMANDS as readonly (string | undefined)[]).includes(value);
