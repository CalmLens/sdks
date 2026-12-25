// What an account login can reach: `GET /v1/account` lists the person's projects, which is how a
// command finds the project a folder's configuration file names.

export interface AccountProject {
  id: string;
  name: string;
  orgId: string;
}

export interface Account {
  email: string | null;
  scopes: string[];
  expiresAt: number | null;
  projects: AccountProject[];
  /** The organisations the person owns, where they can create projects. */
  organisations: { id: string; name: string }[];
}

interface AccountLogin {
  apiKey: string;
  apiUrl: string;
}

/** A refusal with the code scripts read, as `--json` prints it. */
export class AccountError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const request = async <T>(
  { apiKey, apiUrl }: AccountLogin,
  path: string,
  body?: unknown,
): Promise<T> => {
  const response = await fetch(`${apiUrl.replace(/\/+$/, "")}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "X-Api-Key": apiKey,
      Accept: "application/json",
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, any>;
  if (response.ok) return data as T;
  if (response.status === 401)
    throw new AccountError(
      data.code ?? "auth/unauthenticated",
      "Your login has expired or was revoked. Run `calmlens login` to sign in again.",
    );
  throw new AccountError(
    data.code ?? "cli/error",
    data.message ?? `CalmLens answered with status ${response.status}.`,
  );
};

export const fetchAccount = (login: AccountLogin) => request<Account>(login, "/account");

export const createProject = (login: AccountLogin, project: { name: string; orgId: string }) =>
  request<AccountProject>(login, "/account/projects", project);

/**
 * The project a command means, from the most to the least specific: the folder's configuration
 * file, the login's own default, then the only one there is. `undefined` when nothing says.
 */
export const chooseProject = (
  { projects }: Pick<Account, "projects">,
  file: { projectId?: string; project?: string },
  defaultId?: string,
): AccountProject | undefined => {
  if (file.projectId) {
    const found = projects.find(({ id }) => id === file.projectId);
    if (!found)
      throw new AccountError(
        "cli/project-not-found",
        `Your account can't open project ${file.projectId}, which this folder's configuration file names.`,
      );
    return found;
  }
  if (file.project !== undefined) {
    const named = projects.filter(({ name }) => name.trim() === file.project);
    if (named.length > 1)
      throw new AccountError(
        "cli/ambiguous-project",
        `${named.length} projects are named "${file.project}". Add "projectId" to the configuration file to say which:\n${named.map(({ id }) => `  ${id}`).join("\n")}`,
      );
    return named[0];
  }
  return (
    projects.find(({ id }) => id === defaultId) ?? (projects.length === 1 ? projects[0] : undefined)
  );
};
