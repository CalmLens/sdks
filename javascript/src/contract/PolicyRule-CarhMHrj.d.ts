import * as zod from "zod";
/**
 * What a policy does with content: deliver it (`allow`), deliver it but mark it so your app
 * reduces its reach (`limit`), keep it off its plain URL so your app limits it to adults
 * (`age-restrict`: `viewerClaims.ageConfirmed: true`), stop delivering it
 * (`block`), or stop delivering it and delete its stored content (`purge`).
 */
declare const POLICY_ACTION_SCHEMA: zod.ZodEnum<{
  "age-restrict": "age-restrict";
  allow: "allow";
  block: "block";
  limit: "limit";
  purge: "purge";
}>;
type PolicyAction = zod.infer<typeof POLICY_ACTION_SCHEMA>;
export { PolicyAction as t };