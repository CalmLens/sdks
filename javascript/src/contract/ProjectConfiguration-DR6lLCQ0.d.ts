import { u as AssetMetadataValue } from "./Asset-CdcAfftz.js";
import * as zod from "zod";
declare const METADATA_FIELD_DEFINITION_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  title: zod.ZodString;
  description: zod.ZodOptional<zod.ZodString>;
  type: zod.ZodEnum<{
    boolean: "boolean";
    date: "date";
    number: "number";
    select: "select";
    string: "string";
    url: "url";
  }>;
  allowedValues: zod.ZodOptional<zod.ZodArray<zod.ZodString>>;
  icon: zod.ZodDefault<zod.ZodEnum<{
    folder: "folder";
    hash: "hash";
    layers: "layers";
    link: "link";
    photo: "photo";
    tag: "tag";
    user: "user";
  }>>;
  color: zod.ZodDefault<zod.ZodString>;
}, zod.core.$strip>;
type MetadataFieldDefinition = zod.infer<typeof METADATA_FIELD_DEFINITION_SCHEMA>;
declare const PUBLIC_UPLOADER_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  projectId: zod.ZodString;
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
  byType: zod.ZodOptional<zod.ZodNullable<zod.ZodRecord<zod.ZodString, zod.ZodObject<{
    maxSizeInBytes: zod.ZodOptional<zod.ZodNumber>;
  }, zod.core.$strict>>>>;
  folderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  policyId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  visibility: zod.ZodEnum<{
    private: "private";
    public: "public";
  }>;
  processingOptions: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
    retainContent: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
    storeSensitiveMetadata: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
    detectRepeats: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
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
        require: zod.ZodOptional<zod.ZodObject<{
          min: zod.ZodOptional<zod.ZodNumber>;
          max: zod.ZodOptional<zod.ZodNumber>;
          ifNotEvaluated: zod.ZodOptional<zod.ZodEnum<{
            accept: "accept";
            refuse: "refuse";
          }>>;
        }, zod.core.$strict>>;
      }, zod.core.$strict>>>;
      linkDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      aiGeneratedDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      streaming: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
        maxResolution: zod.ZodOptional<zod.ZodEnum<{
          "1080p": "1080p";
          "1440p": "1440p";
          "2160p": "2160p";
        }>>;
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
  name: zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>;
  access: zod.ZodDefault<zod.ZodEnum<{
    anyone: "anyone";
    token: "token";
  }>>;
  enabled: zod.ZodDefault<zod.ZodBoolean>;
  allowedContentTypes: zod.ZodOptional<zod.ZodNullable<zod.ZodArray<zod.ZodString>>>;
  maxSizeInBytes: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  byType: zod.ZodOptional<zod.ZodNullable<zod.ZodRecord<zod.ZodString, zod.ZodObject<{
    maxSizeInBytes: zod.ZodOptional<zod.ZodNumber>;
  }, zod.core.$strict>>>>;
  folderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  policyId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  visibility: zod.ZodDefault<zod.ZodEnum<{
    private: "private";
    public: "public";
  }>>;
  processingOptions: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
    retainContent: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
    storeSensitiveMetadata: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
    detectRepeats: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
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
        require: zod.ZodOptional<zod.ZodObject<{
          min: zod.ZodOptional<zod.ZodNumber>;
          max: zod.ZodOptional<zod.ZodNumber>;
          ifNotEvaluated: zod.ZodOptional<zod.ZodEnum<{
            accept: "accept";
            refuse: "refuse";
          }>>;
        }, zod.core.$strict>>;
      }, zod.core.$strict>>>;
      linkDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      aiGeneratedDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      streaming: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
        maxResolution: zod.ZodOptional<zod.ZodEnum<{
          "1080p": "1080p";
          "1440p": "1440p";
          "2160p": "2160p";
        }>>;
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
declare const CREATE_UPLOADER_BODY_SCHEMA: zod.ZodObject<{
  key: zod.ZodString;
  name: zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>;
  access: zod.ZodDefault<zod.ZodEnum<{
    anyone: "anyone";
    token: "token";
  }>>;
  enabled: zod.ZodDefault<zod.ZodBoolean>;
  allowedContentTypes: zod.ZodOptional<zod.ZodNullable<zod.ZodArray<zod.ZodString>>>;
  maxSizeInBytes: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  byType: zod.ZodOptional<zod.ZodNullable<zod.ZodRecord<zod.ZodString, zod.ZodObject<{
    maxSizeInBytes: zod.ZodOptional<zod.ZodNumber>;
  }, zod.core.$strict>>>>;
  folderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  policyId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  visibility: zod.ZodDefault<zod.ZodEnum<{
    private: "private";
    public: "public";
  }>>;
  processingOptions: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
    retainContent: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
    storeSensitiveMetadata: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
    detectRepeats: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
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
        require: zod.ZodOptional<zod.ZodObject<{
          min: zod.ZodOptional<zod.ZodNumber>;
          max: zod.ZodOptional<zod.ZodNumber>;
          ifNotEvaluated: zod.ZodOptional<zod.ZodEnum<{
            accept: "accept";
            refuse: "refuse";
          }>>;
        }, zod.core.$strict>>;
      }, zod.core.$strict>>>;
      linkDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      aiGeneratedDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      streaming: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
        maxResolution: zod.ZodOptional<zod.ZodEnum<{
          "1080p": "1080p";
          "1440p": "1440p";
          "2160p": "2160p";
        }>>;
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
type CreateUploaderBody = zod.input<typeof CREATE_UPLOADER_BODY_SCHEMA>;
declare const UPDATE_UPLOADER_BODY_SCHEMA: zod.ZodObject<{
  revision: zod.ZodOptional<zod.ZodNumber>;
  name: zod.ZodOptional<zod.ZodPipe<zod.ZodString, zod.ZodTransform<string, string>>>;
  access: zod.ZodOptional<zod.ZodEnum<{
    anyone: "anyone";
    token: "token";
  }>>;
  enabled: zod.ZodOptional<zod.ZodBoolean>;
  allowedContentTypes: zod.ZodOptional<zod.ZodNullable<zod.ZodArray<zod.ZodString>>>;
  maxSizeInBytes: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  byType: zod.ZodOptional<zod.ZodNullable<zod.ZodRecord<zod.ZodString, zod.ZodObject<{
    maxSizeInBytes: zod.ZodOptional<zod.ZodNumber>;
  }, zod.core.$strict>>>>;
  folderId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  policyId: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  visibility: zod.ZodOptional<zod.ZodEnum<{
    private: "private";
    public: "public";
  }>>;
  processingOptions: zod.ZodOptional<zod.ZodNullable<zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
    retainContent: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
    storeSensitiveMetadata: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
    detectRepeats: zod.ZodOptional<zod.ZodNullable<zod.ZodBoolean>>;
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
        require: zod.ZodOptional<zod.ZodObject<{
          min: zod.ZodOptional<zod.ZodNumber>;
          max: zod.ZodOptional<zod.ZodNumber>;
          ifNotEvaluated: zod.ZodOptional<zod.ZodEnum<{
            accept: "accept";
            refuse: "refuse";
          }>>;
        }, zod.core.$strict>>;
      }, zod.core.$strict>>>;
      linkDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      aiGeneratedDetection: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
      streaming: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
        maxResolution: zod.ZodOptional<zod.ZodEnum<{
          "1080p": "1080p";
          "1440p": "1440p";
          "2160p": "2160p";
        }>>;
      }, zod.core.$strict>>>;
      autoTagging: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
        enabled: zod.ZodBoolean;
      }, zod.core.$strict>>>;
    }, zod.core.$strict>>>;
  }, zod.core.$strict>>>>>;
  revealDecision: zod.ZodOptional<zod.ZodBoolean>;
  allowOverwrite: zod.ZodOptional<zod.ZodBoolean>;
  dailyUploadLimit: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
}, zod.core.$strict>;
type UpdateUploaderBody = zod.input<typeof UPDATE_UPLOADER_BODY_SCHEMA>;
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
  streamingMaxResolution: zod.ZodDefault<zod.ZodEnum<{
    "1080p": "1080p";
    "1440p": "1440p";
    "2160p": "2160p";
  }>>;
  autoTaggingEnabled: zod.ZodDefault<zod.ZodBoolean>;
  aiMediaSearchEnabled: zod.ZodDefault<zod.ZodBoolean>;
  remoteUrlRule: zod.ZodDefault<zod.ZodNullable<zod.ZodObject<{
    mode: zod.ZodEnum<{
      allow: "allow";
      deny: "deny";
    }>;
    domains: zod.ZodArray<zod.ZodString>;
  }, zod.core.$strip>>>;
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
  origins: zod.ZodDefault<zod.ZodArray<zod.ZodString>>;
  defaultFolderId: zod.ZodDefault<zod.ZodNullable<zod.ZodString>>;
  humanCheck: zod.ZodDefault<zod.ZodEnum<{
    always: "always";
    invisible: "invisible";
    off: "off";
  }>>;
  allowUploadsFromAnyOrigin: zod.ZodDefault<zod.ZodBoolean>;
  nativeApps: zod.ZodDefault<zod.ZodBoolean>;
  discussions: zod.ZodDefault<zod.ZodObject<{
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
  }, zod.core.$strict>>;
  theme: zod.ZodDefault<zod.ZodObject<{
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
  }, zod.core.$strict>>;
}, zod.core.$strict>;
type PublicProjectSettings = zod.infer<typeof PUBLIC_PROJECT_SETTINGS_SCHEMA>;
declare const PROJECT_SETTINGS_RESOURCE_SCHEMA: zod.ZodObject<{
  projectId: zod.ZodString;
  revision: zod.ZodNumber;
  avatarUploaderId: zod.ZodNullable<zod.ZodString>;
  attachmentUploaderId: zod.ZodNullable<zod.ZodString>;
  settings: zod.ZodObject<{
    retainContent: zod.ZodDefault<zod.ZodBoolean>;
    blockUnmoderatedAssets: zod.ZodDefault<zod.ZodBoolean>;
    trashRetentionDays: zod.ZodDefault<zod.ZodNumber>;
    storeSensitiveMetadata: zod.ZodDefault<zod.ZodBoolean>;
    streamingEnabled: zod.ZodDefault<zod.ZodBoolean>;
    streamingMaxResolution: zod.ZodDefault<zod.ZodEnum<{
      "1080p": "1080p";
      "1440p": "1440p";
      "2160p": "2160p";
    }>>;
    autoTaggingEnabled: zod.ZodDefault<zod.ZodBoolean>;
    aiMediaSearchEnabled: zod.ZodDefault<zod.ZodBoolean>;
    remoteUrlRule: zod.ZodDefault<zod.ZodNullable<zod.ZodObject<{
      mode: zod.ZodEnum<{
        allow: "allow";
        deny: "deny";
      }>;
      domains: zod.ZodArray<zod.ZodString>;
    }, zod.core.$strip>>>;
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
    origins: zod.ZodDefault<zod.ZodArray<zod.ZodString>>;
    defaultFolderId: zod.ZodDefault<zod.ZodNullable<zod.ZodString>>;
    humanCheck: zod.ZodDefault<zod.ZodEnum<{
      always: "always";
      invisible: "invisible";
      off: "off";
    }>>;
    allowUploadsFromAnyOrigin: zod.ZodDefault<zod.ZodBoolean>;
    nativeApps: zod.ZodDefault<zod.ZodBoolean>;
    discussions: zod.ZodDefault<zod.ZodObject<{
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
    }, zod.core.$strict>>;
    theme: zod.ZodDefault<zod.ZodObject<{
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
    streamingMaxResolution: zod.ZodDefault<zod.ZodEnum<{
      "1080p": "1080p";
      "1440p": "1440p";
      "2160p": "2160p";
    }>>;
    autoTaggingEnabled: zod.ZodDefault<zod.ZodBoolean>;
    aiMediaSearchEnabled: zod.ZodDefault<zod.ZodBoolean>;
    remoteUrlRule: zod.ZodDefault<zod.ZodNullable<zod.ZodObject<{
      mode: zod.ZodEnum<{
        allow: "allow";
        deny: "deny";
      }>;
      domains: zod.ZodArray<zod.ZodString>;
    }, zod.core.$strip>>>;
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
    origins: zod.ZodDefault<zod.ZodArray<zod.ZodString>>;
    defaultFolderId: zod.ZodDefault<zod.ZodNullable<zod.ZodString>>;
    humanCheck: zod.ZodDefault<zod.ZodEnum<{
      always: "always";
      invisible: "invisible";
      off: "off";
    }>>;
    allowUploadsFromAnyOrigin: zod.ZodDefault<zod.ZodBoolean>;
    nativeApps: zod.ZodDefault<zod.ZodBoolean>;
    discussions: zod.ZodDefault<zod.ZodObject<{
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
    }, zod.core.$strict>>;
    theme: zod.ZodDefault<zod.ZodObject<{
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
    streamingMaxResolution?: "1080p" | "1440p" | "2160p" | null | undefined;
    autoTaggingEnabled?: boolean | null | undefined;
    aiMediaSearchEnabled?: boolean | null | undefined;
    remoteUrlRule?: {
      mode?: "allow" | "deny" | null | undefined;
      domains?: string[] | null | undefined;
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
    origins?: string[] | null | undefined;
    defaultFolderId?: string | null | undefined;
    humanCheck?: "always" | "invisible" | "off" | null | undefined;
    allowUploadsFromAnyOrigin?: boolean | null | undefined;
    nativeApps?: boolean | null | undefined;
    discussions?: {
      enabled?: boolean | null | undefined;
      signIn?: {
        sso?: boolean | null | undefined;
        email?: boolean | null | undefined;
      } | null | undefined;
      premoderation?: "all" | "new-authors" | "off" | null | undefined;
      newAuthorPosts?: number | null | undefined;
      sort?: "newest" | "oldest" | "top" | null | undefined;
      reactions?: boolean | null | undefined;
      replyEmails?: boolean | null | undefined;
      avatarUploads?: boolean | null | undefined;
      attachments?: boolean | null | undefined;
      closeAfterDays?: number | null | undefined;
      branding?: boolean | null | undefined;
    } | null | undefined;
    theme?: {
      colorScheme?: "auto" | "dark" | "light" | null | undefined;
      light?: {
        primary?: string | null | undefined;
        surface?: string | null | undefined;
      } | null | undefined;
      dark?: {
        primary?: string | null | undefined;
        surface?: string | null | undefined;
      } | null | undefined;
      radius?: number | null | undefined;
      fontFamily?: string | null | undefined;
    } | null | undefined;
  }, unknown, zod.core.$ZodTypeInternals<{
    retainContent?: boolean | null | undefined;
    blockUnmoderatedAssets?: boolean | null | undefined;
    trashRetentionDays?: number | null | undefined;
    storeSensitiveMetadata?: boolean | null | undefined;
    streamingEnabled?: boolean | null | undefined;
    streamingMaxResolution?: "1080p" | "1440p" | "2160p" | null | undefined;
    autoTaggingEnabled?: boolean | null | undefined;
    aiMediaSearchEnabled?: boolean | null | undefined;
    remoteUrlRule?: {
      mode?: "allow" | "deny" | null | undefined;
      domains?: string[] | null | undefined;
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
    origins?: string[] | null | undefined;
    defaultFolderId?: string | null | undefined;
    humanCheck?: "always" | "invisible" | "off" | null | undefined;
    allowUploadsFromAnyOrigin?: boolean | null | undefined;
    nativeApps?: boolean | null | undefined;
    discussions?: {
      enabled?: boolean | null | undefined;
      signIn?: {
        sso?: boolean | null | undefined;
        email?: boolean | null | undefined;
      } | null | undefined;
      premoderation?: "all" | "new-authors" | "off" | null | undefined;
      newAuthorPosts?: number | null | undefined;
      sort?: "newest" | "oldest" | "top" | null | undefined;
      reactions?: boolean | null | undefined;
      replyEmails?: boolean | null | undefined;
      avatarUploads?: boolean | null | undefined;
      attachments?: boolean | null | undefined;
      closeAfterDays?: number | null | undefined;
      branding?: boolean | null | undefined;
    } | null | undefined;
    theme?: {
      colorScheme?: "auto" | "dark" | "light" | null | undefined;
      light?: {
        primary?: string | null | undefined;
        surface?: string | null | undefined;
      } | null | undefined;
      dark?: {
        primary?: string | null | undefined;
        surface?: string | null | undefined;
      } | null | undefined;
      radius?: number | null | undefined;
      fontFamily?: string | null | undefined;
    } | null | undefined;
  }, unknown>>;
}, zod.core.$strict>;
type PatchProjectSettingsBody = zod.input<typeof PATCH_PROJECT_SETTINGS_BODY_SCHEMA>;
/** Restores `null` values on nested nullable fields after RFC 7396 `applyMergePatch`. */
declare const normalizePatchedProjectSettings: (value: unknown) => unknown;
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
      select: "select";
      string: "string";
      url: "url";
    }>;
    allowedValues: zod.ZodOptional<zod.ZodArray<zod.ZodString>>;
    icon: zod.ZodDefault<zod.ZodEnum<{
      folder: "folder";
      hash: "hash";
      layers: "layers";
      link: "link";
      photo: "photo";
      tag: "tag";
      user: "user";
    }>>;
    color: zod.ZodDefault<zod.ZodString>;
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
      select: "select";
      string: "string";
      url: "url";
    }>;
    allowedValues: zod.ZodOptional<zod.ZodArray<zod.ZodString>>;
    icon: zod.ZodDefault<zod.ZodEnum<{
      folder: "folder";
      hash: "hash";
      layers: "layers";
      link: "link";
      photo: "photo";
      tag: "tag";
      user: "user";
    }>>;
    color: zod.ZodDefault<zod.ZodString>;
  }, zod.core.$strip>>;
}, zod.core.$strict>;
type EnsureMetadataFieldsBody = zod.input<typeof ENSURE_METADATA_FIELDS_BODY_SCHEMA>;
declare const CREATE_METADATA_FIELD_BODY_SCHEMA: zod.ZodObject<{
  id: zod.ZodString;
  title: zod.ZodString;
  description: zod.ZodOptional<zod.ZodString>;
  type: zod.ZodEnum<{
    boolean: "boolean";
    date: "date";
    number: "number";
    select: "select";
    string: "string";
    url: "url";
  }>;
  allowedValues: zod.ZodOptional<zod.ZodArray<zod.ZodString>>;
  icon: zod.ZodDefault<zod.ZodEnum<{
    folder: "folder";
    hash: "hash";
    layers: "layers";
    link: "link";
    photo: "photo";
    tag: "tag";
    user: "user";
  }>>;
  color: zod.ZodDefault<zod.ZodString>;
  revision: zod.ZodOptional<zod.ZodNumber>;
}, zod.core.$strict>;
type CreateMetadataFieldBody = zod.input<typeof CREATE_METADATA_FIELD_BODY_SCHEMA>;
declare const UPDATE_METADATA_FIELD_BODY_SCHEMA: zod.ZodObject<{
  revision: zod.ZodOptional<zod.ZodNumber>;
  title: zod.ZodOptional<zod.ZodString>;
  description: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  type: zod.ZodOptional<zod.ZodEnum<{
    boolean: "boolean";
    date: "date";
    number: "number";
    select: "select";
    string: "string";
    url: "url";
  }>>;
  allowedValues: zod.ZodOptional<zod.ZodArray<zod.ZodString>>;
  icon: zod.ZodOptional<zod.ZodEnum<{
    folder: "folder";
    hash: "hash";
    layers: "layers";
    link: "link";
    photo: "photo";
    tag: "tag";
    user: "user";
  }>>;
  color: zod.ZodOptional<zod.ZodString>;
}, zod.core.$strict>;
type UpdateMetadataFieldBody = zod.input<typeof UPDATE_METADATA_FIELD_BODY_SCHEMA>;
interface MetadataValidationIssue {
  path: string;
  message: string;
  code: "validation/invalid-type" | "validation/invalid-value";
}
/** Validates asset metadata values against any matching declared metadata field definitions. */
declare const validateAssetMetadataAgainstFields: (metadata: Record<string, AssetMetadataValue | undefined> | null | undefined, fields: readonly MetadataFieldDefinition[] | undefined) => MetadataValidationIssue[];
export { MetadataFieldsResource as a, ProjectSettingsResource as c, UpdateMetadataFieldBody as d, UpdateUploaderBody as f, EnsureUploaderInput as i, PublicProjectSettings as l, validateAssetMetadataAgainstFields as m, CreateUploaderBody as n, PUBLIC_UPLOADER_SCHEMA as o, normalizePatchedProjectSettings as p, EnsureMetadataFieldsBody as r, PatchProjectSettingsBody as s, CreateMetadataFieldBody as t, PutProjectSettingsBody as u };