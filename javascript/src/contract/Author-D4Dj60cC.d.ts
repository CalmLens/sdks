import "./Comments-8w5P1YJj.js";
import * as zod from "zod";
declare const AUTHOR_SIGNAL_SCHEMA: zod.ZodObject<{
  kind: zod.ZodEnum<{
    repetition: "repetition";
    velocity: "velocity";
  }>;
  assetId: zod.ZodString;
  reason: zod.ZodString;
  outcome: zod.ZodEnum<{
    none: "none";
    strike: "strike";
    watch: "watch";
  }>;
  createdAt: zod.ZodNumber;
}, zod.core.$strip>;
type AuthorSignal = zod.infer<typeof AUTHOR_SIGNAL_SCHEMA>;
declare const AUTHOR_SCHEMA: zod.ZodObject<{
  authorId: zod.ZodString;
  status: zod.ZodEnum<{
    active: "active";
    banned: "banned";
    suspended: "suspended";
    watched: "watched";
  }>;
  statusUntil: zod.ZodNullable<zod.ZodNumber>;
  statusReason: zod.ZodNullable<zod.ZodString>;
  statusActor: zod.ZodNullable<zod.ZodObject<{
    type: zod.ZodEnum<{
      "api-key": "api-key";
      automated: "automated";
      system: "system";
      user: "user";
    }>;
    id: zod.ZodNullable<zod.ZodString>;
  }, zod.core.$strict>>;
  statusChangedAt: zod.ZodNullable<zod.ZodNumber>;
  strikes: zod.ZodNumber;
  lastStrikeAt: zod.ZodNullable<zod.ZodNumber>;
  firstSeenAt: zod.ZodNumber;
  lastSeenAt: zod.ZodNumber;
  revision: zod.ZodNumber;
  site: zod.ZodOptional<zod.ZodObject<{
    siteId: zod.ZodString;
    strikes: zod.ZodNumber;
    firstSeenAt: zod.ZodNumber;
    lastSeenAt: zod.ZodNumber;
  }, zod.core.$strip>>;
  profile: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
    siteId: zod.ZodString;
    externalId: zod.ZodNullable<zod.ZodString>;
    name: zod.ZodString;
    avatar: zod.ZodNullable<zod.ZodObject<{
      assetId: zod.ZodString;
      source: zod.ZodEnum<{
        sso: "sso";
        upload: "upload";
      }>;
      status: zod.ZodEnum<{
        allowed: "allowed";
        blocked: "blocked";
        pending: "pending";
      }>;
      url: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strip>>;
    email: zod.ZodNullable<zod.ZodString>;
    replyEmails: zod.ZodBoolean;
    publishedComments: zod.ZodNumber;
    createdAt: zod.ZodNumber;
  }, zod.core.$strip>>>;
}, zod.core.$strip>;
type Author = zod.infer<typeof AUTHOR_SCHEMA>;
/** Everything CalmLens holds about an author: their record and profile, comments and likes. */
declare const AUTHOR_EXPORT_SCHEMA: zod.ZodObject<{
  author: zod.ZodObject<{
    authorId: zod.ZodString;
    status: zod.ZodEnum<{
      active: "active";
      banned: "banned";
      suspended: "suspended";
      watched: "watched";
    }>;
    statusUntil: zod.ZodNullable<zod.ZodNumber>;
    statusReason: zod.ZodNullable<zod.ZodString>;
    statusActor: zod.ZodNullable<zod.ZodObject<{
      type: zod.ZodEnum<{
        "api-key": "api-key";
        automated: "automated";
        system: "system";
        user: "user";
      }>;
      id: zod.ZodNullable<zod.ZodString>;
    }, zod.core.$strict>>;
    statusChangedAt: zod.ZodNullable<zod.ZodNumber>;
    strikes: zod.ZodNumber;
    lastStrikeAt: zod.ZodNullable<zod.ZodNumber>;
    firstSeenAt: zod.ZodNumber;
    lastSeenAt: zod.ZodNumber;
    revision: zod.ZodNumber;
    site: zod.ZodOptional<zod.ZodObject<{
      siteId: zod.ZodString;
      strikes: zod.ZodNumber;
      firstSeenAt: zod.ZodNumber;
      lastSeenAt: zod.ZodNumber;
    }, zod.core.$strip>>;
    profile: zod.ZodOptional<zod.ZodNullable<zod.ZodObject<{
      siteId: zod.ZodString;
      externalId: zod.ZodNullable<zod.ZodString>;
      name: zod.ZodString;
      avatar: zod.ZodNullable<zod.ZodObject<{
        assetId: zod.ZodString;
        source: zod.ZodEnum<{
          sso: "sso";
          upload: "upload";
        }>;
        status: zod.ZodEnum<{
          allowed: "allowed";
          blocked: "blocked";
          pending: "pending";
        }>;
        url: zod.ZodNullable<zod.ZodString>;
      }, zod.core.$strip>>;
      email: zod.ZodNullable<zod.ZodString>;
      replyEmails: zod.ZodBoolean;
      publishedComments: zod.ZodNumber;
      createdAt: zod.ZodNumber;
    }, zod.core.$strip>>>;
  }, zod.core.$strip>;
  comments: zod.ZodArray<zod.ZodObject<{
    id: zod.ZodString;
    threadKey: zod.ZodString;
    threadUrl: zod.ZodNullable<zod.ZodString>;
    parentId: zod.ZodNullable<zod.ZodString>;
    body: zod.ZodString;
    attachments: zod.ZodArray<zod.ZodObject<{
      assetId: zod.ZodString;
      type: zod.ZodEnum<{
        image: "image";
        video: "video";
      }>;
      url: zod.ZodString;
      previewUrl: zod.ZodString;
    }, zod.core.$strip>>;
    status: zod.ZodEnum<{
      deleted: "deleted";
      limited: "limited";
      pending: "pending";
      published: "published";
      removed: "removed";
    }>;
    createdAt: zod.ZodNumber;
    editedAt: zod.ZodNullable<zod.ZodNumber>;
  }, zod.core.$strip>>;
  likes: zod.ZodArray<zod.ZodObject<{
    commentId: zod.ZodString;
    createdAt: zod.ZodNumber;
  }, zod.core.$strip>>;
}, zod.core.$strip>;
type AuthorExport = zod.infer<typeof AUTHOR_EXPORT_SCHEMA>;
declare const AUTHOR_UPDATE_BODY_SCHEMA: zod.ZodObject<{
  status: zod.ZodEnum<{
    active: "active";
    banned: "banned";
    suspended: "suspended";
    watched: "watched";
  }>;
  statusUntil: zod.ZodOptional<zod.ZodNullable<zod.ZodNumber>>;
  reason: zod.ZodOptional<zod.ZodNullable<zod.ZodString>>;
  revision: zod.ZodOptional<zod.ZodNumber>;
}, zod.core.$strict>;
type AuthorUpdateBody = zod.infer<typeof AUTHOR_UPDATE_BODY_SCHEMA>;
export { AuthorUpdateBody as i, AuthorExport as n, AuthorSignal as r, Author as t };