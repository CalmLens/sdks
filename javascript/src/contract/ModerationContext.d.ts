import * as zod from "zod";
/** The context a request may send: a description, and up to 20 earlier posts, oldest first. */
declare const MODERATION_CONTEXT_SCHEMA: zod.ZodObject<{
  description: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  items: zod.ZodOptional<zod.ZodArray<zod.ZodObject<{
    assetId: zod.ZodString;
  }, zod.core.$strict>>>;
}, zod.core.$strict>;
type ModerationContext = zod.infer<typeof MODERATION_CONTEXT_SCHEMA>;
/** The context CalmLens used, as stored with an asset and returned by the API. */
declare const USED_MODERATION_CONTEXT_SCHEMA: zod.ZodObject<{
  description: zod.ZodOptional<zod.ZodString>;
  items: zod.ZodArray<zod.ZodObject<{
    assetId: zod.ZodString;
  }, zod.core.$strict>>;
  missingItems: zod.ZodOptional<zod.ZodArray<zod.ZodObject<{
    assetId: zod.ZodString;
  }, zod.core.$strict>>>;
}, zod.core.$strip>;
type UsedModerationContext = zod.infer<typeof USED_MODERATION_CONTEXT_SCHEMA>;
export type { ModerationContext, UsedModerationContext };