import { createHash, randomBytes } from "node:crypto";
import type { OAuthClient, TokenFile } from "./OAuthTokens.ts";

export interface AuthorizeOptions {
  client: OAuthClient;
  /** The platform's authorization page. */
  authorizeUrl: string;
  scopes: readonly string[];
  /** Extra authorization parameters, such as Google's `access_type=offline`. */
  params?: Record<string, string>;
  /** Whether to send a PKCE challenge (S256), which Kick requires. */
  pkce?: boolean;
  /** The local port the platform redirects back to: register `http://localhost:<port>/callback`. */
  port: number;
  /** The address the callback server listens on: `0.0.0.0` inside a container. */
  hostname?: string;
  file: TokenFile;
  fetch?: typeof fetch;
  /** Shows the authorization URL to the person running the command. */
  show?: (url: string) => void;
}

const base64Url = (bytes: Buffer) => bytes.toString("base64url");

/**
 * Signs the bot account in once: serves a local callback, waits for the platform to redirect back
 * with a code, exchanges it and saves the tokens. Resolves with the saved scopes.
 */
export const authorize = async (options: AuthorizeOptions): Promise<{ scope: string | null }> => {
  const doFetch = options.fetch ?? fetch;
  const state = base64Url(randomBytes(24));
  const verifier = base64Url(randomBytes(48));
  const redirectUri = `http://localhost:${options.port}/callback`;

  const url = new URL(options.authorizeUrl);
  url.searchParams.set("client_id", options.client.clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", options.scopes.join(" "));
  url.searchParams.set("state", state);
  if (options.pkce) {
    url.searchParams.set(
      "code_challenge",
      base64Url(createHash("sha256").update(verifier).digest()),
    );
    url.searchParams.set("code_challenge_method", "S256");
  }
  for (const [key, value] of Object.entries(options.params ?? {})) {
    url.searchParams.set(key, value);
  }

  const { promise, resolve, reject } = Promise.withResolvers<{ scope: string | null }>();
  const server = Bun.serve({
    port: options.port,
    hostname: options.hostname ?? "127.0.0.1",
    fetch: async (request) => {
      const callback = new URL(request.url);
      if (callback.pathname !== "/callback") return new Response("Not found", { status: 404 });
      if (callback.searchParams.get("state") !== state) {
        return new Response("This sign-in link has expired: run the command again.", {
          status: 400,
        });
      }
      const error = callback.searchParams.get("error");
      const code = callback.searchParams.get("code");
      if (error || !code) {
        reject(new Error(`Authorization was refused: ${error ?? "no code"}`));
        return new Response("Authorization was refused. You can close this tab.", { status: 400 });
      }
      try {
        const response = await doFetch(options.client.tokenUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code,
            redirect_uri: redirectUri,
            client_id: options.client.clientId,
            ...(options.client.clientSecret && { client_secret: options.client.clientSecret }),
            ...(options.pkce && { code_verifier: verifier }),
          }),
        });
        const text = await response.text();
        if (!response.ok) throw new Error(`Token exchange failed with ${response.status}: ${text}`);
        const tokens = JSON.parse(text) as {
          access_token: string;
          refresh_token?: string;
          expires_in?: number;
          scope?: string | string[];
        };
        if (!tokens.refresh_token) {
          throw new Error(
            "The platform returned no refresh token, so the bot couldn't stay signed in.",
          );
        }
        await options.file.write({
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token,
          expiresAt:
            typeof tokens.expires_in === "number" ? Date.now() + tokens.expires_in * 1000 : null,
        });
        const scope = Array.isArray(tokens.scope) ? tokens.scope.join(" ") : (tokens.scope ?? null);
        resolve({ scope });
        return new Response("The bot is signed in. You can close this tab.");
      } catch (exchangeError) {
        reject(exchangeError);
        return new Response("Signing in failed: see the terminal.", { status: 500 });
      }
    },
  });
  const show =
    options.show ??
    ((link: string) =>
      process.stdout.write(`Sign in as the bot account:

  ${link}

`));
  show(url.toString());
  try {
    return await promise;
  } finally {
    // Not forced: the browser still gets the page that says it's done.
    void server.stop();
  }
};
