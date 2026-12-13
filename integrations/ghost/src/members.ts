import { createPublicKey, type JsonWebKey, verify } from "node:crypto";
import type { Fetch } from "./ghostAdmin.js";

/** A signed-in Ghost member, from the identity token Ghost's members API gives their browser. */
export interface MemberIdentity {
  email: string;
}

interface Jwks {
  keys: (JsonWebKey & { kid?: string })[];
}

const decodePart = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

/**
 * Verifies Ghost member identity tokens: the RS512 JWT `/members/api/session` returns to a
 * signed-in member's browser, signed with the site's key, whose public half Ghost publishes at
 * `/members/.well-known/jwks.json`. The key set is cached and fetched again for an unknown key.
 */
export class MemberIdentityVerifier {
  #jwks: Promise<Jwks> | undefined;
  readonly #siteUrl: string;

  constructor(
    /** The site's public URL, such as `https://example.com`. */
    siteUrl: string,
    readonly fetchImpl: Fetch = fetch,
    readonly now: () => number = Date.now,
  ) {
    this.#siteUrl = siteUrl.replace(/\/+$/, "");
  }

  #keys(refresh: boolean): Promise<Jwks> {
    if (refresh || !this.#jwks) {
      this.#jwks = this.fetchImpl(`${this.#siteUrl}/members/.well-known/jwks.json`).then(
        async (response) => {
          if (!response.ok) throw new Error(`Ghost's key set answered ${response.status}`);
          return (await response.json()) as Jwks;
        },
      );
      this.#jwks.catch(() => {
        this.#jwks = undefined;
      });
    }
    return this.#jwks;
  }

  /** The member the token identifies, or null for a token that isn't valid now. */
  async verify(token: string): Promise<MemberIdentity | null> {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
    let header: { alg?: string; kid?: string };
    let payload: { sub?: unknown; exp?: unknown; nbf?: unknown; iss?: unknown };
    try {
      header = decodePart(headerPart);
      payload = decodePart(payloadPart);
    } catch {
      return null;
    }
    if (header.alg !== "RS512") return null;
    let jwks = await this.#keys(false);
    let key = jwks.keys.find((candidate) => candidate.kid === header.kid);
    if (!key) {
      jwks = await this.#keys(true);
      key = jwks.keys.find((candidate) => candidate.kid === header.kid);
    }
    if (!key) return null;
    const valid = verify(
      "RSA-SHA512",
      Buffer.from(`${headerPart}.${payloadPart}`),
      createPublicKey({ key, format: "jwk" }),
      Buffer.from(signaturePart, "base64url"),
    );
    if (!valid) return null;
    const nowSeconds = this.now() / 1000;
    if (typeof payload.exp !== "number" || payload.exp < nowSeconds) return null;
    if (typeof payload.nbf === "number" && payload.nbf > nowSeconds + 60) return null;
    if (
      payload.iss !== undefined &&
      (typeof payload.iss !== "string" ||
        payload.iss.replace(/\/+$/, "") !== `${this.#siteUrl}/members/api`)
    )
      return null;
    if (typeof payload.sub !== "string" || !payload.sub.includes("@")) return null;
    return { email: payload.sub };
  }
}
