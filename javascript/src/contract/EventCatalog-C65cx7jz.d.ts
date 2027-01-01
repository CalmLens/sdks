import { n as PermissionAction } from "./Permissions-CqSWIOiF.js";
import * as zod from "zod";
declare const EVENT_SEVERITY_SCHEMA: zod.ZodEnum<{
  high: "high";
  low: "low";
}>;
type EventSeverity = zod.infer<typeof EVENT_SEVERITY_SCHEMA>;
declare const EVENT_CATEGORY_SCHEMA: zod.ZodEnum<{
  "api-keys": "api-keys";
  assets: "assets";
  connectors: "connectors";
  integrations: "integrations";
  moderation: "moderation";
  team: "team";
  usage: "usage";
}>;
type EventCategory = zod.infer<typeof EVENT_CATEGORY_SCHEMA>;
/**
 * How a data field is shown in messages and docs:
 * - `text`: plain text
 * - `code`: an identifier, shown in monospace
 * - `enum`: a machine value such as `rejected`, shown humanized ("Rejected")
 * - `list`: an array of machine values, shown humanized and comma separated
 * - `number`: a count, shown with thousands separators
 * - `date`: a time in milliseconds since the Unix epoch, shown as its UTC date
 */
declare const EVENT_FIELD_DISPLAY_SCHEMA: zod.ZodEnum<{
  code: "code";
  date: "date";
  enum: "enum";
  list: "list";
  number: "number";
  text: "text";
}>;
type EventFieldDisplay = zod.infer<typeof EVENT_FIELD_DISPLAY_SCHEMA>;
interface EventFieldInfo {
  label: string;
  description: string;
  display: EventFieldDisplay;
  /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
  hidden?: boolean;
  /**
   * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
   * and the public events feed, leave the fact out and word the title and description without it.
   */
  inAppOnly?: boolean;
  /**
   * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
   * fact. Deleting their account removes it from the events that name them.
   */
  names?: "actor" | "member";
  /** Display names for `enum` and `list` values that don't read well humanized. */
  valueLabels?: Readonly<Record<string, string>>;
}
interface EventFieldDefinition<TSchema extends zod.ZodType = zod.ZodType> extends EventFieldInfo {
  schema: TSchema;
}
/** Every event type, in the order the portal and docs list them. */
declare const EVENT_TYPE_INFO: {
  readonly "asset.uploaded": {
    id: "asset.uploaded";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      fileFormat: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      fileFormat?: string | null | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      fileFormat: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    }, zod.core.$strip>;
  };
  readonly "asset.classified": {
    id: "asset.classified";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      parentAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      flaggedCategories: EventFieldDefinition<zod.ZodArray<zod.ZodEnum<{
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
      moderationStatus: EventFieldDefinition<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        pending: "pending";
        purged: "purged";
      }>>;
      automatedStatus: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      parentAsset?: string | undefined;
      flaggedCategories: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[];
      moderationStatus: "age-restricted" | "allowed" | "blocked" | "limited" | "pending" | "purged";
      automatedStatus?: "age-restricted" | "allowed" | "blocked" | "limited" | "purged" | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      parentAsset: zod.ZodOptional<zod.ZodString>;
      flaggedCategories: zod.ZodArray<zod.ZodEnum<{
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
      }>>;
      moderationStatus: zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        pending: "pending";
        purged: "purged";
      }>;
      automatedStatus: zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>;
    }, zod.core.$strip>;
  };
  readonly "asset.region-restricted": {
    id: "asset.region-restricted";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      parentAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      region: EventFieldDefinition<zod.ZodEnum<{
        AT: "AT";
        AU: "AU";
        BR: "BR";
        DE: "DE";
        FR: "FR";
        GB: "GB";
      }>>;
      rule: EventFieldDefinition<zod.ZodString>;
      status: EventFieldDefinition<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      parentAsset?: string | undefined;
      region: "AT" | "AU" | "BR" | "DE" | "FR" | "GB";
      rule: string;
      status: "age-restricted" | "blocked" | "limited" | "purged";
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      parentAsset: zod.ZodOptional<zod.ZodString>;
      region: zod.ZodEnum<{
        AT: "AT";
        AU: "AU";
        BR: "BR";
        DE: "DE";
        FR: "FR";
        GB: "GB";
      }>;
      rule: zod.ZodString;
      status: zod.ZodEnum<{
        "age-restricted": "age-restricted";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>;
    }, zod.core.$strip>;
  };
  readonly "asset.allowed": {
    id: "asset.allowed";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      parentAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      flaggedCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      reviewerName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      reviewerCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      reason: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>>;
      note: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      childAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      childStatus: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      parentAsset?: string | undefined;
      flaggedCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      reviewerName?: string | null | undefined;
      reviewerCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      reason?: "duplicate" | "fake" | "legal" | "misleading" | "off-topic" | "other" | undefined;
      note?: string | null | undefined;
      childAsset?: string | undefined;
      childStatus?: "age-restricted" | "allowed" | "blocked" | "limited" | "purged" | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      parentAsset: zod.ZodOptional<zod.ZodString>;
      flaggedCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      reviewerName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      reviewerCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      reason: zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>;
      note: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      childAsset: zod.ZodOptional<zod.ZodString>;
      childStatus: zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>;
    }, zod.core.$strip>;
  };
  readonly "asset.limited": {
    id: "asset.limited";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      parentAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      flaggedCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      reviewerName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      reviewerCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      reason: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>>;
      note: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      childAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      childStatus: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      parentAsset?: string | undefined;
      flaggedCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      reviewerName?: string | null | undefined;
      reviewerCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      reason?: "duplicate" | "fake" | "legal" | "misleading" | "off-topic" | "other" | undefined;
      note?: string | null | undefined;
      childAsset?: string | undefined;
      childStatus?: "age-restricted" | "allowed" | "blocked" | "limited" | "purged" | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      parentAsset: zod.ZodOptional<zod.ZodString>;
      flaggedCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      reviewerName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      reviewerCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      reason: zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>;
      note: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      childAsset: zod.ZodOptional<zod.ZodString>;
      childStatus: zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>;
    }, zod.core.$strip>;
  };
  readonly "asset.age-restricted": {
    id: "asset.age-restricted";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      parentAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      flaggedCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      reviewerName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      reviewerCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      reason: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>>;
      note: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      childAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      childStatus: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      parentAsset?: string | undefined;
      flaggedCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      reviewerName?: string | null | undefined;
      reviewerCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      reason?: "duplicate" | "fake" | "legal" | "misleading" | "off-topic" | "other" | undefined;
      note?: string | null | undefined;
      childAsset?: string | undefined;
      childStatus?: "age-restricted" | "allowed" | "blocked" | "limited" | "purged" | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      parentAsset: zod.ZodOptional<zod.ZodString>;
      flaggedCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      reviewerName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      reviewerCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      reason: zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>;
      note: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      childAsset: zod.ZodOptional<zod.ZodString>;
      childStatus: zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>;
    }, zod.core.$strip>;
  };
  readonly "asset.blocked": {
    id: "asset.blocked";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      parentAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      flaggedCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      reviewerName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      reviewerCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      reason: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>>;
      note: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      childAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      childStatus: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      parentAsset?: string | undefined;
      flaggedCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      reviewerName?: string | null | undefined;
      reviewerCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      reason?: "duplicate" | "fake" | "legal" | "misleading" | "off-topic" | "other" | undefined;
      note?: string | null | undefined;
      childAsset?: string | undefined;
      childStatus?: "age-restricted" | "allowed" | "blocked" | "limited" | "purged" | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      parentAsset: zod.ZodOptional<zod.ZodString>;
      flaggedCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      reviewerName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      reviewerCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      reason: zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>;
      note: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      childAsset: zod.ZodOptional<zod.ZodString>;
      childStatus: zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>;
    }, zod.core.$strip>;
  };
  readonly "asset.purged": {
    id: "asset.purged";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      parentAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      flaggedCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      reviewerName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      reviewerCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      reason: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>>;
      note: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      childAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      childStatus: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      parentAsset?: string | undefined;
      flaggedCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      reviewerName?: string | null | undefined;
      reviewerCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      reason?: "duplicate" | "fake" | "legal" | "misleading" | "off-topic" | "other" | undefined;
      note?: string | null | undefined;
      childAsset?: string | undefined;
      childStatus?: "age-restricted" | "allowed" | "blocked" | "limited" | "purged" | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      parentAsset: zod.ZodOptional<zod.ZodString>;
      flaggedCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      reviewerName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      reviewerCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      reason: zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>;
      note: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      childAsset: zod.ZodOptional<zod.ZodString>;
      childStatus: zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>;
    }, zod.core.$strip>;
  };
  readonly "asset.requirement-not-met": {
    id: "asset.requirement-not-met";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      parentAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      flaggedCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      reviewerName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      reviewerCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      reason: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>>;
      note: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      childAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      childStatus: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>>;
      feature: EventFieldDefinition<zod.ZodEnum<{
        "face-detection": "face-detection";
      }>>;
      unmetReason: EventFieldDefinition<zod.ZodEnum<{
        "not-evaluated": "not-evaluated";
        "too-few": "too-few";
        "too-many": "too-many";
      }>>;
      moderationStatus: EventFieldDefinition<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      parentAsset?: string | undefined;
      flaggedCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      reviewerName?: string | null | undefined;
      reviewerCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      reason?: "duplicate" | "fake" | "legal" | "misleading" | "off-topic" | "other" | undefined;
      note?: string | null | undefined;
      childAsset?: string | undefined;
      childStatus?: "age-restricted" | "allowed" | "blocked" | "limited" | "purged" | undefined;
      feature: "face-detection";
      unmetReason: "not-evaluated" | "too-few" | "too-many";
      moderationStatus: "age-restricted" | "allowed" | "blocked" | "limited" | "purged";
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      parentAsset: zod.ZodOptional<zod.ZodString>;
      flaggedCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      reviewerName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      reviewerCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      reason: zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>;
      note: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      childAsset: zod.ZodOptional<zod.ZodString>;
      childStatus: zod.ZodOptional<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>;
      feature: zod.ZodEnum<{
        "face-detection": "face-detection";
      }>;
      unmetReason: zod.ZodEnum<{
        "not-evaluated": "not-evaluated";
        "too-few": "too-few";
        "too-many": "too-many";
      }>;
      moderationStatus: zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>;
    }, zod.core.$strip>;
  };
  readonly "asset.failed": {
    id: "asset.failed";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      parentAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      previousStatus: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        completed: "completed";
        failed: "failed";
        processing: "processing";
        queued: "queued";
      }>>>>;
      failureReason: EventFieldDefinition<zod.ZodEnum<{
        "bundle-expired": "bundle-expired";
        "duration-limit": "duration-limit";
        "file-too-large": "file-too-large";
        "free-upload-text-limit": "free-upload-text-limit";
        "media-limit": "media-limit";
        "multiple-tracks": "multiple-tracks";
        "processing-error": "processing-error";
        "resolution-limit": "resolution-limit";
        "too-many-items": "too-many-items";
        "type-mismatch": "type-mismatch";
        "undecodable-content": "undecodable-content";
        "unsupported-format": "unsupported-format";
        "uploads-paused": "uploads-paused";
        "website-unavailable": "website-unavailable";
      }>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      parentAsset?: string | undefined;
      previousStatus?: "completed" | "failed" | "processing" | "queued" | null | undefined;
      failureReason: "bundle-expired" | "duration-limit" | "file-too-large" | "free-upload-text-limit" | "media-limit" | "multiple-tracks" | "processing-error" | "resolution-limit" | "too-many-items" | "type-mismatch" | "undecodable-content" | "unsupported-format" | "uploads-paused" | "website-unavailable";
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      parentAsset: zod.ZodOptional<zod.ZodString>;
      previousStatus: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        completed: "completed";
        failed: "failed";
        processing: "processing";
        queued: "queued";
      }>>>;
      failureReason: zod.ZodEnum<{
        "bundle-expired": "bundle-expired";
        "duration-limit": "duration-limit";
        "file-too-large": "file-too-large";
        "free-upload-text-limit": "free-upload-text-limit";
        "media-limit": "media-limit";
        "multiple-tracks": "multiple-tracks";
        "processing-error": "processing-error";
        "resolution-limit": "resolution-limit";
        "too-many-items": "too-many-items";
        "type-mismatch": "type-mismatch";
        "undecodable-content": "undecodable-content";
        "unsupported-format": "unsupported-format";
        "uploads-paused": "uploads-paused";
        "website-unavailable": "website-unavailable";
      }>;
    }, zod.core.$strip>;
  };
  readonly "asset.progress-updated": {
    id: "asset.progress-updated";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      completedSections: EventFieldDefinition<zod.ZodNumber>;
      totalSections: EventFieldDefinition<zod.ZodNumber>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      completedSections: number;
      totalSections: number;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      completedSections: zod.ZodNumber;
      totalSections: zod.ZodNumber;
    }, zod.core.$strip>;
  };
  readonly "asset.media-ready": {
    id: "asset.media-ready";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
    }, zod.core.$strip>;
  };
  readonly "asset.tagged": {
    id: "asset.tagged";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
    }, zod.core.$strip>;
  };
  readonly "asset.deleted": {
    id: "asset.deleted";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      batchId: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      batchId?: string | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      batchId: zod.ZodOptional<zod.ZodString>;
    }, zod.core.$strip>;
  };
  readonly "asset.content-removed": {
    id: "asset.content-removed";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      batchId: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      batchId?: string | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      batchId: zod.ZodOptional<zod.ZodString>;
    }, zod.core.$strip>;
  };
  readonly "asset.trashed": {
    id: "asset.trashed";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      batchId: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      batchId?: string | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      batchId: zod.ZodOptional<zod.ZodString>;
    }, zod.core.$strip>;
  };
  readonly "asset.restored": {
    id: "asset.restored";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      batchId: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      batchId?: string | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      batchId: zod.ZodOptional<zod.ZodString>;
    }, zod.core.$strip>;
  };
  readonly "asset.replaced": {
    id: "asset.replaced";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      replacedByAssetId: EventFieldDefinition<zod.ZodString>;
      externalId: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      replacedByAssetId: string;
      externalId?: string | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      replacedByAssetId: zod.ZodString;
      externalId: zod.ZodOptional<zod.ZodString>;
    }, zod.core.$strip>;
  };
  readonly "asset.retried": {
    id: "asset.retried";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
    }, zod.core.$strip>;
  };
  readonly "asset.review-requested": {
    id: "asset.review-requested";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      parentAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      reviewId: EventFieldDefinition<zod.ZodString>;
      automatedStatus: EventFieldDefinition<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
      }>>;
      reviewReason: EventFieldDefinition<zod.ZodEnum<{
        held: "held";
        policy: "policy";
        reported: "reported";
        sampled: "sampled";
        uncertain: "uncertain";
      }>>;
      uncertainCategories: EventFieldDefinition<zod.ZodArray<zod.ZodEnum<{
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
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      parentAsset?: string | undefined;
      reviewId: string;
      automatedStatus: "age-restricted" | "allowed" | "blocked" | "limited";
      reviewReason: "held" | "policy" | "reported" | "sampled" | "uncertain";
      uncertainCategories: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[];
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      parentAsset: zod.ZodOptional<zod.ZodString>;
      reviewId: zod.ZodString;
      automatedStatus: zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
      }>;
      reviewReason: zod.ZodEnum<{
        held: "held";
        policy: "policy";
        reported: "reported";
        sampled: "sampled";
        uncertain: "uncertain";
      }>;
      uncertainCategories: zod.ZodArray<zod.ZodEnum<{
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
      }>>;
    }, zod.core.$strip>;
  };
  readonly "asset.reported": {
    id: "asset.reported";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      reviewId: EventFieldDefinition<zod.ZodString>;
      note: EventFieldDefinition<zod.ZodNullable<zod.ZodString>>;
      reporterId: EventFieldDefinition<zod.ZodNullable<zod.ZodString>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      reviewId: string;
      note: string | null;
      reporterId: string | null;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      reviewId: zod.ZodString;
      note: zod.ZodNullable<zod.ZodString>;
      reporterId: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strip>;
  };
  readonly "asset.review-completed": {
    id: "asset.review-completed";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      parentAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      reviewId: EventFieldDefinition<zod.ZodString>;
      decision: EventFieldDefinition<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>>;
      appliedToAsset: EventFieldDefinition<zod.ZodBoolean>;
      reviewerName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      reviewerCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      reason: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>>;
      note: EventFieldDefinition<zod.ZodNullable<zod.ZodString>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      parentAsset?: string | undefined;
      reviewId: string;
      decision: "age-restricted" | "allowed" | "blocked" | "limited" | "purged";
      appliedToAsset: boolean;
      reviewerName?: string | null | undefined;
      reviewerCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      reason?: "duplicate" | "fake" | "legal" | "misleading" | "off-topic" | "other" | undefined;
      note: string | null;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      parentAsset: zod.ZodOptional<zod.ZodString>;
      reviewId: zod.ZodString;
      decision: zod.ZodEnum<{
        "age-restricted": "age-restricted";
        allowed: "allowed";
        blocked: "blocked";
        limited: "limited";
        purged: "purged";
      }>;
      appliedToAsset: zod.ZodBoolean;
      reviewerName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      reviewerCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      reason: zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>;
      note: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strip>;
  };
  readonly "asset.hash-matched": {
    id: "asset.hash-matched";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      parentAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      hashListId: EventFieldDefinition<zod.ZodString>;
      hashListName: EventFieldDefinition<zod.ZodString>;
      distance: EventFieldDefinition<zod.ZodNumber>;
      matchAction: EventFieldDefinition<zod.ZodEnum<{
        block: "block";
        flag: "flag";
      }>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      parentAsset?: string | undefined;
      hashListId: string;
      hashListName: string;
      distance: number;
      matchAction: "block" | "flag";
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      parentAsset: zod.ZodOptional<zod.ZodString>;
      hashListId: zod.ZodString;
      hashListName: zod.ZodString;
      distance: zod.ZodNumber;
      matchAction: zod.ZodEnum<{
        block: "block";
        flag: "flag";
      }>;
    }, zod.core.$strip>;
  };
  readonly "asset.link-flagged": {
    id: "asset.link-flagged";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      assetName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      assetType: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>>;
      parentAsset: EventFieldDefinition<zod.ZodOptional<zod.ZodString>>;
      linkVerdict: EventFieldDefinition<zod.ZodEnum<{
        adult: "adult";
        gambling: "gambling";
        malware: "malware";
        phishing: "phishing";
        safe: "safe";
        unresolved: "unresolved";
      }>>;
      linkUrl: EventFieldDefinition<zod.ZodString>;
      linkFinalUrl: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      linkStatus: EventFieldDefinition<zod.ZodEnum<{
        "age-restricted": "age-restricted";
        blocked: "blocked";
        limited: "limited";
      }>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      assetName?: string | null | undefined;
      assetType?: "audio" | "bundle" | "file" | "image" | "multimedia-document" | "plaintext-document" | "video" | "website" | null | undefined;
      parentAsset?: string | undefined;
      linkVerdict: "adult" | "gambling" | "malware" | "phishing" | "safe" | "unresolved";
      linkUrl: string;
      linkFinalUrl?: string | null | undefined;
      linkStatus: "age-restricted" | "blocked" | "limited";
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      assetName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      assetType: zod.ZodOptional<zod.ZodNullable<zod.ZodEnum<{
        audio: "audio";
        bundle: "bundle";
        file: "file";
        image: "image";
        "multimedia-document": "multimedia-document";
        "plaintext-document": "plaintext-document";
        video: "video";
        website: "website";
      }>>>;
      parentAsset: zod.ZodOptional<zod.ZodString>;
      linkVerdict: zod.ZodEnum<{
        adult: "adult";
        gambling: "gambling";
        malware: "malware";
        phishing: "phishing";
        safe: "safe";
        unresolved: "unresolved";
      }>;
      linkUrl: zod.ZodString;
      linkFinalUrl: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      linkStatus: zod.ZodEnum<{
        "age-restricted": "age-restricted";
        blocked: "blocked";
        limited: "limited";
      }>;
    }, zod.core.$strip>;
  };
  readonly "usage.free-uploads-exhausted": {
    id: "usage.free-uploads-exhausted";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      limit: EventFieldDefinition<zod.ZodNumber>;
      used: EventFieldDefinition<zod.ZodNumber>;
      organisationId: EventFieldDefinition<zod.ZodString>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      limit: number;
      used: number;
      organisationId: string;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      limit: zod.ZodNumber;
      used: zod.ZodNumber;
      organisationId: zod.ZodString;
    }, zod.core.$strip>;
  };
  readonly "usage.uploads-paused": {
    id: "usage.uploads-paused";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      reason: EventFieldDefinition<zod.ZodEnum<{
        "payment-failed": "payment-failed";
        "project-budget": "project-budget";
        "spend-limit": "spend-limit";
        "usage-cap": "usage-cap";
      }>>;
      resumesAt: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      reason: "payment-failed" | "project-budget" | "spend-limit" | "usage-cap";
      resumesAt?: number | null | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      reason: zod.ZodEnum<{
        "payment-failed": "payment-failed";
        "project-budget": "project-budget";
        "spend-limit": "spend-limit";
        "usage-cap": "usage-cap";
      }>;
      resumesAt: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
    }, zod.core.$strip>;
  };
  readonly "uploader.daily-limit-reached": {
    id: "uploader.daily-limit-reached";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      uploaderId: EventFieldDefinition<zod.ZodString>;
      uploaderName: EventFieldDefinition<zod.ZodString>;
      dailyLimit: EventFieldDefinition<zod.ZodNumber>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      uploaderId: string;
      uploaderName: string;
      dailyLimit: number;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      uploaderId: zod.ZodString;
      uploaderName: zod.ZodString;
      dailyLimit: zod.ZodNumber;
    }, zod.core.$strip>;
  };
  readonly "author.status-changed": {
    id: "author.status-changed";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "author" | undefined;
    fields: {
      authorId: EventFieldDefinition<zod.ZodString>;
      status: EventFieldDefinition<zod.ZodEnum<{
        active: "active";
        banned: "banned";
        suspended: "suspended";
        watched: "watched";
      }>>;
      previousStatus: EventFieldDefinition<zod.ZodEnum<{
        active: "active";
        banned: "banned";
        suspended: "suspended";
        watched: "watched";
      }>>;
      statusUntil: EventFieldDefinition<zod.ZodNullable<zod.ZodNumber>>;
      reason: EventFieldDefinition<zod.ZodNullable<zod.ZodString>>;
      strikes: EventFieldDefinition<zod.ZodNumber>;
      revision: EventFieldDefinition<zod.ZodOptional<zod.ZodNumber>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      authorId: string;
      status: "active" | "banned" | "suspended" | "watched";
      previousStatus: "active" | "banned" | "suspended" | "watched";
      statusUntil: number | null;
      reason: string | null;
      strikes: number;
      revision?: number | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      authorId: zod.ZodString;
      status: zod.ZodEnum<{
        active: "active";
        banned: "banned";
        suspended: "suspended";
        watched: "watched";
      }>;
      previousStatus: zod.ZodEnum<{
        active: "active";
        banned: "banned";
        suspended: "suspended";
        watched: "watched";
      }>;
      statusUntil: zod.ZodNullable<zod.ZodNumber>;
      reason: zod.ZodNullable<zod.ZodString>;
      strikes: zod.ZodNumber;
      revision: zod.ZodOptional<zod.ZodNumber>;
    }, zod.core.$strip>;
  };
  readonly "author.signal-detected": {
    id: "author.signal-detected";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "author" | undefined;
    fields: {
      authorId: EventFieldDefinition<zod.ZodString>;
      signal: EventFieldDefinition<zod.ZodEnum<{
        repetition: "repetition";
        velocity: "velocity";
      }>>;
      reason: EventFieldDefinition<zod.ZodString>;
      outcome: EventFieldDefinition<zod.ZodEnum<{
        none: "none";
        strike: "strike";
        watch: "watch";
      }>>;
      assetId: EventFieldDefinition<zod.ZodString>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      authorId: string;
      signal: "repetition" | "velocity";
      reason: string;
      outcome: "none" | "strike" | "watch";
      assetId: string;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      authorId: zod.ZodString;
      signal: zod.ZodEnum<{
        repetition: "repetition";
        velocity: "velocity";
      }>;
      reason: zod.ZodString;
      outcome: zod.ZodEnum<{
        none: "none";
        strike: "strike";
        watch: "watch";
      }>;
      assetId: zod.ZodString;
    }, zod.core.$strip>;
  };
  readonly "author.profile-changed": {
    id: "author.profile-changed";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      authorId: EventFieldDefinition<zod.ZodString>;
      changes: EventFieldDefinition<zod.ZodArray<zod.ZodEnum<{
        avatar: "avatar";
        name: "name";
        "reply-emails": "reply-emails";
      }>>>;
      source: EventFieldDefinition<zod.ZodEnum<{
        project: "project";
        reader: "reader";
        "sign-in": "sign-in";
      }>>;
      name: EventFieldDefinition<zod.ZodString>;
      avatarUrl: EventFieldDefinition<zod.ZodNullable<zod.ZodString>>;
      replyEmails: EventFieldDefinition<zod.ZodBoolean>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      authorId: string;
      changes: ("avatar" | "name" | "reply-emails")[];
      source: "project" | "reader" | "sign-in";
      name: string;
      avatarUrl: string | null;
      replyEmails: boolean;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      authorId: zod.ZodString;
      changes: zod.ZodArray<zod.ZodEnum<{
        avatar: "avatar";
        name: "name";
        "reply-emails": "reply-emails";
      }>>;
      source: zod.ZodEnum<{
        project: "project";
        reader: "reader";
        "sign-in": "sign-in";
      }>;
      name: zod.ZodString;
      avatarUrl: zod.ZodNullable<zod.ZodString>;
      replyEmails: zod.ZodBoolean;
    }, zod.core.$strip>;
  };
  readonly "author.deleted": {
    id: "author.deleted";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "author" | undefined;
    fields: {
      authorId: EventFieldDefinition<zod.ZodString>;
      deletedBy: EventFieldDefinition<zod.ZodEnum<{
        project: "project";
        reader: "reader";
      }>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      authorId: string;
      deletedBy: "project" | "reader";
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      authorId: zod.ZodString;
      deletedBy: zod.ZodEnum<{
        project: "project";
        reader: "reader";
      }>;
    }, zod.core.$strip>;
  };
  readonly "post.created": {
    id: "post.created";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "post" | undefined;
    fields: {
      threadId: EventFieldDefinition<zod.ZodString>;
      threadKey: EventFieldDefinition<zod.ZodString>;
      threadNamespace: EventFieldDefinition<zod.ZodString>;
      postId: EventFieldDefinition<zod.ZodString>;
      authorId: EventFieldDefinition<zod.ZodString>;
      parentId: EventFieldDefinition<zod.ZodNullable<zod.ZodString>>;
      status: EventFieldDefinition<zod.ZodEnum<{
        limited: "limited";
        pending: "pending";
        published: "published";
        removed: "removed";
      }>>;
      postCount: EventFieldDefinition<zod.ZodNumber>;
      postCountSequence: EventFieldDefinition<zod.ZodNumber>;
      attachmentCount: EventFieldDefinition<zod.ZodNumber>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      threadId: string;
      threadKey: string;
      threadNamespace: string;
      postId: string;
      authorId: string;
      parentId: string | null;
      status: "limited" | "pending" | "published" | "removed";
      postCount: number;
      postCountSequence: number;
      attachmentCount: number;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      threadId: zod.ZodString;
      threadKey: zod.ZodString;
      threadNamespace: zod.ZodString;
      postId: zod.ZodString;
      authorId: zod.ZodString;
      parentId: zod.ZodNullable<zod.ZodString>;
      status: zod.ZodEnum<{
        limited: "limited";
        pending: "pending";
        published: "published";
        removed: "removed";
      }>;
      postCount: zod.ZodNumber;
      postCountSequence: zod.ZodNumber;
      attachmentCount: zod.ZodNumber;
    }, zod.core.$strip>;
  };
  readonly "post.published": {
    id: "post.published";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "post" | undefined;
    fields: {
      threadId: EventFieldDefinition<zod.ZodString>;
      threadKey: EventFieldDefinition<zod.ZodString>;
      threadNamespace: EventFieldDefinition<zod.ZodString>;
      postId: EventFieldDefinition<zod.ZodString>;
      authorId: EventFieldDefinition<zod.ZodString>;
      status: EventFieldDefinition<zod.ZodEnum<{
        limited: "limited";
        pending: "pending";
        published: "published";
        removed: "removed";
      }>>;
      postCount: EventFieldDefinition<zod.ZodNumber>;
      postCountSequence: EventFieldDefinition<zod.ZodNumber>;
      attachmentCount: EventFieldDefinition<zod.ZodNumber>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      threadId: string;
      threadKey: string;
      threadNamespace: string;
      postId: string;
      authorId: string;
      status: "limited" | "pending" | "published" | "removed";
      postCount: number;
      postCountSequence: number;
      attachmentCount: number;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      threadId: zod.ZodString;
      threadKey: zod.ZodString;
      threadNamespace: zod.ZodString;
      postId: zod.ZodString;
      authorId: zod.ZodString;
      status: zod.ZodEnum<{
        limited: "limited";
        pending: "pending";
        published: "published";
        removed: "removed";
      }>;
      postCount: zod.ZodNumber;
      postCountSequence: zod.ZodNumber;
      attachmentCount: zod.ZodNumber;
    }, zod.core.$strip>;
  };
  readonly "post.deleted": {
    id: "post.deleted";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "post" | undefined;
    fields: {
      threadId: EventFieldDefinition<zod.ZodString>;
      threadKey: EventFieldDefinition<zod.ZodString>;
      threadNamespace: EventFieldDefinition<zod.ZodString>;
      postId: EventFieldDefinition<zod.ZodString>;
      authorId: EventFieldDefinition<zod.ZodString>;
      postCount: EventFieldDefinition<zod.ZodNumber>;
      postCountSequence: EventFieldDefinition<zod.ZodNumber>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      threadId: string;
      threadKey: string;
      threadNamespace: string;
      postId: string;
      authorId: string;
      postCount: number;
      postCountSequence: number;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      threadId: zod.ZodString;
      threadKey: zod.ZodString;
      threadNamespace: zod.ZodString;
      postId: zod.ZodString;
      authorId: zod.ZodString;
      postCount: zod.ZodNumber;
      postCountSequence: zod.ZodNumber;
    }, zod.core.$strip>;
  };
  readonly "post.removed": {
    id: "post.removed";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "post" | undefined;
    fields: {
      threadId: EventFieldDefinition<zod.ZodString>;
      threadKey: EventFieldDefinition<zod.ZodString>;
      threadNamespace: EventFieldDefinition<zod.ZodString>;
      postId: EventFieldDefinition<zod.ZodString>;
      authorId: EventFieldDefinition<zod.ZodString>;
      removedBy: EventFieldDefinition<zod.ZodEnum<{
        moderation: "moderation";
        moderator: "moderator";
      }>>;
      removalReason: EventFieldDefinition<zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>>;
      removalCategories: EventFieldDefinition<zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      }>>>>;
      postCount: EventFieldDefinition<zod.ZodNumber>;
      postCountSequence: EventFieldDefinition<zod.ZodNumber>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      threadId: string;
      threadKey: string;
      threadNamespace: string;
      postId: string;
      authorId: string;
      removedBy: "moderation" | "moderator";
      removalReason?: "duplicate" | "fake" | "legal" | "misleading" | "off-topic" | "other" | undefined;
      removalCategories?: ("ai-safety" | "criminal-activity" | "harassment" | "hate" | "personal-information" | "profanity" | "self-harm" | "sexual" | "spam" | "violence")[] | undefined;
      postCount: number;
      postCountSequence: number;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      threadId: zod.ZodString;
      threadKey: zod.ZodString;
      threadNamespace: zod.ZodString;
      postId: zod.ZodString;
      authorId: zod.ZodString;
      removedBy: zod.ZodEnum<{
        moderation: "moderation";
        moderator: "moderator";
      }>;
      removalReason: zod.ZodOptional<zod.ZodEnum<{
        duplicate: "duplicate";
        fake: "fake";
        legal: "legal";
        misleading: "misleading";
        "off-topic": "off-topic";
        other: "other";
      }>>;
      removalCategories: zod.ZodOptional<zod.ZodArray<zod.ZodEnum<{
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
      postCount: zod.ZodNumber;
      postCountSequence: zod.ZodNumber;
    }, zod.core.$strip>;
  };
  readonly "post.restored": {
    id: "post.restored";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "post" | undefined;
    fields: {
      threadId: EventFieldDefinition<zod.ZodString>;
      threadKey: EventFieldDefinition<zod.ZodString>;
      threadNamespace: EventFieldDefinition<zod.ZodString>;
      postId: EventFieldDefinition<zod.ZodString>;
      authorId: EventFieldDefinition<zod.ZodString>;
      status: EventFieldDefinition<zod.ZodEnum<{
        limited: "limited";
        pending: "pending";
        published: "published";
        removed: "removed";
      }>>;
      postCount: EventFieldDefinition<zod.ZodNumber>;
      postCountSequence: EventFieldDefinition<zod.ZodNumber>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      threadId: string;
      threadKey: string;
      threadNamespace: string;
      postId: string;
      authorId: string;
      status: "limited" | "pending" | "published" | "removed";
      postCount: number;
      postCountSequence: number;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      threadId: zod.ZodString;
      threadKey: zod.ZodString;
      threadNamespace: zod.ZodString;
      postId: zod.ZodString;
      authorId: zod.ZodString;
      status: zod.ZodEnum<{
        limited: "limited";
        pending: "pending";
        published: "published";
        removed: "removed";
      }>;
      postCount: zod.ZodNumber;
      postCountSequence: zod.ZodNumber;
    }, zod.core.$strip>;
  };
  readonly "post.featured": {
    id: "post.featured";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "post" | undefined;
    fields: {
      threadId: EventFieldDefinition<zod.ZodString>;
      threadKey: EventFieldDefinition<zod.ZodString>;
      threadNamespace: EventFieldDefinition<zod.ZodString>;
      postId: EventFieldDefinition<zod.ZodString>;
      authorId: EventFieldDefinition<zod.ZodString>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      threadId: string;
      threadKey: string;
      threadNamespace: string;
      postId: string;
      authorId: string;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      threadId: zod.ZodString;
      threadKey: zod.ZodString;
      threadNamespace: zod.ZodString;
      postId: zod.ZodString;
      authorId: zod.ZodString;
    }, zod.core.$strip>;
  };
  readonly "post.unfeatured": {
    id: "post.unfeatured";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "post" | undefined;
    fields: {
      threadId: EventFieldDefinition<zod.ZodString>;
      threadKey: EventFieldDefinition<zod.ZodString>;
      threadNamespace: EventFieldDefinition<zod.ZodString>;
      postId: EventFieldDefinition<zod.ZodString>;
      authorId: EventFieldDefinition<zod.ZodString>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      threadId: string;
      threadKey: string;
      threadNamespace: string;
      postId: string;
      authorId: string;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      threadId: zod.ZodString;
      threadKey: zod.ZodString;
      threadNamespace: zod.ZodString;
      postId: zod.ZodString;
      authorId: zod.ZodString;
    }, zod.core.$strip>;
  };
  readonly "thread.closed": {
    id: "thread.closed";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "thread" | undefined;
    fields: {
      threadId: EventFieldDefinition<zod.ZodString>;
      threadKey: EventFieldDefinition<zod.ZodString>;
      threadNamespace: EventFieldDefinition<zod.ZodString>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      threadId: string;
      threadKey: string;
      threadNamespace: string;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      threadId: zod.ZodString;
      threadKey: zod.ZodString;
      threadNamespace: zod.ZodString;
    }, zod.core.$strip>;
  };
  readonly "thread.reopened": {
    id: "thread.reopened";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "thread" | undefined;
    fields: {
      threadId: EventFieldDefinition<zod.ZodString>;
      threadKey: EventFieldDefinition<zod.ZodString>;
      threadNamespace: EventFieldDefinition<zod.ZodString>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      threadId: string;
      threadKey: string;
      threadNamespace: string;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      threadId: zod.ZodString;
      threadKey: zod.ZodString;
      threadNamespace: zod.ZodString;
    }, zod.core.$strip>;
  };
  readonly "discussion.import-completed": {
    id: "discussion.import-completed";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      imported: EventFieldDefinition<zod.ZodNumber>;
      skipped: EventFieldDefinition<zod.ZodNumber>;
      failed: EventFieldDefinition<zod.ZodNumber>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      imported: number;
      skipped: number;
      failed: number;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      imported: zod.ZodNumber;
      skipped: zod.ZodNumber;
      failed: zod.ZodNumber;
    }, zod.core.$strip>;
  };
  readonly "project.member-joined": {
    id: "project.member-joined";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "member" | undefined;
    fields: {
      memberUserId: EventFieldDefinition<zod.ZodString>;
      memberName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      role: EventFieldDefinition<zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        editor: "editor";
        reviewer: "reviewer";
        viewer: "viewer";
      }>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      memberUserId: string;
      memberName?: string | null | undefined;
      role: "admin" | "configurator" | "custom" | "editor" | "reviewer" | "viewer";
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      memberUserId: zod.ZodString;
      memberName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      role: zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        editor: "editor";
        reviewer: "reviewer";
        viewer: "viewer";
      }>;
    }, zod.core.$strip>;
  };
  readonly "project.member-removed": {
    id: "project.member-removed";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "member" | undefined;
    fields: {
      memberUserId: EventFieldDefinition<zod.ZodString>;
      memberName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      role: EventFieldDefinition<zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        editor: "editor";
        reviewer: "reviewer";
        viewer: "viewer";
      }>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      memberUserId: string;
      memberName?: string | null | undefined;
      role: "admin" | "configurator" | "custom" | "editor" | "reviewer" | "viewer";
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      memberUserId: zod.ZodString;
      memberName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      role: zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        editor: "editor";
        reviewer: "reviewer";
        viewer: "viewer";
      }>;
    }, zod.core.$strip>;
  };
  readonly "project.member-left": {
    id: "project.member-left";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "member" | undefined;
    fields: {
      memberUserId: EventFieldDefinition<zod.ZodString>;
      memberName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      role: EventFieldDefinition<zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        editor: "editor";
        reviewer: "reviewer";
        viewer: "viewer";
      }>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      memberUserId: string;
      memberName?: string | null | undefined;
      role: "admin" | "configurator" | "custom" | "editor" | "reviewer" | "viewer";
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      memberUserId: zod.ZodString;
      memberName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      role: zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        editor: "editor";
        reviewer: "reviewer";
        viewer: "viewer";
      }>;
    }, zod.core.$strip>;
  };
  readonly "project.member-role-changed": {
    id: "project.member-role-changed";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "member" | undefined;
    fields: {
      memberUserId: EventFieldDefinition<zod.ZodString>;
      memberName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      previousRole: EventFieldDefinition<zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        editor: "editor";
        reviewer: "reviewer";
        viewer: "viewer";
      }>>;
      role: EventFieldDefinition<zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        editor: "editor";
        reviewer: "reviewer";
        viewer: "viewer";
      }>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      memberUserId: string;
      memberName?: string | null | undefined;
      previousRole: "admin" | "configurator" | "custom" | "editor" | "reviewer" | "viewer";
      role: "admin" | "configurator" | "custom" | "editor" | "reviewer" | "viewer";
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      memberUserId: zod.ZodString;
      memberName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      previousRole: zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        editor: "editor";
        reviewer: "reviewer";
        viewer: "viewer";
      }>;
      role: zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        editor: "editor";
        reviewer: "reviewer";
        viewer: "viewer";
      }>;
    }, zod.core.$strip>;
  };
  readonly "project.invitation-sent": {
    id: "project.invitation-sent";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      inviteeEmail: EventFieldDefinition<zod.ZodString>;
      role: EventFieldDefinition<zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        editor: "editor";
        reviewer: "reviewer";
        viewer: "viewer";
      }>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      inviteeEmail: string;
      role: "admin" | "configurator" | "custom" | "editor" | "reviewer" | "viewer";
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      inviteeEmail: zod.ZodString;
      role: zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        editor: "editor";
        reviewer: "reviewer";
        viewer: "viewer";
      }>;
    }, zod.core.$strip>;
  };
  readonly "project.transferred": {
    id: "project.transferred";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      previousOrganisationId: EventFieldDefinition<zod.ZodString>;
      previousOrganisationName: EventFieldDefinition<zod.ZodString>;
      organisationId: EventFieldDefinition<zod.ZodString>;
      organisationName: EventFieldDefinition<zod.ZodString>;
      method: EventFieldDefinition<zod.ZodEnum<{
        handover: "handover";
        move: "move";
      }>>;
      apiKeysRevoked: EventFieldDefinition<zod.ZodNumber>;
      connectorsPaused: EventFieldDefinition<zod.ZodNumber>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      previousOrganisationId: string;
      previousOrganisationName: string;
      organisationId: string;
      organisationName: string;
      method: "handover" | "move";
      apiKeysRevoked: number;
      connectorsPaused: number;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      previousOrganisationId: zod.ZodString;
      previousOrganisationName: zod.ZodString;
      organisationId: zod.ZodString;
      organisationName: zod.ZodString;
      method: zod.ZodEnum<{
        handover: "handover";
        move: "move";
      }>;
      apiKeysRevoked: zod.ZodNumber;
      connectorsPaused: zod.ZodNumber;
    }, zod.core.$strip>;
  };
  readonly "api-key.created": {
    id: "api-key.created";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "api-key" | undefined;
    fields: {
      keyId: EventFieldDefinition<zod.ZodString>;
      keyName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      role: EventFieldDefinition<zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        viewer: "viewer";
      }>>;
      createdByName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      keyId: string;
      keyName?: string | null | undefined;
      role: "admin" | "configurator" | "custom" | "viewer";
      createdByName?: string | null | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      keyId: zod.ZodString;
      keyName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      role: zod.ZodEnum<{
        admin: "admin";
        configurator: "configurator";
        custom: "custom";
        viewer: "viewer";
      }>;
      createdByName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    }, zod.core.$strip>;
  };
  readonly "api-key.revoked": {
    id: "api-key.revoked";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "api-key" | undefined;
    fields: {
      keyId: EventFieldDefinition<zod.ZodString>;
      keyName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      revokedByName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      keyId: string;
      keyName?: string | null | undefined;
      revokedByName?: string | null | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      keyId: zod.ZodString;
      keyName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      revokedByName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    }, zod.core.$strip>;
  };
  readonly "api-key.deleted": {
    id: "api-key.deleted";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: "api-key" | undefined;
    fields: {
      keyId: EventFieldDefinition<zod.ZodString>;
      keyName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
      deletedByName: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      keyId: string;
      keyName?: string | null | undefined;
      deletedByName?: string | null | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      keyId: zod.ZodString;
      keyName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
      deletedByName: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    }, zod.core.$strip>;
  };
  readonly "connector.disabled": {
    id: "connector.disabled";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      connectorId: EventFieldDefinition<zod.ZodString>;
      connectorName: EventFieldDefinition<zod.ZodString>;
      connectorType: EventFieldDefinition<zod.ZodEnum<{
        discord: "discord";
        email: "email";
        "in-app": "in-app";
        slack: "slack";
        webhook: "webhook";
      }>>;
      consecutiveFailures: EventFieldDefinition<zod.ZodNumber>;
      lastError: EventFieldDefinition<zod.ZodOptional<zod.ZodNullable<zod.ZodString>>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      connectorId: string;
      connectorName: string;
      connectorType: "discord" | "email" | "in-app" | "slack" | "webhook";
      consecutiveFailures: number;
      lastError?: string | null | undefined;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      connectorId: zod.ZodString;
      connectorName: zod.ZodString;
      connectorType: zod.ZodEnum<{
        discord: "discord";
        email: "email";
        "in-app": "in-app";
        slack: "slack";
        webhook: "webhook";
      }>;
      consecutiveFailures: zod.ZodNumber;
      lastError: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
    }, zod.core.$strip>;
  };
  readonly "connection.connected": {
    id: "connection.connected";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      connectionId: EventFieldDefinition<zod.ZodString>;
      platform: EventFieldDefinition<zod.ZodEnum<{
        cloudinary: "cloudinary";
        contentful: "contentful";
        discord: "discord";
        ghost: "ghost";
        kick: "kick";
        sanity: "sanity";
        sendbird: "sendbird";
        slack: "slack";
        telegram: "telegram";
        twitch: "twitch";
        "youtube-live": "youtube-live";
      }>>;
      connectionName: EventFieldDefinition<zod.ZodString>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      connectionId: string;
      platform: "cloudinary" | "contentful" | "discord" | "ghost" | "kick" | "sanity" | "sendbird" | "slack" | "telegram" | "twitch" | "youtube-live";
      connectionName: string;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      connectionId: zod.ZodString;
      platform: zod.ZodEnum<{
        cloudinary: "cloudinary";
        contentful: "contentful";
        discord: "discord";
        ghost: "ghost";
        kick: "kick";
        sanity: "sanity";
        sendbird: "sendbird";
        slack: "slack";
        telegram: "telegram";
        twitch: "twitch";
        "youtube-live": "youtube-live";
      }>;
      connectionName: zod.ZodString;
    }, zod.core.$strip>;
  };
  readonly "connection.disconnected": {
    id: "connection.disconnected";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      connectionId: EventFieldDefinition<zod.ZodString>;
      platform: EventFieldDefinition<zod.ZodEnum<{
        cloudinary: "cloudinary";
        contentful: "contentful";
        discord: "discord";
        ghost: "ghost";
        kick: "kick";
        sanity: "sanity";
        sendbird: "sendbird";
        slack: "slack";
        telegram: "telegram";
        twitch: "twitch";
        "youtube-live": "youtube-live";
      }>>;
      connectionName: EventFieldDefinition<zod.ZodString>;
      reason: EventFieldDefinition<zod.ZodUnion<readonly [zod.ZodLiteral<"disconnected">, zod.ZodEnum<{
        "api-key-revoked": "api-key-revoked";
        "bot-removed": "bot-removed";
        "missing-permissions": "missing-permissions";
        "token-revoked": "token-revoked";
      }>]>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      connectionId: string;
      platform: "cloudinary" | "contentful" | "discord" | "ghost" | "kick" | "sanity" | "sendbird" | "slack" | "telegram" | "twitch" | "youtube-live";
      connectionName: string;
      reason: "api-key-revoked" | "bot-removed" | "disconnected" | "missing-permissions" | "token-revoked";
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      connectionId: zod.ZodString;
      platform: zod.ZodEnum<{
        cloudinary: "cloudinary";
        contentful: "contentful";
        discord: "discord";
        ghost: "ghost";
        kick: "kick";
        sanity: "sanity";
        sendbird: "sendbird";
        slack: "slack";
        telegram: "telegram";
        twitch: "twitch";
        "youtube-live": "youtube-live";
      }>;
      connectionName: zod.ZodString;
      reason: zod.ZodUnion<readonly [zod.ZodLiteral<"disconnected">, zod.ZodEnum<{
        "api-key-revoked": "api-key-revoked";
        "bot-removed": "bot-removed";
        "missing-permissions": "missing-permissions";
        "token-revoked": "token-revoked";
      }>]>;
    }, zod.core.$strip>;
  };
  readonly "connection.action-taken": {
    id: "connection.action-taken";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      connectionId: EventFieldDefinition<zod.ZodString>;
      platform: EventFieldDefinition<zod.ZodEnum<{
        cloudinary: "cloudinary";
        contentful: "contentful";
        discord: "discord";
        ghost: "ghost";
        kick: "kick";
        sanity: "sanity";
        sendbird: "sendbird";
        slack: "slack";
        telegram: "telegram";
        twitch: "twitch";
        "youtube-live": "youtube-live";
      }>>;
      connectionName: EventFieldDefinition<zod.ZodString>;
      actions: EventFieldDefinition<zod.ZodArray<zod.ZodEnum<{
        "content-held": "content-held";
        "content-released": "content-released";
        "member-timed-out": "member-timed-out";
        "message-deleted": "message-deleted";
      }>>>;
      channelId: EventFieldDefinition<zod.ZodString>;
      threadId: EventFieldDefinition<zod.ZodNullable<zod.ZodString>>;
      authorId: EventFieldDefinition<zod.ZodString>;
      messageUrl: EventFieldDefinition<zod.ZodNullable<zod.ZodString>>;
      timedOutUntil: EventFieldDefinition<zod.ZodNullable<zod.ZodNumber>>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      connectionId: string;
      platform: "cloudinary" | "contentful" | "discord" | "ghost" | "kick" | "sanity" | "sendbird" | "slack" | "telegram" | "twitch" | "youtube-live";
      connectionName: string;
      actions: ("content-held" | "content-released" | "member-timed-out" | "message-deleted")[];
      channelId: string;
      threadId: string | null;
      authorId: string;
      messageUrl: string | null;
      timedOutUntil: number | null;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      connectionId: zod.ZodString;
      platform: zod.ZodEnum<{
        cloudinary: "cloudinary";
        contentful: "contentful";
        discord: "discord";
        ghost: "ghost";
        kick: "kick";
        sanity: "sanity";
        sendbird: "sendbird";
        slack: "slack";
        telegram: "telegram";
        twitch: "twitch";
        "youtube-live": "youtube-live";
      }>;
      connectionName: zod.ZodString;
      actions: zod.ZodArray<zod.ZodEnum<{
        "content-held": "content-held";
        "content-released": "content-released";
        "member-timed-out": "member-timed-out";
        "message-deleted": "message-deleted";
      }>>;
      channelId: zod.ZodString;
      threadId: zod.ZodNullable<zod.ZodString>;
      authorId: zod.ZodString;
      messageUrl: zod.ZodNullable<zod.ZodString>;
      timedOutUntil: zod.ZodNullable<zod.ZodNumber>;
    }, zod.core.$strip>;
  };
  readonly "appeal.submitted": {
    id: "appeal.submitted";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      appealId: EventFieldDefinition<zod.ZodString>;
      subjectType: EventFieldDefinition<zod.ZodEnum<{
        post: "post";
        "reported-post": "reported-post";
        "reported-user": "reported-user";
        user: "user";
      }>>;
      subjectId: EventFieldDefinition<zod.ZodString>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      appealId: string;
      subjectType: "post" | "reported-post" | "reported-user" | "user";
      subjectId: string;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      appealId: zod.ZodString;
      subjectType: zod.ZodEnum<{
        post: "post";
        "reported-post": "reported-post";
        "reported-user": "reported-user";
        user: "user";
      }>;
      subjectId: zod.ZodString;
    }, zod.core.$strip>;
  };
  readonly "appeal.resolved": {
    id: "appeal.resolved";
    name: string;
    description: string;
    category: EventCategory;
    severity: EventSeverity;
    /** Whether the in-app connector (notification bell) subscribes to the type by default. */
    notify: boolean;
    /**
     * The project-wide permission needed to see events of this type (portal feed, public events
     * feed) and to subscribe a connector to it.
     */
    permission: PermissionAction;
    /** Types of unreleased features are left out of the published contract until enabled. */
    enabled?: boolean;
    /**
     * The kind of resource other than an asset that events of this type are about: each is numbered
     * in that resource's sequence (`getEventResourceKind`). Asset events are about an asset.
     */
    resource?: undefined;
    fields: {
      appealId: EventFieldDefinition<zod.ZodString>;
      subjectType: EventFieldDefinition<zod.ZodEnum<{
        post: "post";
        "reported-post": "reported-post";
        "reported-user": "reported-user";
        user: "user";
      }>>;
      subjectId: EventFieldDefinition<zod.ZodString>;
      decision: EventFieldDefinition<zod.ZodEnum<{
        overturned: "overturned";
        upheld: "upheld";
      }>>;
      action: EventFieldDefinition<zod.ZodString>;
      appliedToAsset: EventFieldDefinition<zod.ZodBoolean>;
    };
    /** Example data, used for synthetic test sends (`createSampleEvent`). */
    example: NoInfer<{
      appealId: string;
      subjectType: "post" | "reported-post" | "reported-user" | "user";
      subjectId: string;
      decision: "overturned" | "upheld";
      action: string;
      appliedToAsset: boolean;
    }>;
    factInfo: {
      label: string;
      description: string;
      display: EventFieldDisplay;
      /** Kept in the data but left out of rendered messages (usually an ID shown by another field). */
      hidden?: boolean;
      /**
       * Personal or account-level data that stays in the portal. Webhook, Slack and email deliveries,
       * and the public events feed, leave the fact out and word the title and description without it.
       */
      inAppOnly?: boolean;
      /**
       * A person's name: `actor` names the event's `actor`, `member` the member in the `member-user-id`
       * fact. Deleting their account removes it from the events that name them.
       */
      names?: "actor" | "member";
      /** Display names for `enum` and `list` values that don't read well humanized. */
      valueLabels?: Readonly<Record<string, string>>;
      schema: zod.ZodType<unknown, unknown, zod.core.$ZodTypeInternals<unknown, unknown>>;
      key: string;
    }[];
    values: zod.ZodObject<{
      appealId: zod.ZodString;
      subjectType: zod.ZodEnum<{
        post: "post";
        "reported-post": "reported-post";
        "reported-user": "reported-user";
        user: "user";
      }>;
      subjectId: zod.ZodString;
      decision: zod.ZodEnum<{
        overturned: "overturned";
        upheld: "upheld";
      }>;
      action: zod.ZodString;
      appliedToAsset: zod.ZodBoolean;
    }, zod.core.$strip>;
  };
};
type EventType = keyof typeof EVENT_TYPE_INFO;
type EventTypeInfo<TType extends EventType = EventType> = (typeof EVENT_TYPE_INFO)[TType];
declare const EVENT_FACT_VALUE_SCHEMAS: { [TType in EventType]: EventTypeInfo<TType>["values"]; };
/** Named values used internally to produce event copy. */
type EventFactValues<TType extends EventType = EventType> = zod.infer<(typeof EVENT_FACT_VALUE_SCHEMAS)[TType]>;
type KebabCase<S extends string> = S extends `${infer First}${infer Rest}` ? `${First extends Lowercase<First> ? First : `-${Lowercase<First>}`}${KebabCase<Rest>}` : S;
type EventFact<TType extends EventType = EventType> = TType extends EventType ? { [Key in keyof EventFactValues<TType> & string]: {
  key: KebabCase<Key>;
  value: Exclude<EventFactValues<TType>[Key], undefined>;
  url?: string;
}; }[keyof EventFactValues<TType> & string] | {
  key: "test";
  value: boolean;
  url?: string;
} : never;
type EventFacts<TType extends EventType = EventType> = EventFact<TType>[];
/** The kinds of resource an event can be about. Each resource numbers its own events in sequence. */
declare const EVENT_RESOURCE_KINDS: readonly ["asset", "member", "api-key", "author", "post", "thread"];
type EventResourceKind = (typeof EVENT_RESOURCE_KINDS)[number];
export { EventResourceKind as a, EventFacts as i, EventFact as n, EventSeverity as o, EventFactValues as r, EventType as s, EventCategory as t };