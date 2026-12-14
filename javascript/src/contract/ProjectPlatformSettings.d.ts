import { u as DiscussionSettings } from "./Discussions-DGBqwAhB.js";
import * as zod from "zod";
export declare const PROJECT_ORIGINS_MAX = 20;
declare const PROJECT_PLATFORM_SETTINGS_SCHEMA: zod.ZodObject<{
  projectId: zod.ZodString;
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
  discussions: zod.ZodObject<{
    enabled: zod.ZodBoolean;
    signIn: zod.ZodObject<{
      sso: zod.ZodBoolean;
      email: zod.ZodBoolean;
    }, zod.core.$strict>;
    premoderation: zod.ZodEnum<{
      all: "all";
      "new-authors": "new-authors";
      off: "off";
    }>;
    newAuthorPosts: zod.ZodNumber;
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
    light: zod.ZodObject<{
      primary: zod.ZodNullable<zod.ZodString>;
      surface: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strict>;
    dark: zod.ZodObject<{
      primary: zod.ZodNullable<zod.ZodString>;
      surface: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strict>;
    radius: zod.ZodNullable<zod.ZodNumber>;
    fontFamily: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strict>;
  createdAt: zod.ZodNumber;
  updatedAt: zod.ZodOptional<zod.ZodNumber>;
  revision: zod.ZodNumber;
}, zod.core.$strip>;
type ProjectPlatformSettings = zod.infer<typeof PROJECT_PLATFORM_SETTINGS_SCHEMA>;
declare const PROJECT_PLATFORM_SETTINGS_UPDATE_BODY_SCHEMA: zod.ZodObject<{
  origins: zod.ZodOptional<zod.ZodArray<zod.ZodString>>;
  defaultFolderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  humanCheck: zod.ZodOptional<zod.ZodEnum<{
    always: "always";
    invisible: "invisible";
    off: "off";
  }>>;
  nativeApps: zod.ZodOptional<zod.ZodBoolean>;
  discussions: zod.ZodOptional<zod.ZodObject<{
    enabled: zod.ZodOptional<zod.ZodBoolean>;
    premoderation: zod.ZodOptional<zod.ZodEnum<{
      all: "all";
      "new-authors": "new-authors";
      off: "off";
    }>>;
    newAuthorPosts: zod.ZodOptional<zod.ZodNumber>;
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
    signIn: zod.ZodOptional<zod.ZodObject<{
      sso: zod.ZodOptional<zod.ZodBoolean>;
      email: zod.ZodOptional<zod.ZodBoolean>;
    }, zod.core.$strict>>;
  }, zod.core.$strict>>;
  theme: zod.ZodOptional<zod.ZodObject<{
    colorScheme: zod.ZodOptional<zod.ZodEnum<{
      auto: "auto";
      dark: "dark";
      light: "light";
    }>>;
    light: zod.ZodOptional<zod.ZodObject<{
      primary: zod.ZodNullable<zod.ZodString>;
      surface: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strict>>;
    dark: zod.ZodOptional<zod.ZodObject<{
      primary: zod.ZodNullable<zod.ZodString>;
      surface: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strict>>;
    radius: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
    fontFamily: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  }, zod.core.$strict>>;
  revision: zod.ZodOptional<zod.ZodNumber>;
}, zod.core.$strict>;
type ProjectPlatformSettingsUpdateBody = zod.infer<typeof PROJECT_PLATFORM_SETTINGS_UPDATE_BODY_SCHEMA>;
type DiscussionSettingsPatch = Partial<Omit<DiscussionSettings, "signIn">> & {
  signIn?: Partial<DiscussionSettings["signIn"]>;
};
export declare const resolveDiscussionSettings: (settings: DiscussionSettingsPatch | undefined, base?: DiscussionSettings) => DiscussionSettings;
export type { ProjectPlatformSettings, ProjectPlatformSettingsUpdateBody };