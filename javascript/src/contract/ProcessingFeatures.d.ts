import * as zod from "zod";
/**
 * Optional analyses a request can turn on or off with `processingOptions.features.<id>`. The
 * catalog is the single source for the request and result schemas, cache keys and metering. Each
 * feature's `activation` sets what a request that doesn't mention it gets. Streaming alone also
 * follows a project setting (`streamingEnabled`) when the request doesn't mention it.
 */
/** How mature a feature is. Beta results may change shape. */
declare const PROCESSING_FEATURE_STAGES: readonly ["beta", "ga"];
type ProcessingFeatureStage = (typeof PROCESSING_FEATURE_STAGES)[number];
declare const PROCESSING_FEATURE_IDS: readonly ["ocr", "personDetection", "faceDetection", "linkDetection", "aiGeneratedDetection", "streaming", "autoTagging"];
type ProcessingFeatureId = (typeof PROCESSING_FEATURE_IDS)[number];
declare const PROCESSING_FEATURES_SCHEMA: zod.ZodObject<{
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
}, zod.core.$strict>;
type ProcessingFeatures = zod.infer<typeof PROCESSING_FEATURES_SCHEMA>;
/** Position and size as fractions of the image width and height, from 0 to 1. */
declare const BOUNDING_BOX_SCHEMA: zod.ZodObject<{
  left: zod.ZodNumber;
  top: zod.ZodNumber;
  width: zod.ZodNumber;
  height: zod.ZodNumber;
}, zod.core.$strict>;
type BoundingBox = zod.infer<typeof BOUNDING_BOX_SCHEMA>;
declare const AGE_RANGE_SCHEMA: zod.ZodObject<{
  low: zod.ZodNumber;
  high: zod.ZodNumber;
}, zod.core.$strict>;
type AgeRange = zod.infer<typeof AGE_RANGE_SCHEMA>;
declare const DETECTED_PERSON_SCHEMA: zod.ZodObject<{
  box: zod.ZodObject<{
    left: zod.ZodNumber;
    top: zod.ZodNumber;
    width: zod.ZodNumber;
    height: zod.ZodNumber;
  }, zod.core.$strict>;
  confidence: zod.ZodNumber;
}, zod.core.$strict>;
type DetectedPerson = zod.infer<typeof DETECTED_PERSON_SCHEMA>;
declare const DETECTED_FACE_SCHEMA: zod.ZodObject<{
  box: zod.ZodObject<{
    left: zod.ZodNumber;
    top: zod.ZodNumber;
    width: zod.ZodNumber;
    height: zod.ZodNumber;
  }, zod.core.$strict>;
  confidence: zod.ZodNumber;
  ageRange: zod.ZodOptional<zod.ZodObject<{
    low: zod.ZodNumber;
    high: zod.ZodNumber;
  }, zod.core.$strict>>;
}, zod.core.$strict>;
type DetectedFace = zod.infer<typeof DETECTED_FACE_SCHEMA>;
declare const ALL_FEATURE_RESULTS_SCHEMA: zod.ZodObject<{
  ocr: zod.ZodOptional<zod.ZodDiscriminatedUnion<[zod.ZodObject<{
    status: zod.ZodLiteral<"evaluated">;
    textRegions: zod.ZodArray<zod.ZodObject<{
      box: zod.ZodObject<{
        left: zod.ZodNumber;
        top: zod.ZodNumber;
        width: zod.ZodNumber;
        height: zod.ZodNumber;
      }, zod.core.$strict>;
      personalInformation: zod.ZodBoolean;
    }, zod.core.$strict>>;
  }, zod.core.$strict>, zod.ZodObject<{
    status: zod.ZodLiteral<"not-evaluated">;
    reason: zod.ZodEnum<{
      "in-children": "in-children";
      "not-supported": "not-supported";
      unavailable: "unavailable";
    }>;
  }, zod.core.$strict>], "status">>;
  personDetection: zod.ZodOptional<zod.ZodDiscriminatedUnion<[zod.ZodObject<{
    status: zod.ZodLiteral<"evaluated">;
    people: zod.ZodArray<zod.ZodObject<{
      box: zod.ZodObject<{
        left: zod.ZodNumber;
        top: zod.ZodNumber;
        width: zod.ZodNumber;
        height: zod.ZodNumber;
      }, zod.core.$strict>;
      confidence: zod.ZodNumber;
    }, zod.core.$strict>>;
  }, zod.core.$strict>, zod.ZodObject<{
    status: zod.ZodLiteral<"not-evaluated">;
    reason: zod.ZodEnum<{
      "in-children": "in-children";
      "not-supported": "not-supported";
      unavailable: "unavailable";
    }>;
  }, zod.core.$strict>], "status">>;
  faceDetection: zod.ZodOptional<zod.ZodDiscriminatedUnion<[zod.ZodObject<{
    status: zod.ZodLiteral<"evaluated">;
    requirement: zod.ZodOptional<zod.ZodEnum<{
      met: "met";
      "not-met": "not-met";
    }>>;
    unmetReason: zod.ZodOptional<zod.ZodEnum<{
      "not-evaluated": "not-evaluated";
      "too-few": "too-few";
      "too-many": "too-many";
    }>>;
    faces: zod.ZodArray<zod.ZodObject<{
      box: zod.ZodObject<{
        left: zod.ZodNumber;
        top: zod.ZodNumber;
        width: zod.ZodNumber;
        height: zod.ZodNumber;
      }, zod.core.$strict>;
      confidence: zod.ZodNumber;
      ageRange: zod.ZodOptional<zod.ZodObject<{
        low: zod.ZodNumber;
        high: zod.ZodNumber;
      }, zod.core.$strict>>;
    }, zod.core.$strict>>;
  }, zod.core.$strict>, zod.ZodObject<{
    status: zod.ZodLiteral<"not-evaluated">;
    reason: zod.ZodEnum<{
      "in-children": "in-children";
      "not-supported": "not-supported";
      unavailable: "unavailable";
    }>;
    requirement: zod.ZodOptional<zod.ZodEnum<{
      met: "met";
      "not-met": "not-met";
    }>>;
    unmetReason: zod.ZodOptional<zod.ZodEnum<{
      "not-evaluated": "not-evaluated";
      "too-few": "too-few";
      "too-many": "too-many";
    }>>;
  }, zod.core.$strict>], "status">>;
  linkDetection: zod.ZodOptional<zod.ZodDiscriminatedUnion<[zod.ZodObject<{
    status: zod.ZodLiteral<"evaluated">;
    qrCodes: zod.ZodArray<zod.ZodObject<{
      value: zod.ZodString;
      box: zod.ZodObject<{
        left: zod.ZodNumber;
        top: zod.ZodNumber;
        width: zod.ZodNumber;
        height: zod.ZodNumber;
      }, zod.core.$strict>;
    }, zod.core.$strict>>;
    links: zod.ZodArray<zod.ZodObject<{
      url: zod.ZodString;
      source: zod.ZodEnum<{
        "qr-code": "qr-code";
        text: "text";
      }>;
    }, zod.core.$strict>>;
  }, zod.core.$strict>, zod.ZodObject<{
    status: zod.ZodLiteral<"not-evaluated">;
    reason: zod.ZodEnum<{
      "in-children": "in-children";
      "not-supported": "not-supported";
      unavailable: "unavailable";
    }>;
  }, zod.core.$strict>], "status">>;
  linkSafety: zod.ZodOptional<zod.ZodDiscriminatedUnion<[zod.ZodObject<{
    status: zod.ZodLiteral<"evaluated">;
    links: zod.ZodArray<zod.ZodObject<{
      url: zod.ZodString;
      finalUrl: zod.ZodNullable<zod.ZodString>;
      redirects: zod.ZodNumber;
      source: zod.ZodEnum<{
        "qr-code": "qr-code";
        text: "text";
      }>;
      verdict: zod.ZodEnum<{
        adult: "adult";
        gambling: "gambling";
        malware: "malware";
        phishing: "phishing";
        safe: "safe";
        unresolved: "unresolved";
      }>;
      evidence: zod.ZodArray<zod.ZodObject<{
        check: zod.ZodEnum<{
          "domain-categories": "domain-categories";
          "threat-lists": "threat-lists";
        }>;
        status: zod.ZodEnum<{
          checked: "checked";
          failed: "failed";
        }>;
        labels: zod.ZodArray<zod.ZodString>;
      }, zod.core.$strict>>;
    }, zod.core.$strict>>;
  }, zod.core.$strict>, zod.ZodObject<{
    status: zod.ZodLiteral<"not-evaluated">;
    reason: zod.ZodEnum<{
      "in-children": "in-children";
      "not-supported": "not-supported";
      unavailable: "unavailable";
    }>;
  }, zod.core.$strict>], "status">>;
  aiGeneratedDetection: zod.ZodOptional<zod.ZodDiscriminatedUnion<[zod.ZodObject<{
    status: zod.ZodLiteral<"evaluated">;
    provenance: zod.ZodEnum<{
      "ai-edited": "ai-edited";
      "ai-generated": "ai-generated";
      unknown: "unknown";
    }>;
    signals: zod.ZodArray<zod.ZodObject<{
      kind: zod.ZodEnum<{
        c2pa: "c2pa";
        "generator-metadata": "generator-metadata";
        "iptc-digital-source-type": "iptc-digital-source-type";
      }>;
      value: zod.ZodString;
    }, zod.core.$strict>>;
  }, zod.core.$strict>, zod.ZodObject<{
    status: zod.ZodLiteral<"not-evaluated">;
    reason: zod.ZodEnum<{
      "in-children": "in-children";
      "not-supported": "not-supported";
      unavailable: "unavailable";
    }>;
  }, zod.core.$strict>], "status">>;
}, zod.core.$strict>;
type ProcessingFeatureResults = Omit<zod.infer<typeof ALL_FEATURE_RESULTS_SCHEMA>, "linkSafety">;
export type { AgeRange, BoundingBox, DetectedFace, DetectedPerson, ProcessingFeatureId, ProcessingFeatureResults, ProcessingFeatureStage, ProcessingFeatures };