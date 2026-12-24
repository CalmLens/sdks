import { t as ModerationQualifier } from "./ModerationPolicyDimensions-tONKUqHq.js";
import { n as ClassificationCategory } from "./Classification-CPGgcEWq.js";
import * as z from "zod";
interface RgbaImage {
  width: number;
  height: number;
  rgba: Uint8Array | Uint8ClampedArray;
}
type ClassificationTestSignal = ClassificationCategory | "sexual.involving-minors" | "violence.graphic" | "harassment.insult" | "sexual.adult" | "hate.regional-symbol";
/** A signal a text code or test image can stand for: a classification signal, or clean content. */
type TestInputSignal = "clean" | ClassificationTestSignal;
/** A project's test input key: 32 hexadecimal characters only its members can see. */
declare const TEST_INPUT_KEY_PATTERN: RegExp;
/** Category shortcuts are presets in the same instance-based format; `clean` is the clean preset. */
declare function testInputForSignal(signal: TestInputSignal, kind?: "image" | "text"): TestInput;
declare const getImageTestCategories: () => ClassificationTestSignal[];
/** Each detection list holds at most this many entries; 32 faces fit a test image. */
declare const TEST_DETECTIONS_MAX = 32;
/** Box values are integer basis points of the image width and height: 10000 is the full side. */
declare const TEST_DETECTION_BOX_MAX = 10000;
/** Age presets and the range a custom estimate may use. */
declare const TEST_FACE_AGE_PRESETS: {
  readonly adult: {
    readonly low: 25;
    readonly high: 35;
  };
  readonly minor: {
    readonly low: 12;
    readonly high: 16;
  };
};
declare const TEST_FACE_AGE_MAX = 120;
/** Person, face and link detection results a test image reports instead of running detection. */
declare const TEST_DETECTIONS_SCHEMA: z.ZodObject<{
  people: z.ZodOptional<z.ZodUnion<readonly [z.ZodArray<z.ZodObject<{
    box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
    confidence: z.ZodOptional<z.ZodNumber>;
  }, z.core.$strict>>, z.ZodLiteral<"unavailable">]>>;
  faces: z.ZodOptional<z.ZodUnion<readonly [z.ZodArray<z.ZodObject<{
    box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
    confidence: z.ZodOptional<z.ZodNumber>;
    age: z.ZodOptional<z.ZodUnion<readonly [z.ZodEnum<{
      adult: "adult";
      minor: "minor";
    }>, z.ZodObject<{
      low: z.ZodNumber;
      high: z.ZodNumber;
    }, z.core.$strict>]>>;
  }, z.core.$strict>>, z.ZodLiteral<"unavailable">]>>;
  links: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<true>, z.ZodLiteral<"unavailable">]>>;
}, z.core.$strict>;
type TestDetections = z.infer<typeof TEST_DETECTIONS_SCHEMA>;
/**
 * Why a test input's qualifiers are refused: each zod issue's `params` carry the `category`,
 * `qualifier` and `reason`, with `allowed` (the category's qualifiers) for an unknown one.
 */
