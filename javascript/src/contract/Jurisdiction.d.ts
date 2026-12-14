import * as z from "zod";
/** Customer assertions used only for this CDN request. */
export declare const VIEWER_CLAIMS_SCHEMA: z.ZodObject<{
  region: z.ZodOptional<z.ZodEnum<{
    [x: string]: string;
  }>>;
  ageConfirmed: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>;