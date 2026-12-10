import * as zod from "zod";
declare const AUTHOR_SIGNAL_SCHEMA: zod.ZodObject<{
  kind: zod.ZodEnum<{
    repetition: "repetition";
    velocity: "velocity";
  }>;
  assetId: zod.ZodString;
  reason: zod.ZodString;
  outcome: zod.ZodEnum<{
    none: "none";
    strike: "strike";
    watch: "watch";
  }>;
  createdAt: zod.ZodNumber;
}, zod.core.$strip>;
type AuthorSignal = zod.infer<typeof AUTHOR_SIGNAL_SCHEMA>;
declare const AUTHOR_SCHEMA: zod.ZodObject<{
  authorId: zod.ZodString;
  status: zod.ZodEnum<{
    active: "active";
    banned: "banned";
    suspended: "suspended";
    watched: "watched";
  }>;
  statusUntil: zod.ZodNullable<zod.ZodNumber>;
  statusReason: zod.ZodNullable<zod.ZodString>;
  statusActor: zod.ZodNullable<zod.ZodObject<{
    type: zod.ZodEnum<{
      "api-key": "api-key";
      automated: "automated";
      system: "system";
      user: "user";
    }>;
    id: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strict>>;
  statusChangedAt: zod.ZodNullable<zod.ZodNumber>;
  strikes: zod.ZodNumber;
  lastStrikeAt: zod.ZodNullable<zod.ZodNumber>;
  firstSeenAt: zod.ZodNumber;
  lastSeenAt: zod.ZodNumber;
  revision: zod.ZodNumber;
  site: zod.ZodOptional<zod.ZodObject<{
    siteId: zod.ZodString;
    strikes: zod.ZodNumber;
    firstSeenAt: zod.ZodNumber;
    lastSeenAt: zod.ZodNumber;
  }, zod.core.$strip>>;
}, zod.core.$strip>;
type Author = zod.infer<typeof AUTHOR_SCHEMA>;
declare const AUTHOR_UPDATE_BODY_SCHEMA: zod.ZodObject<{
  status: zod.ZodEnum<{
    active: "active";
    banned: "banned";
    suspended: "suspended";
    watched: "watched";
  }>;
  statusUntil: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  reason: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  revision: zod.ZodOptional<zod.ZodNumber>;
}, zod.core.$strict>;
type AuthorUpdateBody = zod.infer<typeof AUTHOR_UPDATE_BODY_SCHEMA>;
export { AuthorSignal as n, AuthorUpdateBody as r, Author as t };