import { spawn } from "node:child_process";
import { realpath } from "node:fs/promises";
import { dirname } from "node:path";

const RELEASES_URL = "https://api.github.com/repos/CalmLens/sdks/releases?per_page=100";
const REGISTRY_URL = "https://registry.npmjs.org/calmlens/latest";
const INSTALL_SCRIPT_URL = "https://calmlens.com/install.sh";
const LOOKUP_TIMEOUT_MS = 15_000;

export type InstallMethod =
  "homebrew" | "scoop" | "winget" | "script" | "npm" | "pnpm" | "yarn" | "bun" | "npx" | "project";

export interface Installation {
  method: InstallMethod;
  /** What brings this copy up to date, as someone would type it. */
  command: string;
  /** Run by `calmlens upgrade`. Without it, the command is only printed. */
  run?: { file: string; args: string[] };
  /** For the install script: the directory this copy is in. */
  directory?: string;
}

const command = (method: InstallMethod, file: string, ...args: string[]): Installation => ({
  method,
  command: [file, ...args].join(" "),
  run: { file, args },
});

/** How the CLI at `path` (symbolic links resolved) was installed. */
export const detectInstallation = (path: string, platform = process.platform): Installation => {
  const normalized = path.replaceAll("\\", "/");
  if (normalized.includes("/node_modules/")) {
    if (normalized.includes("/_npx/")) return { method: "npx", command: "npx calmlens@latest" };
    if (normalized.includes("/.bun/install/global/"))
      return command("bun", "bun", "add", "--global", "calmlens@latest");
    if (/\/pnpm\/(?:.*\/)?global\//i.test(normalized))
      return command("pnpm", "pnpm", "add", "--global", "calmlens@latest");
    if (/\/yarn\/(?:data\/)?global\//i.test(normalized))
      return command("yarn", "yarn", "global", "add", "calmlens@latest");
    if (
      /\/lib\/node_modules\/calmlens\//.test(normalized) ||
      /\/(?:npm|nodejs|nvm\/[^/]+)\/node_modules\/calmlens\//i.test(normalized)
    )
      return command("npm", "npm", "install", "--global", "calmlens@latest");
    // The project pins its SDK version, so its owner changes it.
    return { method: "project", command: "npm install --save-dev calmlens@latest" };
  }
  if (normalized.includes("/Cellar/calmlens/"))
    return command("homebrew", "brew", "upgrade", "calmlens/sdks/calmlens");
  if (/\/scoop\/apps\/calmlens\//i.test(normalized))
    return { method: "scoop", command: "scoop update calmlens" };
  if (/\/WinGet\/Packages\//i.test(normalized))
    return { method: "winget", command: "winget upgrade CalmLens.CLI" };
  // Windows locks a running executable, so it can't replace itself.
  if (platform === "win32")
    return { method: "script", command: "irm https://calmlens.com/install.ps1 | iex" };
  return {
    method: "script",
    command: `curl -fsSL ${INSTALL_SCRIPT_URL} | sh`,
    directory: dirname(path),
  };
};

/** The running CLI: the standalone executable itself, or the script Node.js or Bun runs. */
export const currentInstallation = async (): Promise<Installation> => {
  const script = process.argv[1];
  const standalone = !script || script.startsWith("/$bunfs/") || /^[A-Z]:[\\/]~BUN/i.test(script);
  const installation = detectInstallation(await realpath(standalone ? process.execPath : script));
  // A script outside node_modules is a source checkout, not something the install script made.
  return standalone ? installation : { ...installation, directory: undefined };
};

const usesReleases = (method: InstallMethod) =>
  method === "homebrew" || method === "scoop" || method === "winget" || method === "script";

const getJson = async (url: string): Promise<unknown> => {
  const response = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "calmlens-cli" },
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
  return response.json();
};

/** The newest version the installation can move to: npm's, or the newest standalone release. */
export const latestVersion = async (method: InstallMethod): Promise<string> => {
  let latest: unknown;
  if (usesReleases(method)) {
    const releases = (await getJson(RELEASES_URL)) as {
      tag_name: string;
      draft?: boolean;
      prerelease?: boolean;
    }[];
    latest = releases
      .find(
        (release) => release.tag_name.startsWith("cli-v") && !release.draft && !release.prerelease,
      )
      ?.tag_name.slice("cli-v".length);
  } else {
    latest = ((await getJson(REGISTRY_URL)) as { version?: string }).version;
  }
  if (typeof latest !== "string" || !/^\d+\.\d+\.\d+$/.test(latest))
    throw new Error("no released version was found");
  return latest;
};

/** Whether release `candidate` is newer than `current`. */
export const isNewer = (candidate: string, current: string): boolean => {
  const [a, b] = [candidate, current].map((value) => value.split("-")[0].split(".").map(Number));
  for (let index = 0; index < 3; index++) if (a[index] !== b[index]) return a[index] > b[index];
  // A release is newer than its own prereleases.
  return current.includes("-") && !candidate.includes("-");
};

const spawnCommand = (
  file: string,
  args: string[],
  options: { input?: string; env?: NodeJS.ProcessEnv; quiet: boolean },
) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(file, args, {
      env: options.env ?? process.env,
      // npm, pnpm and yarn are .cmd files on Windows, which only a shell runs.
      shell: process.platform === "win32",
      // With --json, stdout is only the result.
      stdio: [
        options.input === undefined ? "inherit" : "pipe",
        options.quiet ? 2 : "inherit",
        "inherit",
      ],
    });
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`${file} exited with ${code ?? "a signal"}`)),
    );
    if (options.input !== undefined) {
      child.stdin?.on("error", () => {});
      child.stdin?.end(options.input);
    }
  });

/** Upgrades the installation to `version`, with whatever installed it. */
export const runUpgrade = async (
  { run, directory }: Installation,
  version: string,
  { quiet = false } = {},
): Promise<void> => {
  if (run) return spawnCommand(run.file, run.args, { quiet });
  if (!directory) throw new Error("this installation can't upgrade itself");
  const response = await fetch(INSTALL_SCRIPT_URL, {
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${INSTALL_SCRIPT_URL} answered ${response.status}`);
  await spawnCommand("sh", ["-s"], {
    input: await response.text(),
    env: { ...process.env, CALMLENS_VERSION: version, CALMLENS_INSTALL_DIR: directory },
    quiet,
  });
};

export const canUpgradeItself = ({ run, directory }: Installation) => Boolean(run || directory);
