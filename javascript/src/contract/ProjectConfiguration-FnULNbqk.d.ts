import "./Classification-YBLdJwlQ.js";
import "./SharedConstants-nmG_MDER.js";
import "./Uploader-Cogie8iU.js";
import * as zod from "zod";
declare const PUBLIC_UPLOADER_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  projectId: zod.ZodString;
  siteId: zod.ZodString;
  createdByUserId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  key: zod.ZodString;
  revision: zod.ZodNumber;
  name: zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>;
  access: zod.ZodEnum<{
    anyone: "anyone";
    token: "token";
  }>;
  enabled: zod.ZodBoolean;
  allowedContentTypes: zod.ZodOptional<zod.ZodNullable<zod.ZodArray<zod.ZodString>>>;
  maxSizeInBytes: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  folderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  policyId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  visibility: zod.ZodEnum<{
    private: "private";
    public: "public";
  }>;
  processingOptions: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
    retainContent: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
    storeSensitiveMetadata: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
    features: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
      ocr: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      personDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      faceDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
        ageEstimation: zod.ZodOptional<zod.ZodBoolean>;
      }, zod.core.$strict>>>;
      linkDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      aiGeneratedDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      streaming: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      autoTagging: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
    }, zod.core.$strict>>>;
  }, zod.core.$strict>>>;
  revealDecision: zod.ZodBoolean;
  allowOverwrite: zod.ZodBoolean;
  dailyUploadLimit: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  createdAt: zod.ZodNumber;
  updatedAt: zod.ZodOptional<zod.ZodNumber>;
}, zod.core.$strip>;
/**
 * One uploader in an ensure-uploaders request: its whole definition, addressed by key. Fields
 * left out take their defaults, so an uploader matches what was sent.
 */
declare const ENSURE_UPLOADER_SCHEMA: zod.ZodObject<{
  key: zod.ZodString;
  revision: zod.ZodOptional<zod.ZodNumber>;
  siteId: zod.ZodString;
  name: zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>;
  access: zod.ZodDefault<zod.ZodEnum<{
    anyone: "anyone";
    token: "token";
  }>>;
  enabled: zod.ZodDefault<zod.ZodBoolean>;
  allowedContentTypes: zod.ZodOptional<zod.ZodNullable<zod.ZodArray<zod.ZodString>>>;
  maxSizeInBytes: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  folderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  policyId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  visibility: zod.ZodDefault<zod.ZodEnum<{
    private: "private";
    public: "public";
  }>>;
  processingOptions: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
    retainContent: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
    storeSensitiveMetadata: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
    features: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
      ocr: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      personDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      faceDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
        ageEstimation: zod.ZodOptional<zod.ZodBoolean>;
      }, zod.core.$strict>>>;
      linkDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      aiGeneratedDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      streaming: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      autoTagging: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
    }, zod.core.$strict>>>;
  }, zod.core.$strict>>>;
  revealDecision: zod.ZodDefault<zod.ZodBoolean>;
  allowOverwrite: zod.ZodDefault<zod.ZodBoolean>;
  dailyUploadLimit: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
}, zod.core.$strict>;
type EnsureUploaderInput = zod.input<typeof ENSURE_UPLOADER_SCHEMA>;
/**
 * The settings the project settings endpoints read and replace. Its policy and metadata fields have
 * their own endpoints, so they aren't listed here.
 */
