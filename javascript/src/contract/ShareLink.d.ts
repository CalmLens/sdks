import { t as CursorPage } from "./Page-CZEyV_4-.js";
import * as zod from "zod";
/**
 * Share links: a page on `calmlens.page` that shows chosen assets, or a folder, to anyone with its
 * link. The page and every file it shows are read through the link on each request, so deleting the
 * link, letting it expire or changing its password stops all of them. Only content that passed
 * moderation is shown, whatever the project's setting for unmoderated assets.
 */
export declare const SHARE_LINK_MAX_ASSETS = 100;
export declare const SHARE_LINKS_MAX_PER_PROJECT = 1000;
export declare const SHARE_LINK_DEFAULT_LIFETIME_MS: number;
export declare const SHARE_LINK_PASSWORD_MIN_LENGTH = 6;
export declare const SHARE_LINK_PASSWORD_MAX_LENGTH = 128;
export declare const SHARE_LINK_MAX_DOWNLOAD_LIMIT = 1000000;
declare const SHARE_LINK_STATUS_SCHEMA: zod.ZodEnum<{
  active: "active";
  expired: "expired";
}>;
type ShareLinkStatus = zod.infer<typeof SHARE_LINK_STATUS_SCHEMA>;
declare const SHARE_LINK_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  projectId: zod.ZodString;
  url: zod.ZodString;
  status: zod.ZodEnum<{
    active: "active";
    expired: "expired";
  }>;
  title: zod.ZodNullable<zod.ZodString>;
  message: zod.ZodNullable<zod.ZodString>;
  folderId: zod.ZodNullable<zod.ZodString>;
  includeSubfolders: zod.ZodBoolean;
  assetIds: zod.ZodNullable<zod.ZodArray<zod.ZodString>>;
  allowDownload: zod.ZodBoolean;
  maxDownloads: zod.ZodNullable<zod.ZodNumber>;
  notifyCreator: zod.ZodBoolean;
  excludeAiSafetyFlagged: zod.ZodBoolean;
  viewCount: zod.ZodNumber;
  downloadCount: zod.ZodNumber;
  lastViewedAt: zod.ZodNullable<zod.ZodNumber>;
  passwordProtected: zod.ZodBoolean;
  expiresAt: zod.ZodNullable<zod.ZodNumber>;
  createdAt: zod.ZodNumber;
  updatedAt: zod.ZodOptional<zod.ZodNumber>;
}, zod.core.$strip>;
type ShareLink = zod.infer<typeof SHARE_LINK_SCHEMA>;
declare const SHARE_LINK_CREATE_BODY_SCHEMA: zod.ZodObject<{
  folderId: zod.ZodOptional<zod.ZodString>;
  includeSubfolders: zod.ZodOptional<zod.ZodBoolean>;
  assetIds: zod.ZodOptional<zod.ZodArray<zod.ZodString>>;
  title: zod.ZodOptional<zod.ZodString>;
  message: zod.ZodOptional<zod.ZodString>;
  allowDownload: zod.ZodOptional<zod.ZodBoolean>;
  maxDownloads: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  notifyCreator: zod.ZodOptional<zod.ZodBoolean>;
  excludeAiSafetyFlagged: zod.ZodOptional<zod.ZodBoolean>;
  password: zod.ZodOptional<zod.ZodString>;
  expiresAt: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
}, zod.core.$strict>;
type ShareLinkCreateBody = zod.infer<typeof SHARE_LINK_CREATE_BODY_SCHEMA>;
declare const SHARE_LINK_UPDATE_BODY_SCHEMA: zod.ZodObject<{
  title: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  message: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  allowDownload: zod.ZodOptional<zod.ZodBoolean>;
  maxDownloads: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  notifyCreator: zod.ZodOptional<zod.ZodBoolean>;
  excludeAiSafetyFlagged: zod.ZodOptional<zod.ZodBoolean>;
  password: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  expiresAt: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
}, zod.core.$strict>;
type ShareLinkUpdateBody = zod.infer<typeof SHARE_LINK_UPDATE_BODY_SCHEMA>;
type GetShareLinksResponse = CursorPage<ShareLink>;
export type { GetShareLinksResponse, ShareLink, ShareLinkCreateBody, ShareLinkStatus, ShareLinkUpdateBody };