// Writes author-token.json: tokens the TypeScript signer (`signAuthorToken` in the CalmLens
// repository's packages/shared/src/AuthorToken.ts, which the JS SDK bundles) produces for fixed
// inputs, so the plugin's PHP signer can be checked against it byte for byte. Run from the CalmLens
// repository root after changing the token format:
//   bun sdks/integrations/wordpress/tests/fixtures/author-token.ts
import { join } from "node:path";
import { signAuthorToken } from "../../../../../packages/shared/src/AuthorToken";

const now = 1_765_000_000_000;
const cases = [
  {
    name: "secret key with every claim and characters JSON escapes differently",
    apiKey: "clsk_live_4f7a9c2e1b8d4f60a3e5c7b9d1f2a4c6",
    projectId: "proj_01JDXC4Q8VZ3M7K2N5P9R6T1WY",
    user: {
      id: "wp-user-42",
      name: 'Zoë "Z" O\'Brien / 日本 😀     \t\n\u0001 <b>&amp;</b> \\',
      avatarUrl: "https://secure.gravatar.com/avatar/abc?s=96&d=mm",
      email: "zoe@example.com",
    },
    expiresInSeconds: 3600,
  },
  {
    name: "older key prefix, default lifetime, no avatar or email",
    apiKey: "cl_abcdef1234567890",
    projectId: "proj_01JDXC4Q8VZ3M7K2N5P9R6T1WY",
    user: { id: "7", name: "Sam", avatarUrl: "", email: "" },
  },
  {
    name: "lifetime above the maximum is capped",
    apiKey: "clsk_test_0000000000000000000000000000",
    projectId: "proj_x",
    user: { id: "wp-user-1", name: "admin", avatarUrl: "https://example.com/a.png" },
    expiresInSeconds: 86_400,
  },
];

const fixtures = [];
for (const { name, ...input } of cases) {
  fixtures.push({
    name,
    input: { ...input, now },
    token: await signAuthorToken({ ...input, now }),
  });
}
await Bun.write(
  join(import.meta.dir, "author-token.json"),
  `${JSON.stringify(fixtures, null, 2)}\n`,
);
