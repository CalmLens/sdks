import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
  CLI_OAUTH_CLIENT_ID,
  DEVICE_CODE_GRANT_TYPE,
  DEVICE_POLL_INTERVAL_SECONDS,
} from "../contract/AgentAccessConstants.js";
import { fetchAccount } from "./account";
import { PLAIN, type Style } from "./style";

// `calmlens login` signs in through the browser with the OAuth device flow and keeps the key it
// receives in the user's config directory: one that acts as the person in every project they can
// open, within what they approved. Logins from older versions hold one project's key instead.

export const DEFAULT_API_URL = "https://api.calmlens.com/v1";

export interface StoredCredentials {
  apiKey: string;
  /** The one project an older login is for, or the one an account login uses when nothing else says. */
  projectId?: string;
  apiUrl: string;
  /** Signed in to the person's account rather than to one project. */
  account?: true;
  /** The project name of the configuration file `calmlens apply` signed in for. */
  project?: string;
  /** What the person approved (`read`, `write`, `configure`), when CalmLens said. */
  scopes?: string[];
}

/** A profile name: letters, digits, `-` and `_`, as `--profile` and `CALMLENS_PROFILE` take it. */
export const PROFILE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** The profile `plan` and `apply` keep the login of a file's `project` under. */
export const projectProfile = (project: string) =>
  project
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 64)
    .replace(/^-|-$/g, "") ||
  `project-${createHash("sha256").update(project).digest("hex").slice(0, 12)}`;

/**
 * Where a profile's login is kept: `credentials.json` for the default profile, and
 * `credentials-<profile>.json` for a named one, so several projects can be signed in at once.
 */
export const credentialsPath = (profile?: string) => {
  if (profile !== undefined && !PROFILE_PATTERN.test(profile)) {
    throw new Error(
      `"${profile}" isn't a profile name: use letters, digits, - and _, up to 64 characters.`,
    );
  }
  const base =
    process.env.CALMLENS_CONFIG_DIR ??
    (process.platform === "win32"
      ? join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "calmlens")
      : join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "calmlens"));
  return join(base, profile ? `credentials-${profile}.json` : "credentials.json");
};

export const readCredentials = async (profile?: string): Promise<StoredCredentials | undefined> => {
  const path = credentialsPath(profile);
  try {
    const stored = JSON.parse(await readFile(path, "utf8")) as StoredCredentials;
    return stored.apiKey && stored.apiUrl && (stored.account || stored.projectId)
      ? stored
      : undefined;
  } catch {
    return undefined;
  }
};

const writeCredentials = async (credentials: StoredCredentials, profile?: string) => {
  const path = credentialsPath(profile);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, `${JSON.stringify(credentials, null, 2)}\n`, { mode: 0o600 });
  // writeFile keeps an existing file's mode.
  await chmod(path, 0o600);
};

/** The OAuth endpoints sit at the API's origin, beside `/v1`. */
const oauthUrl = (apiUrl: string, path: string) => new URL(path, new URL(apiUrl).origin).toString();

/**
 * Opens an HTTP(S) URL in the default browser. The URL comes from the server, so anything else is
 * refused, and on Windows it goes to the URL handler directly: `cmd /c start` would parse `&` in it
 * as another command.
 */
const openBrowser = (value: string) => {
  let url: string;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return;
    url = parsed.toString();
  } catch {
    return;
  }
  const [command, ...args] =
    process.platform === "darwin"
      ? ["open", url]
      : process.platform === "win32"
        ? ["rundll32", "url.dll,FileProtocolHandler", url]
        : ["xdg-open", url];
  try {
    spawn(command!, args, { stdio: "ignore", detached: true })
      .on("error", () => {})
      .unref();
  } catch {}
};

const post = async (url: string, form: Record<string, string>) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(form),
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, any>;
  return { ok: response.ok, body };
};

const revoke = (apiUrl: string, apiKey: string) =>
  post(oauthUrl(apiUrl, "/oauth/revoke"), { token: apiKey })
    .then((result) => result.ok)
    .catch(() => false);

