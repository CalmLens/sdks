import "./Asset-BwvExJ_l.js";
import "./Classification-YBLdJwlQ.js";
import * as zod from "zod";
/**
 * What the CDN's `/info` resource returns: an allowlist of the public `Asset`, with its field names
 * and nesting, plus the viewer's `availability`. It is a pick, so fields added to `Asset` never
 * reach it: no moderation, metadata, names, tags or extracted text. A website's `externalUrl` is
 * its page, which the viewer links to; `content.format` tells a spreadsheet from other documents.
 * `altText`, which describes the content, is given only to a viewer who can see that content.
 */
declare const ASSET_INFO_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  projectId: zod.ZodString;
  externalUrl: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  type: zod.ZodEnum<{
    audio: "audio";
    bundle: "bundle";
    file: "file";
    image: "image";
    "multimedia-document": "multimedia-document";
    "plaintext-document": "plaintext-document";
    video: "video";
    website: "website";
  }>;
  altText: zod.ZodNullable<zod.ZodString>;
  content: zod.ZodObject<{
    format: zod.ZodNullable<zod.ZodString>;
    width: zod.ZodNullable<zod.ZodNumber>;
    height: zod.ZodNullable<zod.ZodNumber>;
    durationSeconds: zod.ZodNullable<zod.ZodNumber>;
    pageCount: zod.ZodNullable<zod.ZodNumber>;
    rendered: zod.ZodNullable<zod.ZodObject<{
      kind: zod.ZodEnum<{
        audio: "audio";
        image: "image";
        pdf: "pdf";
        video: "video";
      }>;
      format: zod.ZodString;
      width: zod.ZodNullable<zod.ZodNumber>;
      height: zod.ZodNullable<zod.ZodNumber>;
      peaks: zod.ZodOptional<zod.ZodArray<zod.ZodNumber>>;
    }, zod.core.$strip>>;
    hls: zod.ZodNullable<zod.ZodObject<{
      status: zod.ZodEnum<{
        preparing: "preparing";
        ready: "ready";
        unavailable: "unavailable";
      }>;
      reason: zod.ZodNullable<zod.ZodEnum<{
        "allowance-used": "allowance-used";
        "billing-required": "billing-required";
        "content-not-kept": "content-not-kept";
        "processing-failed": "processing-failed";
        "spend-limit": "spend-limit";
      }>>;
      renditions: zod.ZodArray<zod.ZodObject<{
        kind: zod.ZodEnum<{
          audio: "audio";
          video: "video";
        }>;
        width: zod.ZodNullable<zod.ZodNumber>;
        height: zod.ZodNullable<zod.ZodNumber>;
        bandwidth: zod.ZodNumber;
        codecs: zod.ZodString;
      }, zod.core.$strip>>;
    }, zod.core.$strip>>;
    captions: zod.ZodNullable<zod.ZodObject<{
      language: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strip>>;
    preview: zod.ZodNullable<zod.ZodObject<{
      width: zod.ZodNullable<zod.ZodNumber>;
      height: zod.ZodNullable<zod.ZodNumber>;
      thumbhash: zod.ZodNullable<zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>>;
      averageColor: zod.ZodNullable<zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>>;
    }, zod.core.$strip>>;
  }, zod.core.$strip>;
  availability: zod.ZodEnum<{
    "age-restricted": "age-restricted";
    available: "available";
    unavailable: "unavailable";
  }>;
}, zod.core.$strip>;
type AssetInfo = zod.infer<typeof ASSET_INFO_SCHEMA>;
export type { AssetInfo };