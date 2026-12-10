// The page's calls to its own server (server/api.ts). None of them carry the CalmLens API key.

import type { NewsConfig, Reader } from "../server/api";

export type { NewsConfig, Reader };

const call = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.message ?? body.code), { code: body.code });
  return body as T;
};

export const getSession = () => call<{ reader: Reader | null; readers: Reader[] }>("/api/session");

export const signIn = (readerId: string) =>
  call<{ reader: Reader }>("/api/sign-in", { method: "POST", body: JSON.stringify({ readerId }) });

export const signOut = () => call<{ reader: null }>("/api/sign-out", { method: "POST" });

export const getConfig = () => call<NewsConfig>("/api/config");

/** A commenter token for the signed-in reader, or null when nobody is signed in to the site. */
export const getCommenterToken = async () =>
  (await call<{ token: string | null }>("/api/commenter-token", { method: "POST" })).token;

/** A test code CalmLens always refuses, when the server has the project's test input key. */
export const getTestCode = async () => {
  try {
    return (await call<{ text: string }>("/api/test-code")).text;
  } catch {
    return null;
  }
};
