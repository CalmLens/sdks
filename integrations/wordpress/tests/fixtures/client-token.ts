// Writes client-token.json: tokens the TypeScript signer (`signClientToken` in the CalmLens
// repository's packages/shared/src/ClientToken.ts, which the JS SDK bundles) produces for fixed
// inputs, so the plugin's PHP signer can be checked against it byte for byte. Run from the CalmLens
// repository root after changing the token format:
//   bun sdks/integrations/wordpress/tests/fixtures/client-token.ts
import { join } from "node:path";
import {
  CLIENT_TOKEN_DEFAULT_TTL_SECONDS,
  CLIENT_TOKEN_MAX_TTL_SECONDS,
  clientTokenKeyPrefix,
  signClientToken,
} from "../../../../../packages/shared/src/ClientToken";

const now = 1_765_000_000_000;
const cases = [
  {
    name: "secret key with every claim and characters JSON escapes differently",
    apiKey: "clsk_live_4f7a9c2e1b8d4f60a3e5c7b9d1f2a4c6",
    projectId: "proj_01JDXC4Q8VZ3M7K2N5P9R6T1WY",
    author: {
      id: "wp-user-42",
      name: 'Zoë "Z" O\'Brien / 日本 😀 \u2028 \u2029 \t\n\u0001 <b>&amp;</b> \\',
      avatarUrl: "https://secure.gravatar.com/avatar/abc?s=96&d=mm",
      email: "zoe@example.com",
    },
    expiresInSeconds: 3600,
  },
  {
    name: "older key prefix, default lifetime, no avatar or email",
    apiKey: "cl_abcdef1234567890",
    projectId: "proj_01JDXC4Q8VZ3M7K2N5P9R6T1WY",
    author: { id: "7", name: "Sam", avatarUrl: "", email: "" },
  },
  {
    name: "lifetime above the maximum is capped",
    apiKey: "clsk_test_0000000000000000000000000000",
    projectId: "proj_x",
    author: { id: "wp-user-1", name: "admin", avatarUrl: "https://example.com/a.png" },
    expiresInSeconds: 86_400,
  },
  {
    name: "verified buyer of a product",
    apiKey: "clsk_live_4f7a9c2e1b8d4f60a3e5c7b9d1f2a4c6",
    projectId: "proj_x",
    author: { id: "wp-user-7", name: "Sam", email: "sam@example.com", verified: ["14"] },
  },
];

const fixtures = [];
for (const { name, ...input } of cases) {
  const ttl = Math.min(
    input.expiresInSeconds ?? CLIENT_TOKEN_DEFAULT_TTL_SECONDS,
    CLIENT_TOKEN_MAX_TTL_SECONDS,
  );
  fixtures.push({
    name,
    input: { ...input, now },
    token: await signClientToken(
      {
        v: 1,
        p: input.projectId,
        k: clientTokenKeyPrefix(input.apiKey),
        e: now + ttl * 1000,
        a: {
          u: input.author.id,
          ...(input.author.name === undefined ? {} : { n: input.author.name }),
          ...(input.author.avatarUrl ? { a: input.author.avatarUrl } : {}),
          ...(input.author.email ? { m: input.author.email } : {}),
          ...(input.author.verified ? { v: input.author.verified } : {}),
        },
      },
      input.apiKey,
    ),
  });
}
await Bun.write(
  join(import.meta.dir, "client-token.json"),
  `${JSON.stringify(fixtures, null, 2)}\n`,
);