declare const PUBLIC_PROJECT_SETTINGS_SCHEMA: zod.ZodObject<{
  retainContent: zod.ZodDefault<zod.ZodBoolean>;
  blockUnmoderatedAssets: zod.ZodDefault<zod.ZodBoolean>;
  trashRetentionDays: zod.ZodDefault<zod.ZodNumber>;
  storeSensitiveMetadata: zod.ZodDefault<zod.ZodBoolean>;
  streamingEnabled: zod.ZodDefault<zod.ZodBoolean>;
  autoTaggingEnabled: zod.ZodDefault<zod.ZodBoolean>;
  aiMediaSearchEnabled: zod.ZodDefault<zod.ZodBoolean>;
  remoteUrlRule: zod.ZodDefault<zod.ZodNullable<zod.ZodObject<{
    mode: zod.ZodEnum<{
      allow: "allow";
      deny: "deny";
    }>;
    domains: zod.ZodArray<zod.ZodString>;
  }, zod.core.$strip>>>;
  unsignedTransforms: zod.ZodDefault<zod.ZodObject<{
    widths: zod.ZodArray<zod.ZodNumber>;
    heights: zod.ZodArray<zod.ZodNumber>;
  }, zod.core.$strict>>;
  humanReview: zod.ZodDefault<zod.ZodObject<{
    allowedSamplePercent: zod.ZodDefault<zod.ZodNumber>;
    restrictedSamplePercent: zod.ZodDefault<zod.ZodNumber>;
    uncertaintyMarginPercent: zod.ZodDefault<zod.ZodNumber>;
    reviewMissingEvidence: zod.ZodDefault<zod.ZodBoolean>;
  }, zod.core.$strict>>;
  authorRules: zod.ZodDefault<zod.ZodObject<{
    enabled: zod.ZodBoolean;
    strikes: zod.ZodNumber;
    windowDays: zod.ZodNumber;
    status: zod.ZodEnum<{
      suspended: "suspended";
      watched: "watched";
    }>;
    durationDays: zod.ZodNumber;
  }, zod.core.$strict>>;
  authorSignals: zod.ZodDefault<zod.ZodObject<{
    velocity: zod.ZodObject<{
      effect: zod.ZodEnum<{
        strike: "strike";
        watch: "watch";
      }>;
      durationDays: zod.ZodNumber;
      enabled: zod.ZodBoolean;
      uploads: zod.ZodNumber;
      windowMinutes: zod.ZodNumber;
    }, zod.core.$strict>;
    repetition: zod.ZodObject<{
      effect: zod.ZodEnum<{
        strike: "strike";
        watch: "watch";
      }>;
      durationDays: zod.ZodNumber;
      enabled: zod.ZodBoolean;
      copies: zod.ZodNumber;
      windowHours: zod.ZodNumber;
      acrossAuthors: zod.ZodBoolean;
    }, zod.core.$strict>;
  }, zod.core.$strict>>;
}, zod.core.$strict>;
type PublicProjectSettings = zod.infer<typeof PUBLIC_PROJECT_SETTINGS_SCHEMA>;
declare const PROJECT_SETTINGS_RESOURCE_SCHEMA: zod.ZodObject<{
  projectId: zod.ZodString;
  revision: zod.ZodNumber;
  settings: zod.ZodObject<{
    retainContent: zod.ZodDefault<zod.ZodBoolean>;
    blockUnmoderatedAssets: zod.ZodDefault<zod.ZodBoolean>;
    trashRetentionDays: zod.ZodDefault<zod.ZodNumber>;
    storeSensitiveMetadata: zod.ZodDefault<zod.ZodBoolean>;
    streamingEnabled: zod.ZodDefault<zod.ZodBoolean>;
    autoTaggingEnabled: zod.ZodDefault<zod.ZodBoolean>;
    aiMediaSearchEnabled: zod.ZodDefault<zod.ZodBoolean>;
    remoteUrlRule: zod.ZodDefault<zod.ZodNullable<zod.ZodObject<{
      mode: zod.ZodEnum<{
        allow: "allow";
        deny: "deny";
      }>;
      domains: zod.ZodArray<zod.ZodString>;
    }, zod.core.$strip>>>;
    unsignedTransforms: zod.ZodDefault<zod.ZodObject<{
      widths: zod.ZodArray<zod.ZodNumber>;
      heights: zod.ZodArray<zod.ZodNumber>;
    }, zod.core.$strict>>;
    humanReview: zod.ZodDefault<zod.ZodObject<{
      allowedSamplePercent: zod.ZodDefault<zod.ZodNumber>;
      restrictedSamplePercent: zod.ZodDefault<zod.ZodNumber>;
      uncertaintyMarginPercent: zod.ZodDefault<zod.ZodNumber>;
      reviewMissingEvidence: zod.ZodDefault<zod.ZodBoolean>;
    }, zod.core.$strict>>;
    authorRules: zod.ZodDefault<zod.ZodObject<{
      enabled: zod.ZodBoolean;
      strikes: zod.ZodNumber;
      windowDays: zod.ZodNumber;
      status: zod.ZodEnum<{
        suspended: "suspended";
        watched: "watched";
      }>;
      durationDays: zod.ZodNumber;
    }, zod.core.$strict>>;
    authorSignals: zod.ZodDefault<zod.ZodObject<{
      velocity: zod.ZodObject<{
        effect: zod.ZodEnum<{
          strike: "strike";
          watch: "watch";
        }>;
        durationDays: zod.ZodNumber;
        enabled: zod.ZodBoolean;
        uploads: zod.ZodNumber;
        windowMinutes: zod.ZodNumber;
      }, zod.core.$strict>;
      repetition: zod.ZodObject<{
        effect: zod.ZodEnum<{
          strike: "strike";
          watch: "watch";
        }>;
        durationDays: zod.ZodNumber;
        enabled: zod.ZodBoolean;
        copies: zod.ZodNumber;
        windowHours: zod.ZodNumber;
        acrossAuthors: zod.ZodBoolean;
      }, zod.core.$strict>;
    }, zod.core.$strict>>;
  }, zod.core.$strict>;
}, zod.core.$strip>;
type ProjectSettingsResource = zod.infer<typeof PROJECT_SETTINGS_RESOURCE_SCHEMA>;
declare const PUT_PROJECT_SETTINGS_BODY_SCHEMA: zod.ZodObject<{
  revision: zod.ZodOptional<zod.ZodNumber>;
  settings: zod.ZodObject<{
    retainContent: zod.ZodDefault<zod.ZodBoolean>;
    blockUnmoderatedAssets: zod.ZodDefault<zod.ZodBoolean>;
    trashRetentionDays: zod.ZodDefault<zod.ZodNumber>;
    storeSensitiveMetadata: zod.ZodDefault<zod.ZodBoolean>;
    streamingEnabled: zod.ZodDefault<zod.ZodBoolean>;
    autoTaggingEnabled: zod.ZodDefault<zod.ZodBoolean>;
    aiMediaSearchEnabled: zod.ZodDefault<zod.ZodBoolean>;
    remoteUrlRule: zod.ZodDefault<zod.ZodNullable<zod.ZodObject<{
      mode: zod.ZodEnum<{
        allow: "allow";
        deny: "deny";
      }>;
      domains: zod.ZodArray<zod.ZodString>;
    }, zod.core.$strip>>>;
    unsignedTransforms: zod.ZodDefault<zod.ZodObject<{
      widths: zod.ZodArray<zod.ZodNumber>;
      heights: zod.ZodArray<zod.ZodNumber>;
    }, zod.core.$strict>>;
    humanReview: zod.ZodDefault<zod.ZodObject<{
      allowedSamplePercent: zod.ZodDefault<zod.ZodNumber>;
      restrictedSamplePercent: zod.ZodDefault<zod.ZodNumber>;
      uncertaintyMarginPercent: zod.ZodDefault<zod.ZodNumber>;
      reviewMissingEvidence: zod.ZodDefault<zod.ZodBoolean>;
    }, zod.core.$strict>>;
    authorRules: zod.ZodDefault<zod.ZodObject<{
      enabled: zod.ZodBoolean;
      strikes: zod.ZodNumber;
      windowDays: zod.ZodNumber;
      status: zod.ZodEnum<{
        suspended: "suspended";
        watched: "watched";
      }>;
      durationDays: zod.ZodNumber;
    }, zod.core.$strict>>;
    authorSignals: zod.ZodDefault<zod.ZodObject<{
      velocity: zod.ZodObject<{
        effect: zod.ZodEnum<{
          strike: "strike";
          watch: "watch";
        }>;
        durationDays: zod.ZodNumber;
        enabled: zod.ZodBoolean;
        uploads: zod.ZodNumber;
        windowMinutes: zod.ZodNumber;
      }, zod.core.$strict>;
      repetition: zod.ZodObject<{
        effect: zod.ZodEnum<{
          strike: "strike";
          watch: "watch";
        }>;
        durationDays: zod.ZodNumber;
        enabled: zod.ZodBoolean;
        copies: zod.ZodNumber;
        windowHours: zod.ZodNumber;
        acrossAuthors: zod.ZodBoolean;
      }, zod.core.$strict>;
    }, zod.core.$strict>>;
  }, zod.core.$strict>;
  searchIndexingBudgetUnits: zod.ZodOptional<zod.ZodNumber>;
}, zod.core.$strict>;
type PutProjectSettingsBody = zod.input<typeof PUT_PROJECT_SETTINGS_BODY_SCHEMA>;
declare const PATCH_PROJECT_SETTINGS_BODY_SCHEMA: zod.ZodObject<{
  revision: zod.ZodOptional<zod.ZodNumber>;
  searchIndexingBudgetUnits: zod.ZodOptional<zod.ZodNumber>;
  settings: zod.ZodType<{
    retainContent?: boolean | null | undefined;
    blockUnmoderatedAssets?: boolean | null | undefined;
    trashRetentionDays?: number | null | undefined;
    storeSensitiveMetadata?: boolean | null | undefined;
    streamingEnabled?: boolean | null | undefined;
    autoTaggingEnabled?: boolean | null | undefined;
    aiMediaSearchEnabled?: boolean | null | undefined;
    remoteUrlRule?: {
      mode?: "allow" | "deny" | null | undefined;
      domains?: string[] | null | undefined;
    } | null | undefined;
    unsignedTransforms?: {
      widths?: number[] | null | undefined;
      heights?: number[] | null | undefined;
    } | null | undefined;
    humanReview?: {
      allowedSamplePercent?: number | null | undefined;
      restrictedSamplePercent?: number | null | undefined;
      uncertaintyMarginPercent?: number | null | undefined;
      reviewMissingEvidence?: boolean | null | undefined;
    } | null | undefined;
    authorRules?: {
      enabled?: boolean | null | undefined;
      strikes?: number | null | undefined;
      windowDays?: number | null | undefined;
      status?: "suspended" | "watched" | null | undefined;
      durationDays?: number | null | undefined;
    } | null | undefined;
    authorSignals?: {
      velocity?: {
        effect?: "strike" | "watch" | null | undefined;
        durationDays?: number | null | undefined;
        enabled?: boolean | null | undefined;
        uploads?: number | null | undefined;
        windowMinutes?: number | null | undefined;
      } | null | undefined;
      repetition?: {
        effect?: "strike" | "watch" | null | undefined;
        durationDays?: number | null | undefined;
        enabled?: boolean | null | undefined;
        copies?: number | null | undefined;
        windowHours?: number | null | undefined;
        acrossAuthors?: boolean | null | undefined;
      } | null | undefined;
    } | null | undefined;
  }, unknown, zod.core.$ZodTypeInternals<{
    retainContent?: boolean | null | undefined;
    blockUnmoderatedAssets?: boolean | null | undefined;
    trashRetentionDays?: number | null | undefined;
    storeSensitiveMetadata?: boolean | null | undefined;
    streamingEnabled?: boolean | null | undefined;
    autoTaggingEnabled?: boolean | null | undefined;
    aiMediaSearchEnabled?: boolean | null | undefined;
    remoteUrlRule?: {
      mode?: "allow" | "deny" | null | undefined;
      domains?: string[] | null | undefined;
    } | null | undefined;
    unsignedTransforms?: {
      widths?: number[] | null | undefined;
      heights?: number[] | null | undefined;
    } | null | undefined;
    humanReview?: {
      allowedSamplePercent?: number | null | undefined;
      restrictedSamplePercent?: number | null | undefined;
      uncertaintyMarginPercent?: number | null | undefined;
      reviewMissingEvidence?: boolean | null | undefined;
    } | null | undefined;
    authorRules?: {
      enabled?: boolean | null | undefined;
      strikes?: number | null | undefined;
      windowDays?: number | null | undefined;
      status?: "suspended" | "watched" | null | undefined;
      durationDays?: number | null | undefined;
    } | null | undefined;
    authorSignals?: {
      velocity?: {
        effect?: "strike" | "watch" | null | undefined;
        durationDays?: number | null | undefined;
        enabled?: boolean | null | undefined;
        uploads?: number | null | undefined;
        windowMinutes?: number | null | undefined;
      } | null | undefined;
      repetition?: {
        effect?: "strike" | "watch" | null | undefined;
        durationDays?: number | null | undefined;
        enabled?: boolean | null | undefined;
        copies?: number | null | undefined;
        windowHours?: number | null | undefined;
        acrossAuthors?: boolean | null | undefined;
      } | null | undefined;
    } | null | undefined;
  }, unknown>>;
}, zod.core.$strict>;
type PatchProjectSettingsBody = zod.input<typeof PATCH_PROJECT_SETTINGS_BODY_SCHEMA>;
declare const METADATA_FIELDS_RESOURCE_SCHEMA: zod.ZodObject<{
  projectId: zod.ZodString;
  revision: zod.ZodNumber;
  fields: zod.ZodArray<zod.ZodObject<{
    id: zod.ZodString;
    title: zod.ZodString;
    description: zod.ZodOptional<zod.ZodString>;
    type: zod.ZodEnum<{
      boolean: "boolean";
      date: "date";
      number: "number";
      string: "string";
      url: "url";
    }>;
    icon: zod.ZodEnum<{
      folder: "folder";
      hash: "hash";
      layers: "layers";
      link: "link";
      photo: "photo";
      tag: "tag";
      user: "user";
    }>;
    color: zod.ZodString;
  }, zod.core.$strip>>;
}, zod.core.$strip>;
type MetadataFieldsResource = zod.infer<typeof METADATA_FIELDS_RESOURCE_SCHEMA>;
declare const ENSURE_METADATA_FIELDS_BODY_SCHEMA: zod.ZodObject<{
  revision: zod.ZodOptional<zod.ZodNumber>;
  fields: zod.ZodArray<zod.ZodObject<{
    id: zod.ZodString;
    title: zod.ZodString;
    description: zod.ZodOptional<zod.ZodString>;
    type: zod.ZodEnum<{
      boolean: "boolean";
      date: "date";
      number: "number";
      string: "string";
      url: "url";
    }>;
    icon: zod.ZodEnum<{
      folder: "folder";
      hash: "hash";
      layers: "layers";
      link: "link";
      photo: "photo";
      tag: "tag";
      user: "user";
    }>;
    color: zod.ZodString;
  }, zod.core.$strip>>;
}, zod.core.$strict>;
type EnsureMetadataFieldsBody = zod.input<typeof ENSURE_METADATA_FIELDS_BODY_SCHEMA>;
export { PatchProjectSettingsBody as a, PutProjectSettingsBody as c, PUBLIC_UPLOADER_SCHEMA as i, EnsureUploaderInput as n, ProjectSettingsResource as o, MetadataFieldsResource as r, PublicProjectSettings as s, EnsureMetadataFieldsBody as t };