export interface BrowserApproval {
  apiUrl: string;
  openBrowser: boolean;
  write: (text: string) => void;
  style?: Style;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Runs the OAuth device flow: asks CalmLens for a code, shows it, and waits until the person has
 * typed it on the page and approved. Resolves with the token response.
 */
export const approveInBrowser = async (
  options: BrowserApproval,
  form: Record<string, string>,
  /** Refuses the started request before anyone is asked to approve it. */
  check: (started: Record<string, any>) => void = () => {},
): Promise<Record<string, any>> => {
  const style = options.style ?? PLAIN;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const started = await post(oauthUrl(options.apiUrl, "/oauth/device/code"), {
    client_id: CLI_OAUTH_CLIENT_ID,
    ...form,
  });
  if (!started.ok)
    throw new Error(started.body.error_description ?? "CalmLens didn't start the request.");
  check(started.body);
  const { device_code, user_code, verification_uri } = started.body;
  // The person types the code on the page, so they approve only a request they started here.
  options.write(
    [
      `Your code: ${style.bold(user_code)}`,
      `Enter it at ${style.cyan(verification_uri)}`,
      style.dim("Waiting for approval…"),
      "",
    ].join("\n"),
  );
  if (options.openBrowser) openBrowser(verification_uri);

  let interval = Number(started.body.interval ?? DEVICE_POLL_INTERVAL_SECONDS);
  for (;;) {
    await sleep(interval * 1000);
    const polled = await post(oauthUrl(options.apiUrl, "/oauth/token"), {
      grant_type: DEVICE_CODE_GRANT_TYPE,
      device_code,
      client_id: CLI_OAUTH_CLIENT_ID,
    });
    if (polled.ok) return polled.body;
    if (polled.body.error === "authorization_pending") continue;
    if (polled.body.error === "slow_down") {
      interval += 5;
      continue;
    }
    throw new Error(
      polled.body.error === "access_denied"
        ? "The request was declined."
        : polled.body.error === "expired_token"
          ? "The code expired. Run the command again."
          : (polled.body.error_description ?? "The request failed."),
    );
  }
};

/** The server signs the CLI in to projects only, as CalmLens did before accounts. */
class ProjectSignInOnly extends Error {}

export const login = async (
  options: BrowserApproval & {
    readOnly: boolean;
    /** The project to use when neither the command nor its folder names one. */
    projectId?: string;
    /** The project a configuration file names, for a server that signs in to one project. */
    project?: string;
    /** The older login this one takes over from, which has to be able to open its project. */
    replaces?: { credentials: StoredCredentials; profile?: string };
    /** The profile to keep the login under; the default profile when left out. */
    profile?: string;
    /** Where a login to one project is kept instead, from a server that has no other. */
    projectProfile?: string;
  },
): Promise<StoredCredentials> => {
  const { replaces } = options;
  const scope = options.readOnly ? "read" : "read write configure";
  const approved = await approveInBrowser(options, { scope, account: "true" }, (started) => {
    if (started.account !== true) throw new ProjectSignInOnly();
  }).catch(async (error) => {
    if (!(error instanceof ProjectSignInOnly)) throw error;
    // Two project names can give one profile: neither takes the other's login.
    const kept = options.projectProfile ? await readCredentials(options.projectProfile) : undefined;
    if (kept && !replaces && kept.project !== options.project)
      throw new Error(
        `The "${options.projectProfile}" login is for another project. Pass --profile <name> to keep this one under another name.`,
      );
    return approveInBrowser(options, {
      scope,
      ...(options.project !== undefined && !replaces && { project_name: options.project }),
    });
  });
  const account = approved.account === true;
  const project = options.project ?? replaces?.credentials.project;
  const credentials: StoredCredentials = {
    apiKey: approved.access_token as string,
    apiUrl: options.apiUrl,
    ...(account
      ? { account: true, ...(options.projectId && { projectId: options.projectId }) }
      : {
          projectId: approved.project_id as string,
          ...(project !== undefined && { project }),
        }),
    ...(typeof approved.scope === "string" && { scopes: approved.scope.split(" ") }),
  };
  const refuse = async (message: string): Promise<never> => {
    await revoke(credentials.apiUrl, credentials.apiKey);
    throw new Error(`${message} Your login wasn't changed.`);
  };
  const needed = options.projectId ?? replaces?.credentials.projectId;
  if (needed) {
    if (!account && needed !== credentials.projectId)
      await refuse(`You chose project ${credentials.projectId}, but this login is for ${needed}.`);
    if (account) {
      const { email, projects } = await fetchAccount(credentials).catch((error) =>
        refuse(`Couldn't check your projects: ${(error as Error).message}`),
      );
      if (!projects.some(({ id }) => id === needed))
        await refuse(`${email ?? "That account"} can't open project ${needed}.`);
    }
  }
  const profile = account
    ? options.profile
    : options.projectProfile === undefined
      ? options.profile
      : options.projectProfile || undefined;
  // Signing in again takes the place of the login kept there, whose key would otherwise live on.
  const previous = await readCredentials(profile);
  await writeCredentials(credentials, profile);
  if (previous) await revoke(previous.apiUrl, previous.apiKey);
  if (replaces && credentialsPath(replaces.profile) !== credentialsPath(profile)) {
    await revoke(replaces.credentials.apiUrl, replaces.credentials.apiKey);
    await rm(credentialsPath(replaces.profile), { force: true });
  }
  return credentials;
};

/**
 * Revokes the stored key (it lasts until revoked) and forgets it. `forgotten` means CalmLens
 * couldn't be reached, so the key still works until it's revoked in the portal.
 */
export const logout = async (profile?: string): Promise<"revoked" | "forgotten" | "signed-out"> => {
  const stored = await readCredentials(profile);
  if (!stored) return "signed-out";
  const revoked = await revoke(stored.apiUrl, stored.apiKey);
  await rm(credentialsPath(profile), { force: true });
  return revoked ? "revoked" : "forgotten";
};
