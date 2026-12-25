import { execFile } from "node:child_process";
import { access, constants, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { approveInBrowser, type BrowserApproval } from "./login";

// `calmlens keys create`: asks for a project API key, which a person approves in the browser. The
// saved login isn't used and gains nothing: CalmLens makes this one key and hands it over once.

/** The kinds of key the CLI can ask for: the portal's presets, except full access. */
export const KEY_PRESETS = [
  "server-integration",
  "upload-only",
  "discussions",
  "deploy",
  "read-only",
] as const;
export type KeyPreset = (typeof KEY_PRESETS)[number];

export interface CreatedKey {
  apiKey: string;
  projectId: string;
  keyId: string;
  name: string;
}

export const createKey = async (
  options: BrowserApproval & { name: string; preset: KeyPreset; projectId?: string },
): Promise<CreatedKey> => {
  const approved = await approveInBrowser(
    options,
    {
      key_name: options.name,
      key_preset: options.preset,
      ...(options.projectId && { project_id: options.projectId }),
    },
    (started) => {
      // A server that doesn't know key requests would sign the CLI in instead.
      if (started.key_request !== true)
        throw new Error(
          "This CalmLens server can't create keys for the CLI. Create it on the API keys page of the portal.",
        );
    },
  );
  return {
    apiKey: approved.access_token as string,
    projectId: approved.project_id as string,
    keyId: approved.key_id as string,
    name: approved.key_name as string,
  };
};

const readEnvFile = (path: string) =>
  readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });

/** A line that sets `name`, with or without `export`; never a commented one. */
const assignment = (name: string) =>
  new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=(.*)$`, "m");

/** Sets each variable in an env file's text: in place where it's already set, else at the end. */
export const setEnvValues = (text: string, values: Record<string, string>): string => {
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  let lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  for (const [name, value] of Object.entries(values)) {
    const pattern = assignment(name);
    const first = lines.findIndex((line) => pattern.test(line));
    if (first === -1) {
      lines.push(`${name}=${value}`);
      continue;
    }
    const prefix = /^[ \t]*(?:export[ \t]+)?/.exec(lines[first]!)![0];
    lines[first] = `${prefix}${name}=${value}`;
    // Loaders take the last of several, which would bring the old value back.
    lines = lines.filter((line, index) => index <= first || !pattern.test(line));
  }
  return `${lines.join(newline)}${newline}`;
};

/** Whether git would commit the file: it's in a repository that doesn't ignore it. */
const isCommittable = (path: string) =>
  new Promise<boolean>((done) => {
    // Exit 0: ignored. 1: not ignored, or tracked. 128: not a repository. No git: nothing to warn of.
    execFile("git", ["-C", dirname(path), "check-ignore", "--quiet", basename(path)], (error) =>
      done(error?.code === 1),
    );
  });

/** What's worth knowing about an env file before a key goes in it. Throws when it can't be written. */
export const inspectEnvFile = async (path: string) => {
  const full = resolve(path);
  const text = await readEnvFile(full);
  if (text === undefined) {
    const directory = await stat(dirname(full)).catch(() => undefined);
    if (!directory?.isDirectory()) throw new Error(`${dirname(full)} isn't a folder.`);
    await access(dirname(full), constants.W_OK);
  } else await access(full, constants.W_OK);
  const current = assignment("CALMLENS_API_KEY")
    .exec(text ?? "")?.[1]
    ?.trim();
  return {
    hasKey: Boolean(current && current !== '""' && current !== "''"),
    committable: await isCommittable(full),
  };
};

/** Saves the key and its project. A new file is readable by this account alone. */
export const saveKey = async (path: string, key: CreatedKey) => {
  const full = resolve(path);
  await writeFile(
    full,
    setEnvValues((await readEnvFile(full)) ?? "", {
      CALMLENS_API_KEY: key.apiKey,
      CALMLENS_PROJECT_ID: key.projectId,
    }),
    { mode: 0o600 },
  );
};
