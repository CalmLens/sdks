import { t as CursorPage } from "./Page-CZEyV_4-.js";
import * as zod from "zod";
/**
 * Shared pages: a page on `calmlens.page`, or a customer's own domain, that shows a project's files
 * to people without an account, collects files from them, or both. The page and every file it shows
 * are read through its record on each request, so deleting it, letting it expire or changing who may
 * open it stops all of them. Only content that passed moderation is shown, whatever the project's
 * setting for unmoderated assets. Files people send go through an uploader (Uploader.ts) of the
 * page's own, moderated like any other upload.
 */
export declare const SHARED_PAGE_MAX_SECTIONS = 12;
/** The most assets one section names. */
export declare const SHARED_PAGE_SECTION_MAX_ASSETS = 100;
export declare const SHARED_PAGES_MAX_PER_PROJECT = 1000;
export declare const SHARED_PAGE_DEFAULT_LIFETIME_MS: number;
export declare const SHARED_PAGE_PASSWORD_MIN_LENGTH = 6;
export declare const SHARED_PAGE_PASSWORD_MAX_LENGTH = 128;
export declare const SHARED_PAGE_MAX_DOWNLOAD_LIMIT = 1000000;
export declare const SHARED_PAGE_MAX_ALLOWED_EMAILS = 500;
/** Whether `value` can be a page's readable address: never one that could be a page's token. */
export declare const isSharedPageSlug: (value: string) => boolean;
/** An address, or `@example.com` for everyone at a domain. */
export declare const isAllowedEmailEntry: (value: string) => boolean;
declare const SHARED_PAGE_STATUS_SCHEMA: zod.ZodEnum<{
  active: "active";
  expired: "expired";
}>;
type SharedPageStatus = zod.infer<typeof SHARED_PAGE_STATUS_SCHEMA>;
declare const SHARED_PAGE_SECTION_SCHEMA: zod.ZodObject<{
  title: zod.ZodNullable<zod.ZodString>;
  folderId: zod.ZodNullable<zod.ZodString>;
  includeSubfolders: zod.ZodBoolean;
  assetIds: zod.ZodNullable<zod.ZodArray<zod.ZodString>>;
}, zod.core.$strip>;
type SharedPageSection = zod.infer<typeof SHARED_PAGE_SECTION_SCHEMA>;
declare const SHARED_PAGE_COLLECTION_SCHEMA: zod.ZodObject<{
  folderId: zod.ZodNullable<zod.ZodString>;
  fileCount: zod.ZodNumber;
  lastFileAt: zod.ZodNullable<zod.ZodNumber>;
}, zod.core.$strip>;
type SharedPageCollection = zod.infer<typeof SHARED_PAGE_COLLECTION_SCHEMA>;
declare const SHARED_PAGE_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  projectId: zod.ZodString;
  url: zod.ZodString;
  slug: zod.ZodNullable<zod.ZodString>;
  status: zod.ZodEnum<{
    active: "active";
    expired: "expired";
  }>;
  title: zod.ZodNullable<zod.ZodString>;
  message: zod.ZodNullable<zod.ZodString>;
  coverAssetId: zod.ZodNullable<zod.ZodString>;
  sections: zod.ZodArray<zod.ZodObject<{
    title: zod.ZodNullable<zod.ZodString>;
    folderId: zod.ZodNullable<zod.ZodString>;
    includeSubfolders: zod.ZodBoolean;
    assetIds: zod.ZodNullable<zod.ZodArray<zod.ZodString>>;
  }, zod.core.$strip>>;
  collect: zod.ZodNullable<zod.ZodObject<{
    folderId: zod.ZodNullable<zod.ZodString>;
    fileCount: zod.ZodNumber;
    lastFileAt: zod.ZodNullable<zod.ZodNumber>;
  }, zod.core.$strip>>;
  allowDownload: zod.ZodBoolean;
  maxDownloads: zod.ZodNullable<zod.ZodNumber>;
  notifyCreator: zod.ZodBoolean;
  excludeAiSafetyFlagged: zod.ZodBoolean;
  allowedEmails: zod.ZodNullable<zod.ZodArray<zod.ZodString>>;
  allowAccessRequests: zod.ZodBoolean;
  passwordProtected: zod.ZodBoolean;
  viewCount: zod.ZodNumber;
  downloadCount: zod.ZodNumber;
  lastViewedAt: zod.ZodNullable<zod.ZodNumber>;
  expiresAt: zod.ZodNullable<zod.ZodNumber>;
  createdAt: zod.ZodNumber;
  updatedAt: zod.ZodOptional<zod.ZodNumber>;
}, zod.core.$strip>;
type SharedPage = zod.infer<typeof SHARED_PAGE_SCHEMA>;
declare const SECTION_INPUT_SCHEMA: zod.ZodObject<{
  title: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  folderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  includeSubfolders: zod.ZodOptional<zod.ZodBoolean>;
  assetIds: zod.ZodOptional<zod.ZodNullable<zod.ZodArray<zod.ZodString>>>;
}, zod.core.$strict>;
type SharedPageSectionInput = zod.infer<typeof SECTION_INPUT_SCHEMA>;
declare const COLLECTION_INPUT_SCHEMA: zod.ZodObject<{
  folderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
}, zod.core.$strict>;
type SharedPageCollectionInput = zod.infer<typeof COLLECTION_INPUT_SCHEMA>;
declare const SHARED_PAGE_CREATE_BODY_SCHEMA: zod.ZodObject<{
  sections: zod.ZodOptional<zod.ZodArray<zod.ZodObject<{
    title: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    folderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    includeSubfolders: zod.ZodOptional<zod.ZodBoolean>;
    assetIds: zod.ZodOptional<zod.ZodNullable<zod.ZodArray<zod.ZodString>>>;
  }, zod.core.$strict>>>;
  collect: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
    folderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  }, zod.core.$strict>>>;
  title: zod.ZodOptional<zod.ZodString>;
  message: zod.ZodOptional<zod.ZodString>;
  slug: zod.ZodOptional<zod.ZodString>;
  coverAssetId: zod.ZodOptional<zod.ZodString>;
  allowDownload: zod.ZodOptional<zod.ZodBoolean>;
  maxDownloads: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  notifyCreator: zod.ZodOptional<zod.ZodBoolean>;
  excludeAiSafetyFlagged: zod.ZodOptional<zod.ZodBoolean>;
  allowedEmails: zod.ZodOptional<zod.ZodNullable<zod.ZodArray<zod.ZodString>>>;
  allowAccessRequests: zod.ZodOptional<zod.ZodBoolean>;
  password: zod.ZodOptional<zod.ZodString>;
  expiresAt: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
}, zod.core.$strict>;
type SharedPageCreateBody = zod.infer<typeof SHARED_PAGE_CREATE_BODY_SCHEMA>;
declare const SHARED_PAGE_UPDATE_BODY_SCHEMA: zod.ZodObject<{
  sections: zod.ZodOptional<zod.ZodArray<zod.ZodObject<{
    title: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    folderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    includeSubfolders: zod.ZodOptional<zod.ZodBoolean>;
    assetIds: zod.ZodOptional<zod.ZodNullable<zod.ZodArray<zod.ZodString>>>;
  }, zod.core.$strict>>>;
  collect: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
    folderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  }, zod.core.$strict>>>;
  title: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  message: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  slug: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  coverAssetId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  allowDownload: zod.ZodOptional<zod.ZodBoolean>;
  maxDownloads: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  notifyCreator: zod.ZodOptional<zod.ZodBoolean>;
  excludeAiSafetyFlagged: zod.ZodOptional<zod.ZodBoolean>;
  allowedEmails: zod.ZodOptional<zod.ZodNullable<zod.ZodArray<zod.ZodString>>>;
  allowAccessRequests: zod.ZodOptional<zod.ZodBoolean>;
  password: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  expiresAt: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
}, zod.core.$strict>;
type SharedPageUpdateBody = zod.infer<typeof SHARED_PAGE_UPDATE_BODY_SCHEMA>;
type GetSharedPagesResponse = CursorPage<SharedPage>;
export type { GetSharedPagesResponse, SharedPage, SharedPageCollection, SharedPageCollectionInput, SharedPageCreateBody, SharedPageSection, SharedPageSectionInput, SharedPageStatus, SharedPageUpdateBody };