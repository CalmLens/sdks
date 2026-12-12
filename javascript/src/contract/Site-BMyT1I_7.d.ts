import { v as CommentSettings } from "./Comments-8w5P1YJj.js";
import * as zod from "zod";
/**
 * Sites: the websites and apps a project serves directly to their visitors, each with the origins
 * its pages load from. A site is the hub for what its visitors put in: its uploaders and comments
 * (`comments` holds their settings, and `theme` how both look), and the assets and authors they
 * create. Requests from a site's visitors are accepted only from its origins.
 */
declare const SITES_MAX_PER_PROJECT = 50;
declare const SITE_ORIGINS_MAX = 20;
declare const SITE_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  projectId: zod.ZodString;
  name: zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>;
  origins: zod.ZodArray<zod.ZodString>;
  defaultFolderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  humanCheck: zod.ZodEnum<{
    always: "always";
    invisible: "invisible";
    off: "off";
  }>;
  nativeApps: zod.ZodBoolean;
  avatarUploaderId: zod.ZodNullable<zod.ZodString>;
  attachmentUploaderId: zod.ZodNullable<zod.ZodString>;
  comments: zod.ZodObject<{
    enabled: zod.ZodBoolean;
    signIn: zod.ZodObject<{
      sso: zod.ZodBoolean;
      email: zod.ZodBoolean;
    }, zod.core.$strict>;
    premoderation: zod.ZodEnum<{
      all: "all";
      "new-commenters": "new-commenters";
      off: "off";
    }>;
    newCommenterComments: zod.ZodNumber;
    sort: zod.ZodEnum<{
      newest: "newest";
      oldest: "oldest";
      top: "top";
    }>;
    reactions: zod.ZodBoolean;
    replyEmails: zod.ZodBoolean;
    avatarUploads: zod.ZodBoolean;
    attachments: zod.ZodBoolean;
    closeAfterDays: zod.ZodNullable<zod.ZodNumber>;
    branding: zod.ZodBoolean;
  }, zod.core.$strict>;
  theme: zod.ZodObject<{
    colorScheme: zod.ZodEnum<{
      auto: "auto";
      dark: "dark";
      light: "light";
    }>;
    primary: zod.ZodNullable<zod.ZodString>;
    background: zod.ZodNullable<zod.ZodString>;
    surface: zod.ZodNullable<zod.ZodString>;
    radius: zod.ZodNullable<zod.ZodNumber>;
    fontFamily: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strict>;
  createdAt: zod.ZodNumber;
  updatedAt: zod.ZodOptional<zod.ZodNumber>;
  revision: zod.ZodNumber;
}, zod.core.$strip>;
type Site = zod.infer<typeof SITE_SCHEMA>;
declare const SITE_CREATE_BODY_SCHEMA: zod.ZodObject<{
  name: zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>;
  origins: zod.ZodArray<zod.ZodString>;
  defaultFolderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  humanCheck: zod.ZodOptional<zod.ZodEnum<{
    always: "always";
    invisible: "invisible";
    off: "off";
  }>>;
  nativeApps: zod.ZodOptional<zod.ZodBoolean>;
  comments: zod.ZodOptional<zod.ZodObject<{
    enabled: zod.ZodOptional<zod.ZodBoolean>;
    signIn: zod.ZodOptional<zod.ZodObject<{
      sso: zod.ZodBoolean;
      email: zod.ZodBoolean;
    }, zod.core.$strict>>;
    premoderation: zod.ZodOptional<zod.ZodEnum<{
      all: "all";
      "new-commenters": "new-commenters";
      off: "off";
    }>>;
    newCommenterComments: zod.ZodOptional<zod.ZodNumber>;
    sort: zod.ZodOptional<zod.ZodEnum<{
      newest: "newest";
      oldest: "oldest";
      top: "top";
    }>>;
    reactions: zod.ZodOptional<zod.ZodBoolean>;
    replyEmails: zod.ZodOptional<zod.ZodBoolean>;
    avatarUploads: zod.ZodOptional<zod.ZodBoolean>;
    attachments: zod.ZodOptional<zod.ZodBoolean>;
    closeAfterDays: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
    branding: zod.ZodOptional<zod.ZodBoolean>;
  }, zod.core.$strict>>;
  theme: zod.ZodOptional<zod.ZodObject<{
    colorScheme: zod.ZodOptional<zod.ZodEnum<{
      auto: "auto";
      dark: "dark";
      light: "light";
    }>>;
    primary: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    background: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    surface: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    radius: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
    fontFamily: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  }, zod.core.$strict>>;
}, zod.core.$strict>;
type SiteCreateBody = zod.infer<typeof SITE_CREATE_BODY_SCHEMA>;
declare const SITE_UPDATE_BODY_SCHEMA: zod.ZodObject<{
  name: zod.ZodOptional<zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>>;
  origins: zod.ZodOptional<zod.ZodArray<zod.ZodString>>;
  defaultFolderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  humanCheck: zod.ZodOptional<zod.ZodEnum<{
    always: "always";
    invisible: "invisible";
    off: "off";
  }>>;
  nativeApps: zod.ZodOptional<zod.ZodBoolean>;
  comments: zod.ZodOptional<zod.ZodObject<{
    enabled: zod.ZodOptional<zod.ZodBoolean>;
    signIn: zod.ZodOptional<zod.ZodObject<{
      sso: zod.ZodBoolean;
      email: zod.ZodBoolean;
    }, zod.core.$strict>>;
    premoderation: zod.ZodOptional<zod.ZodEnum<{
      all: "all";
      "new-commenters": "new-commenters";
      off: "off";
    }>>;
    newCommenterComments: zod.ZodOptional<zod.ZodNumber>;
    sort: zod.ZodOptional<zod.ZodEnum<{
      newest: "newest";
      oldest: "oldest";
      top: "top";
    }>>;
    reactions: zod.ZodOptional<zod.ZodBoolean>;
    replyEmails: zod.ZodOptional<zod.ZodBoolean>;
    avatarUploads: zod.ZodOptional<zod.ZodBoolean>;
    attachments: zod.ZodOptional<zod.ZodBoolean>;
    closeAfterDays: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
    branding: zod.ZodOptional<zod.ZodBoolean>;
  }, zod.core.$strict>>;
  theme: zod.ZodOptional<zod.ZodObject<{
    colorScheme: zod.ZodOptional<zod.ZodEnum<{
      auto: "auto";
      dark: "dark";
      light: "light";
    }>>;
    primary: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    background: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    surface: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    radius: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
    fontFamily: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  }, zod.core.$strict>>;
  revision: zod.ZodOptional<zod.ZodNumber>;
}, zod.core.$strict>;
type SiteUpdateBody = zod.infer<typeof SITE_UPDATE_BODY_SCHEMA>;
declare const resolveCommentSettings: (settings: Partial<CommentSettings> | undefined, base?: CommentSettings) => CommentSettings;
export { SiteUpdateBody as a, SiteCreateBody as i, SITE_ORIGINS_MAX as n, resolveCommentSettings as o, Site as r, SITES_MAX_PER_PROJECT as t };