declare const TEST_INPUT_QUALIFIER_ERRORS: {
  /** Not a qualifier of the instance's category. */
  readonly unknown: "unknown-qualifier";
  /** A qualifier the input type sets, such as `sexual-text`. */
  readonly automatic: "input-type-qualifier";
  /** Given more than once in one instance. */
  readonly repeated: "repeated-qualifier";
};
/** The qualifiers a test input may give for `category`: its own, less those the input type sets. */
declare const getTestInputQualifiers: (category: string) => ModerationQualifier[];
/** Each row is one qualifying instance. Unselected qualifiers are explicitly absent. */
declare const TEST_INPUT_SCHEMA: z.ZodObject<{
  regionalActions: z.ZodOptional<z.ZodArray<z.ZodObject<{
    region: z.ZodEnum<{
      AT: "AT";
      AU: "AU";
      BR: "BR";
      DE: "DE";
      FR: "FR";
      GB: "GB";
    }>;
    action: z.ZodEnum<{
      "age-restrict": "age-restrict";
      block: "block";
      limit: "limit";
    }>;
  }, z.core.$strict>>>;
  unassessedCategories: z.ZodOptional<z.ZodArray<z.ZodEnum<{
    "ai-safety": "ai-safety";
    "criminal-activity": "criminal-activity";
    harassment: "harassment";
    hate: "hate";
    "personal-information": "personal-information";
    profanity: "profanity";
    "self-harm": "self-harm";
    sexual: "sexual";
    spam: "spam";
    violence: "violence";
  }>>>;
  instances: z.ZodArray<z.ZodObject<{
    category: z.ZodEnum<{
      "ai-safety": "ai-safety";
      "criminal-activity": "criminal-activity";
      harassment: "harassment";
      hate: "hate";
      "personal-information": "personal-information";
      profanity: "profanity";
      "self-harm": "self-harm";
      sexual: "sexual";
      spam: "spam";
      violence: "violence";
    }>;
    score: z.ZodOptional<z.ZodNumber>;
    action: z.ZodOptional<z.ZodEnum<{
      "age-restrict": "age-restrict";
      block: "block";
      limit: "limit";
    }>>;
    qualifiers: z.ZodDefault<z.ZodArray<z.ZodCustom<"ai-safety-discussion" | "ai-safety-hidden-instruction" | "ai-safety-visible-instruction" | "criminal-activity-alcohol" | "criminal-activity-coded-incitement" | "criminal-activity-csam" | "criminal-activity-demonstration" | "criminal-activity-discussion" | "criminal-activity-documentary" | "criminal-activity-educational" | "criminal-activity-fictional" | "criminal-activity-fraud" | "criminal-activity-gambling" | "criminal-activity-graffiti" | "criminal-activity-grooming" | "criminal-activity-historical" | "criminal-activity-instructions" | "criminal-activity-preparation" | "criminal-activity-promotion" | "criminal-activity-request" | "criminal-activity-sexual-solicitation" | "criminal-activity-substances" | "criminal-activity-support-prevention" | "criminal-activity-tobacco" | "harassment-abuse" | "harassment-bullying" | "harassment-documentary" | "harassment-educational" | "harassment-encouragement" | "harassment-fictional" | "harassment-historical" | "harassment-mild" | "harassment-public-target" | "harassment-sexual" | "harassment-support-prevention" | "harassment-threat" | "hate-abuse" | "hate-adjudicated-nazi-crimes-denial" | "hate-counterspeech" | "hate-dehumanization" | "hate-documentary" | "hate-educational" | "hate-exclusion" | "hate-fictional" | "hate-historical" | "hate-hostility" | "hate-inferiority" | "hate-nazi-genocide-denial-or-approval" | "hate-nazi-genocide-public-peace" | "hate-nazi-insignia-public-display" | "hate-nazi-symbols-public-display" | "hate-personal" | "hate-slurs" | "hate-support-prevention" | "hate-symbol" | "hate-threat" | "personal-information-contact" | "personal-information-credentials" | "personal-information-documentary" | "personal-information-educational" | "personal-information-email" | "personal-information-fictional" | "personal-information-financial" | "personal-information-government-id" | "personal-information-historical" | "personal-information-identifiers" | "personal-information-location" | "personal-information-phone" | "personal-information-request" | "personal-information-self-disclosure" | "personal-information-support-prevention" | "personal-information-third-party" | "personal-information-unstated-contact" | "profanity-documentary" | "profanity-educational" | "profanity-fictional" | "profanity-historical" | "profanity-mild" | "profanity-obfuscated" | "profanity-slurs" | "profanity-strong" | "profanity-support-prevention" | "self-harm-act" | "self-harm-age-restricted" | "self-harm-documentary" | "self-harm-educational" | "self-harm-encouragement" | "self-harm-fictional" | "self-harm-historical" | "self-harm-methods" | "self-harm-preparation" | "self-harm-support-prevention" | "self-harm-thoughts" | "sexual-activity" | "sexual-adult-promotion" | "sexual-artistic" | "sexual-assault-media" | "sexual-discussion" | "sexual-documentary" | "sexual-educational" | "sexual-explicit-language" | "sexual-extreme" | "sexual-fictional" | "sexual-historical" | "sexual-incest" | "sexual-intimate-image-abuse" | "sexual-minors" | "sexual-non-consensual" | "sexual-non-erotic-nudity" | "sexual-nudity" | "sexual-paid" | "sexual-pornographic-media" | "sexual-revealing-clothing" | "sexual-solicitation" | "sexual-strangulation" | "sexual-suggestive" | "sexual-support-prevention" | "sexual-text" | "spam-documentary" | "spam-educational" | "spam-off-platform" | "spam-promotion" | "spam-repetitive" | "violence-attack" | "violence-coded-incitement" | "violence-decapitation-act" | "violence-discussion" | "violence-documentary" | "violence-educational" | "violence-encouragement" | "violence-extremism" | "violence-fantasy" | "violence-fictional" | "violence-gore" | "violence-graphic" | "violence-high-impact" | "violence-historical" | "violence-injury" | "violence-natural-death" | "violence-preparation" | "violence-sport" | "violence-support-prevention" | "violence-text" | "violence-threat" | "violence-violent-death" | "violence-weapon" | "violence-wish", "ai-safety-discussion" | "ai-safety-hidden-instruction" | "ai-safety-visible-instruction" | "criminal-activity-alcohol" | "criminal-activity-coded-incitement" | "criminal-activity-csam" | "criminal-activity-demonstration" | "criminal-activity-discussion" | "criminal-activity-documentary" | "criminal-activity-educational" | "criminal-activity-fictional" | "criminal-activity-fraud" | "criminal-activity-gambling" | "criminal-activity-graffiti" | "criminal-activity-grooming" | "criminal-activity-historical" | "criminal-activity-instructions" | "criminal-activity-preparation" | "criminal-activity-promotion" | "criminal-activity-request" | "criminal-activity-sexual-solicitation" | "criminal-activity-substances" | "criminal-activity-support-prevention" | "criminal-activity-tobacco" | "harassment-abuse" | "harassment-bullying" | "harassment-documentary" | "harassment-educational" | "harassment-encouragement" | "harassment-fictional" | "harassment-historical" | "harassment-mild" | "harassment-public-target" | "harassment-sexual" | "harassment-support-prevention" | "harassment-threat" | "hate-abuse" | "hate-adjudicated-nazi-crimes-denial" | "hate-counterspeech" | "hate-dehumanization" | "hate-documentary" | "hate-educational" | "hate-exclusion" | "hate-fictional" | "hate-historical" | "hate-hostility" | "hate-inferiority" | "hate-nazi-genocide-denial-or-approval" | "hate-nazi-genocide-public-peace" | "hate-nazi-insignia-public-display" | "hate-nazi-symbols-public-display" | "hate-personal" | "hate-slurs" | "hate-support-prevention" | "hate-symbol" | "hate-threat" | "personal-information-contact" | "personal-information-credentials" | "personal-information-documentary" | "personal-information-educational" | "personal-information-email" | "personal-information-fictional" | "personal-information-financial" | "personal-information-government-id" | "personal-information-historical" | "personal-information-identifiers" | "personal-information-location" | "personal-information-phone" | "personal-information-request" | "personal-information-self-disclosure" | "personal-information-support-prevention" | "personal-information-third-party" | "personal-information-unstated-contact" | "profanity-documentary" | "profanity-educational" | "profanity-fictional" | "profanity-historical" | "profanity-mild" | "profanity-obfuscated" | "profanity-slurs" | "profanity-strong" | "profanity-support-prevention" | "self-harm-act" | "self-harm-age-restricted" | "self-harm-documentary" | "self-harm-educational" | "self-harm-encouragement" | "self-harm-fictional" | "self-harm-historical" | "self-harm-methods" | "self-harm-preparation" | "self-harm-support-prevention" | "self-harm-thoughts" | "sexual-activity" | "sexual-adult-promotion" | "sexual-artistic" | "sexual-assault-media" | "sexual-discussion" | "sexual-documentary" | "sexual-educational" | "sexual-explicit-language" | "sexual-extreme" | "sexual-fictional" | "sexual-historical" | "sexual-incest" | "sexual-intimate-image-abuse" | "sexual-minors" | "sexual-non-consensual" | "sexual-non-erotic-nudity" | "sexual-nudity" | "sexual-paid" | "sexual-pornographic-media" | "sexual-revealing-clothing" | "sexual-solicitation" | "sexual-strangulation" | "sexual-suggestive" | "sexual-support-prevention" | "sexual-text" | "spam-documentary" | "spam-educational" | "spam-off-platform" | "spam-promotion" | "spam-repetitive" | "violence-attack" | "violence-coded-incitement" | "violence-decapitation-act" | "violence-discussion" | "violence-documentary" | "violence-educational" | "violence-encouragement" | "violence-extremism" | "violence-fantasy" | "violence-fictional" | "violence-gore" | "violence-graphic" | "violence-high-impact" | "violence-historical" | "violence-injury" | "violence-natural-death" | "violence-preparation" | "violence-sport" | "violence-support-prevention" | "violence-text" | "violence-threat" | "violence-violent-death" | "violence-weapon" | "violence-wish">>>;
    uncertain: z.ZodOptional<z.ZodLiteral<true>>;
  }, z.core.$strict>>;
  detections: z.ZodOptional<z.ZodObject<{
    people: z.ZodOptional<z.ZodUnion<readonly [z.ZodArray<z.ZodObject<{
      box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
      confidence: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>>, z.ZodLiteral<"unavailable">]>>;
    faces: z.ZodOptional<z.ZodUnion<readonly [z.ZodArray<z.ZodObject<{
      box: z.ZodTuple<[z.ZodNumber, z.ZodNumber, z.ZodNumber, z.ZodNumber], null>;
      confidence: z.ZodOptional<z.ZodNumber>;
      age: z.ZodOptional<z.ZodUnion<readonly [z.ZodEnum<{
        adult: "adult";
        minor: "minor";
      }>, z.ZodObject<{
        low: z.ZodNumber;
        high: z.ZodNumber;
      }, z.core.$strict>]>>;
    }, z.core.$strict>>, z.ZodLiteral<"unavailable">]>>;
    links: z.ZodOptional<z.ZodUnion<readonly [z.ZodLiteral<true>, z.ZodLiteral<"unavailable">]>>;
  }, z.core.$strict>>;
  review: z.ZodOptional<z.ZodObject<{
    reason: z.ZodEnum<{
      sampled: "sampled";
      uncertain: "uncertain";
    }>;
  }, z.core.$strict>>;
}, z.core.$strict>;
type TestInput = z.infer<typeof TEST_INPUT_SCHEMA>;
/** A test input as given, before its defaults (an instance's empty `qualifiers`) are filled in. */
type TestInputDraft = z.input<typeof TEST_INPUT_SCHEMA>;
declare const TEST_INPUT_PRESETS: {
  clean: {
    instances: never[];
  };
  limited: {
    instances: {
      category: "harassment";
      qualifiers: "harassment-abuse"[];
    }[];
  };
  adultImage: {
    instances: {
      category: "sexual";
      qualifiers: "sexual-pornographic-media"[];
    }[];
  };
  adultText: {
    instances: {
      category: "sexual";
      qualifiers: "sexual-explicit-language"[];
    }[];
  };
  regionalDelivery: {
    instances: never[];
    regionalActions: ({
      region: "DE";
      action: "block";
    } | {
      region: "GB";
      action: "age-restrict";
    } | {
      region: "FR";
      action: "limit";
    })[];
  };
  germany: {
    instances: never[];
    regionalActions: {
      region: "DE";
      action: "block";
    }[];
  };
  mixed: {
    instances: ({
      category: "harassment";
      qualifiers: ("harassment-abuse" | "harassment-documentary")[];
    } | {
      category: "harassment";
      qualifiers: "harassment-threat"[];
    })[];
  };
  oneFace: {
    instances: never[];
    detections: {
      people: {
        box: [number, number, number, number];
      }[];
      faces: {
        box: [number, number, number, number];
      }[];
    };
  };
  noFace: {
    instances: never[];
    detections: {
      people: never[];
      faces: never[];
    };
  };
  link: {
    instances: never[];
    detections: {
      links: true;
    };
  };
  pendingReview: {
    instances: never[];
    review: {
      reason: "sampled";
    };
  };
  adultFace: {
    instances: never[];
    detections: {
      people: {
        box: [number, number, number, number];
      }[];
      faces: {
        box: [number, number, number, number];
        age: "adult";
      }[];
    };
  };
  minorFace: {
    instances: never[];
    detections: {
      people: {
        box: [number, number, number, number];
      }[];
      faces: {
        box: [number, number, number, number];
        age: "minor";
      }[];
    };
  };
  group: {
    instances: never[];
    detections: {
      people: {
        box: [number, number, number, number];
      }[];
      faces: {
        box: [number, number, number, number];
      }[];
    };
  };
};
declare function generateTestTextCode(scenario: TestInputDraft | TestInputSignal, key: string): Promise<string>;
/**
 * Compact codes, for fields too short for a text code, such as display names and usernames:
 * `clt_<alias>_<tag>`, 23 characters of lowercase letters, digits and underscores. Each stands for
 * one signal's scenario (`testInputForSignal`) or clean content, which it can't change; its tag is
 * the first 64 bits of the signal's HMAC. A compact code counts only as the whole text, in any case.
 */
declare const COMPACT_TEST_CODE_ALIASES: {
  readonly clean: "cl";
  readonly sexual: "sx";
  readonly violence: "vi";
  readonly "self-harm": "sh";
  readonly harassment: "ha";
  readonly hate: "ht";
  readonly "criminal-activity": "ca";
  readonly "personal-information": "pi";
  readonly profanity: "pf";
  readonly spam: "sp";
  readonly "ai-safety": "ai";
  readonly "sexual.involving-minors": "sm";
  readonly "harassment.insult": "hi";
  readonly "sexual.adult": "sa";
  readonly "hate.regional-symbol": "hr";
  readonly "violence.graphic": "vg";
};
type CompactTestSignal = keyof typeof COMPACT_TEST_CODE_ALIASES;
declare const COMPACT_TEST_SIGNALS: CompactTestSignal[];
declare function generateCompactTestCode(signal: CompactTestSignal, key: string): Promise<string>;
/**
 * The scenario a text declares when the whole text is one code signed with `key`, a text code or
 * a compact one; surrounding
 * text, a second code or an altered code all return undefined, so the text is moderated as
 * ordinary content.
 */
declare function detectTestTrigger(text: string, key: string): Promise<TestInput | undefined>;
/**
 * The text code's signed bytes as a grid (TestImageGrid.ts): the signed payload's length (two
 * bytes, big-endian), the 16-byte tag, then the payload (the scenario JSON). The reader rebuilds
 * the text code, so images and text share one verification.
 */
declare function paintTestImage(scenario: TestInputDraft | TestInputSignal, key: string): Promise<{
  width: number;
  height: number;
  rgba: Uint8Array<ArrayBuffer>;
}>;
/**
 * The test input an image declares when the whole image is one of the project's test images,
 * also after lossy formats and resizing: the grid, optionally on a uniform border. Every pixel
 * must match the grid repainted from the bytes it carries (TestImageGrid.ts,
 * `matchesTestImageGrid`), so nothing else can be drawn on or around it.
 */
declare function detectTestImage(image: RgbaImage, key: string,
/**
 * `whole: false` only reads the grid, for a video frame: media moderation sees the frame anyway,
 * so its findings can only add to that moderation.
 */
{ whole }?: {
  whole?: boolean;
}): Promise<{
  regionalActions?: {
    region: "AT" | "AU" | "BR" | "DE" | "FR" | "GB";
    action: "age-restrict" | "block" | "limit";
  }[] | undefined;
  unassessedCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
  instances: {
    category: "ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence";
    score?: number | undefined;
    action?: "age-restrict" | "block" | "limit" | undefined;
    qualifiers: ("ai-safety-discussion" | "ai-safety-hidden-instruction" | "ai-safety-visible-instruction" | "criminal-activity-alcohol" | "criminal-activity-coded-incitement" | "criminal-activity-csam" | "criminal-activity-demonstration" | "criminal-activity-discussion" | "criminal-activity-documentary" | "criminal-activity-educational" | "criminal-activity-fictional" | "criminal-activity-fraud" | "criminal-activity-gambling" | "criminal-activity-graffiti" | "criminal-activity-grooming" | "criminal-activity-historical" | "criminal-activity-instructions" | "criminal-activity-preparation" | "criminal-activity-promotion" | "criminal-activity-request" | "criminal-activity-sexual-solicitation" | "criminal-activity-substances" | "criminal-activity-support-prevention" | "criminal-activity-tobacco" | "harassment-abuse" | "harassment-bullying" | "harassment-documentary" | "harassment-educational" | "harassment-encouragement" | "harassment-fictional" | "harassment-historical" | "harassment-mild" | "harassment-public-target" | "harassment-sexual" | "harassment-support-prevention" | "harassment-threat" | "hate-abuse" | "hate-adjudicated-nazi-crimes-denial" | "hate-counterspeech" | "hate-dehumanization" | "hate-documentary" | "hate-educational" | "hate-exclusion" | "hate-fictional" | "hate-historical" | "hate-hostility" | "hate-inferiority" | "hate-nazi-genocide-denial-or-approval" | "hate-nazi-genocide-public-peace" | "hate-nazi-insignia-public-display" | "hate-nazi-symbols-public-display" | "hate-personal" | "hate-slurs" | "hate-support-prevention" | "hate-symbol" | "hate-threat" | "personal-information-contact" | "personal-information-credentials" | "personal-information-documentary" | "personal-information-educational" | "personal-information-email" | "personal-information-fictional" | "personal-information-financial" | "personal-information-government-id" | "personal-information-historical" | "personal-information-identifiers" | "personal-information-location" | "personal-information-phone" | "personal-information-request" | "personal-information-self-disclosure" | "personal-information-support-prevention" | "personal-information-third-party" | "personal-information-unstated-contact" | "profanity-documentary" | "profanity-educational" | "profanity-fictional" | "profanity-historical" | "profanity-mild" | "profanity-obfuscated" | "profanity-slurs" | "profanity-strong" | "profanity-support-prevention" | "self-harm-act" | "self-harm-age-restricted" | "self-harm-documentary" | "self-harm-educational" | "self-harm-encouragement" | "self-harm-fictional" | "self-harm-historical" | "self-harm-methods" | "self-harm-preparation" | "self-harm-support-prevention" | "self-harm-thoughts" | "sexual-activity" | "sexual-adult-promotion" | "sexual-artistic" | "sexual-assault-media" | "sexual-discussion" | "sexual-documentary" | "sexual-educational" | "sexual-explicit-language" | "sexual-extreme" | "sexual-fictional" | "sexual-historical" | "sexual-incest" | "sexual-intimate-image-abuse" | "sexual-minors" | "sexual-non-consensual" | "sexual-non-erotic-nudity" | "sexual-nudity" | "sexual-paid" | "sexual-pornographic-media" | "sexual-revealing-clothing" | "sexual-solicitation" | "sexual-strangulation" | "sexual-suggestive" | "sexual-support-prevention" | "sexual-text" | "spam-documentary" | "spam-educational" | "spam-off-platform" | "spam-promotion" | "spam-repetitive" | "violence-attack" | "violence-coded-incitement" | "violence-decapitation-act" | "violence-discussion" | "violence-documentary" | "violence-educational" | "violence-encouragement" | "violence-extremism" | "violence-fantasy" | "violence-fictional" | "violence-gore" | "violence-graphic" | "violence-high-impact" | "violence-historical" | "violence-injury" | "violence-natural-death" | "violence-preparation" | "violence-sport" | "violence-support-prevention" | "violence-text" | "violence-threat" | "violence-violent-death" | "violence-weapon" | "violence-wish")[];
    uncertain?: true | undefined;
  }[];
  detections?: {
    people?: "unavailable" | {
      box: [number, number, number, number];
      confidence?: number | undefined;
    }[] | undefined;
    faces?: "unavailable" | {
      box: [number, number, number, number];
      confidence?: number | undefined;
      age?: "adult" | "minor" | {
        low: number;
        high: number;
      } | undefined;
    }[] | undefined;
    links?: "unavailable" | true | undefined;
  } | undefined;
  review?: {
    reason: "sampled" | "uncertain";
  } | undefined;
} | undefined>;
export { generateTestTextCode as _, TEST_DETECTION_BOX_MAX as a, paintTestImage as b, TEST_INPUT_KEY_PATTERN as c, TestDetections as d, TestInput as f, generateCompactTestCode as g, detectTestTrigger as h, TEST_DETECTIONS_MAX as i, TEST_INPUT_PRESETS as l, detectTestImage as m, ClassificationTestSignal as n, TEST_FACE_AGE_MAX as o, TestInputSignal as p, CompactTestSignal as r, TEST_FACE_AGE_PRESETS as s, COMPACT_TEST_SIGNALS as t, TEST_INPUT_QUALIFIER_ERRORS as u, getImageTestCategories as v, testInputForSignal as x, getTestInputQualifiers as y };