// The CLI's help: the global usage, and each command's own (`calmlens <command> --help` or
// `calmlens help <command>`), both written from one table of commands and options.
import { PLAIN, type Style } from "./style";

export const CLI_COMMANDS = [
  "login",
  "logout",
  "whoami",
  "projects",
  "keys",
  "plan",
  "apply",
  "listen",
  "trigger",
  "comments",
  "media",
  "ping",
  "upgrade",
  "completion",
] as const;
export type CliCommand = (typeof CLI_COMMANDS)[number];

/** Commands that call the API with a project's key. */
const PROJECT_COMMANDS = [
  "whoami",
  "listen",
  "trigger",
  "plan",
  "apply",
  "comments",
  "media",
] as const;
/** Commands whose output `--json` turns into JSON. */
const JSON_COMMANDS = [
  "whoami",
  "projects",
  "keys",
  "listen",
  "trigger",
  "plan",
  "apply",
  "ping",
  "comments",
  "media",
  "upgrade",
] as const;

interface CliCommandHelp {
  usage: string;
  /** What the command does, on one line of the global help. */
  summary: string;
  description: string;
  examples?: string[];
}

const COMMANDS: Record<CliCommand, CliCommandHelp> = {
  login: {
    usage: "calmlens login [--read-only] [--project-id <id>] [--no-browser] [--profile <name>]",
    summary: "Sign in to your account through your browser",
    examples: ["calmlens login", "calmlens login --read-only --profile work"],
    description: `Sign in to your CalmLens account through your browser, where you choose what the
CLI may do. It then works in every project you can open. A command uses the
project in --project-id, else the one calmlens.config.json names in the folder
you run it in, else the login's own --project-id, else your only project.`,
  },
  projects: {
    usage: "calmlens projects [--profile <name>] [--json]",
    summary: "List the projects you can open",
    description: `List the projects your account can open, with their IDs. A star marks the one
commands here use.`,
  },
  logout: {
    usage: "calmlens logout [--profile <name>]",
    summary: "Sign out and revoke the login's key",
    description: "Revoke and forget the key from login.",
  },
  listen: {
    usage: "calmlens listen --forward-to <url> [options]",
    summary: "Forward your project's events to a local webhook handler",
    examples: ["calmlens listen --forward-to http://localhost:3000/api/webhooks/calmlens"],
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
    summary: "Moderate a test input, so your project gets real events",
    examples: ["calmlens trigger hate", "calmlens trigger clean"],
    description: `Moderate a harmless test comment so CalmLens creates real events. Every kind
but clean is a test input signed with the project's test input key, which is
free: it isn't billed and uses none of your free uploads. clean sends ordinary
text, moderated and billed as one upload. Copy the key from the API keys page
in the portal; see https://calmlens.com/docs/guides/testing. Without a kind, it
triggers harassment.`,
  },
  plan: {
    usage: "calmlens plan [--config <path>] [--prune] [--detailed-exitcode]",
    summary: "Show what apply would change, without changing anything",
    examples: ["calmlens plan", "calmlens plan --json --detailed-exitcode"],
    description: `Compare calmlens.config.json with the project: its policies (by name, with the
project's policy), uploaders (by key), lenses (by identifier), metadata
fields (by ID) and settings. Prints what apply would change and changes nothing.
A file with a "project" name is compared with your project of that name.`,
  },
  apply: {
    usage: "calmlens apply [--config <path>] [--prune] [--yes]",
    summary: "Make the project match calmlens.config.json",
    examples: ["calmlens apply", "calmlens apply --prune --yes"],
    description: `Make the changes plan prints. Each is sent with the revision just read, so a
change made meanwhile in the portal or by another deploy is refused, not lost.
If you aren't signed in, your browser opens first. If you have no project with
the file's "project" name, it asks before it creates one. In a terminal, it asks
before it deletes anything.
See https://calmlens.com/docs/guides/configuration-as-code.`,
  },
  ping: {
    usage: "calmlens ping [--count <n>] [--api-url <url>]",
    summary: "Time round trips to the API",
    description: `Time round trips to the API's health check, which needs no API key, and
print each one's time, the server's own time (from Server-Timing) and the
rest, spent outside CalmLens: a baseline for your network.`,
  },
  comments: {
    usage:
      "calmlens comments import --from openweb|disqus|wordpress <file>... [--namespace <name>] [--classify] [--update] [--truncate] [--strict]",
    summary: "Import comments from OpenWeb, Disqus or WordPress",
    examples: ["calmlens comments import --from disqus export.xml"],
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
    summary: "Import a Cloudinary media library",
    examples: ["calmlens media import --from cloudinary assets.csv --dry-run"],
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
    summary: "Move the CLI to the latest release",
    description: `Move the CLI to the latest release the way it was installed: Homebrew, the
install script, or a global npm, pnpm, Yarn or Bun install. In a project's
node_modules, or on Windows without a global package, it prints the command to
run instead.`,
  },
  whoami: {
    usage: "calmlens whoami [--profile <name>] [--json]",
    summary: "Show the project and login commands use",
    description: `Show the project, login and API that commands here use, check that the key still
works, and link to the portal pages where you copy an API key and a webhook
secret for your own server. It never prints a key.`,
  },
  keys: {
    usage:
      "calmlens keys create (--save-to <path> | --print) [--preset <preset>] [--name <name>] [--project-id <id>]",
    summary: "Create an API key for your server, approved in your browser",
    description: `Create a project API key and save it with the project ID, as CALMLENS_API_KEY and
CALMLENS_PROJECT_ID, in an env file. Your browser opens to show what the key can
do, and nothing is created until you approve it. You need permission to manage
the project's API keys. The key is an ordinary one: it keeps working after
calmlens logout, and is revoked on the API keys page.`,
    examples: [
      "calmlens keys create --save-to .env.local",
      'calmlens keys create --preset deploy --name "GitHub Actions" --print',
    ],
  },
  completion: {
    usage: "calmlens completion bash|zsh|fish",
    summary: "Print a script that completes commands in your shell",
    description: `Print a completion script. Load it from your shell's startup file, or for fish
save it to ~/.config/fish/completions/calmlens.fish.`,
    examples: ['eval "$(calmlens completion zsh)"', 'eval "$(calmlens completion bash)"'],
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
    description: "API key (default: $CALMLENS_API_KEY, then your login)",
    commands: PROJECT_COMMANDS,
  },
  {
    flag: "--project-id <id>",
    description:
      "Project ID (default: $CALMLENS_PROJECT_ID, then calmlens.config.json's, then your login's)",
    commands: [...PROJECT_COMMANDS, "keys", "login"],
    per: {
      login: "The project to use when neither the command nor its folder names one",
      keys: "The project to create it in (default: this folder's, else you choose in the browser)",
    },
  },
  {
    flag: "--save-to <path>",
    description: "The env file to save the key in, e.g. .env.local",
    commands: ["keys"],
  },
  {
    flag: "--print",
    description: "Print the key instead of saving it",
    commands: ["keys"],
  },
  {
    flag: "--preset <preset>",
    description:
      "What the key can do: server-integration, upload-only, discussions, deploy or read-only (default: server-integration)",
    commands: ["keys"],
  },
  {
    flag: "--name <name>",
    description: "The key's name on the API keys page (default: this folder's name)",
    commands: ["keys"],
  },
  {
    flag: "--read-only",
    description: "Only allow the CLI to read",
    commands: ["login"],
  },
  {
    flag: "--configure",
    description: "Not needed: every login asks for this now, unless it's --read-only",
    commands: ["login"],
  },
  {
    flag: "--no-browser",
    description: "Print the link instead of opening it",
    commands: ["login", "apply", "keys"],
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
    commands: ["login", "keys", ...PROJECT_COMMANDS, "ping"],
  },
  {
    flag: "--profile <name>",
    description:
      "Use, or sign in to, a named login, such as another account's (default: $CALMLENS_PROFILE, else the default login)",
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
  {
    flag: "-y, --yes",
    description: "Don't ask before deleting what --prune removes",
    commands: ["apply", "keys"],
    per: { keys: "Replace a key the file already has, and save to a file git doesn't ignore" },
  },
  { flag: "--no-color", description: "Don't colour the output (also: set $NO_COLOR)" },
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

const optionLine = (flag: string, description: string, style: Style) =>
  `  ${style.cyan(flag.padEnd(FLAG_WIDTH))}${wrap(description, FLAG_WIDTH + 2)}`;

/** The options a command takes, as `parseArgs` names them. */
export const commandOptions = (command: CliCommand): { name: string; takesValue: boolean }[] =>
  OPTIONS.filter(({ commands }) => !commands || commands.includes(command)).map(({ flag }) => ({
    name: /--([a-z-]+)/.exec(flag)![1]!,
    takesValue: flag.includes("<"),
  }));

export const commandSummary = (command: CliCommand) => COMMANDS[command].summary;

const COMMAND_WIDTH = 12;

/** The global usage: what each command is for, and the options every command takes. */
export const globalHelp = (style: Style = PLAIN) =>
  [
    "Test webhooks, keep a project's configuration in a file, and import content into CalmLens.",
    "",
    style.bold("Usage"),
    "  calmlens <command> [options]",
    "",
    style.bold("Commands"),
    ...CLI_COMMANDS.map(
      (command) => `  ${style.cyan(command.padEnd(COMMAND_WIDTH))}${COMMANDS[command].summary}`,
    ),
    "",
    style.bold("Options"),
    ...OPTIONS.filter(({ commands }) => !commands?.length).map(({ flag, description }) =>
      optionLine(flag, description, style),
    ),
    "",
    "Run `calmlens help <command>` for a command's own options and examples.",
    "Docs: https://calmlens.com/docs/cli",
    "",
  ].join("\n");

/** One command's usage, description, examples and the options it takes. */
export const commandHelp = (command: CliCommand, style: Style = PLAIN) => {
  const { usage, description, examples } = COMMANDS[command];
  return [
    description,
    "",
    style.bold("Usage"),
    `  ${usage}`,
    "",
    ...(examples ? [style.bold("Examples"), ...examples.map((example) => `  ${example}`), ""] : []),
    style.bold("Options"),
    ...OPTIONS.filter(({ commands }) => !commands || commands.includes(command)).map(
      ({ flag, description, per }) => optionLine(flag, per?.[command] ?? description, style),
    ),
    "",
  ].join("\n");
};

export const isCliCommand = (value: string | undefined): value is CliCommand =>
  (CLI_COMMANDS as readonly (string | undefined)[]).includes(value);
