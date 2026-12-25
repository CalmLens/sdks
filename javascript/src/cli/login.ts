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
import { PLAIN, type Style } from "./style";

// `calmlens login` signs in through the browser with the OAuth device flow and keeps the key it
// receives (a project API key holding part of the person's access) in the user's config directory.

export const DEFAULT_API_URL = "https://api.calmlens.com/v1";

export interface StoredCredentials {
  apiKey: string;
  projectId: string;
  apiUrl: string;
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
    return stored.apiKey && stored.projectId && stored.apiUrl ? stored : undefined;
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

export const login = async (
  options: BrowserApproval & {
    readOnly: boolean;
    /** Also ask to change the project's configuration, which `plan` and `apply` need. */
    configure?: boolean;
    /** The project a configuration file names, to create or choose while approving. */
    project?: string;
    /**
     * The login this one takes over from. It has to be for the same project, or nothing is saved,
     * and its key is revoked once the new one is.
     */
    replaces?: StoredCredentials;
    /** The profile to keep the login under; the default profile when left out. */
    profile?: string;
  },
): Promise<StoredCredentials> => {
  const { replaces } = options;
  // The file's project exists already when a login is replaced, so none is offered to create.
  const project = options.project ?? replaces?.project;
  const approved = await approveInBrowser(options, {
    scope: options.readOnly ? "read" : options.configure ? "read write configure" : "read write",
    ...(options.project !== undefined && { project_name: options.project }),
  });
  const credentials = {
    apiKey: approved.access_token as string,
    projectId: approved.project_id as string,
    apiUrl: options.apiUrl,
    ...(project !== undefined && { project }),
    ...(typeof approved.scope === "string" && { scopes: approved.scope.split(" ") }),
  };
  if (replaces && replaces.projectId !== credentials.projectId) {
    await revoke(credentials.apiUrl, credentials.apiKey);
    throw new Error(
      `You chose project ${credentials.projectId}, but this login is for ${replaces.projectId}. Your login wasn't changed.`,
    );
  }
  await writeCredentials(credentials, options.profile);
  if (replaces) await revoke(replaces.apiUrl, replaces.apiKey);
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
