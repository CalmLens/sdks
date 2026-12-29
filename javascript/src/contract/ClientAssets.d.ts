import { v as AssetType } from "./Asset-CdcAfftz.js";
import * as zod from "zod";
declare const CLIENT_ASSET_KINDS: readonly ["image", "video", "audio", "document", "file"];
type ClientAssetKind = (typeof CLIENT_ASSET_KINDS)[number];
/** Coarse asset kind for client grids and pickers. */
export declare const clientAssetKind: (type: AssetType) => ClientAssetKind;
/** Safe browser projection of an allowed, stored, non-held asset returned for `clct_…` reads. */
declare const CLIENT_ASSET_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  name: zod.ZodString;
  mimeType: zod.ZodString;
  kind: zod.ZodEnum<{
    audio: "audio";
    document: "document";
    file: "file";
    image: "image";
    video: "video";
  }>;
  size: zod.ZodNumber;
  width: zod.ZodNullable<zod.ZodNumber>;
  height: zod.ZodNullable<zod.ZodNumber>;
  folderId: zod.ZodNullable<zod.ZodString>;
  createdAt: zod.ZodNumber;
  visibility: zod.ZodEnum<{
    private: "private";
    public: "public";
  }>;
  url: zod.ZodString;
  previewUrl: zod.ZodNullable<zod.ZodString>;
  altText: zod.ZodNullable<zod.ZodString>;
  status: zod.ZodOptional<zod.ZodEnum<{
    available: "available";
    checking: "checking";
    unavailable: "unavailable";
  }>>;
}, zod.core.$strip>;
type ClientAsset = zod.infer<typeof CLIENT_ASSET_SCHEMA>;
export type { ClientAsset, ClientAssetKind };