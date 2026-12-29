import * as zod from "zod";
declare const UPLOADER_SCHEMA: zod.ZodObject<{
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
type Uploader = zod.infer<typeof UPLOADER_SCHEMA>;
export type { Uploader };